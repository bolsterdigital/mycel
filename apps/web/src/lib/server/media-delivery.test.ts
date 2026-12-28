// How the site's media route reads its store (ADR 040 rule 4): a recording larger than an upload
// may be, over the directory store and, where `BLOB_S3_*` is set, a real bucket. The store is
// watched: a HEAD, a 304 and a refusal open nothing, a GET never holds the whole file, a range
// reads that range and nothing else, and a client that leaves closes what was open. What each
// request answers is `media.test.ts`; that the stores read ranges right is the contract of
// `packages/blob`.
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { afterAll, describe, expect, it } from 'vitest';
import { blobStoreFor, type RuntimeConfig } from '@mycel/api/compose';
import {
  DEFAULT_ACCESS,
  Invoker,
  MAX_UPLOAD_BYTES,
  buildRegistry,
  mediaKey,
  systemPrincipal,
  useCases,
  type BlobStore,
  type ByteRange,
} from '@mycel/core';
import { FakeClock, FakeSigner, MemoryUnitOfWork, requireServices } from '@mycel/core/testing';
import { serveMedia } from './media.js';

const TENANT = '01900000-0000-7000-8000-00000000aaaa';
const RECORDING = randomBytes(MAX_UPLOAD_BYTES + 1024 * 1024 + 7);
const SIZE = RECORDING.length;
const dir = await mkdtemp(join(tmpdir(), 'mycel-delivery-'));
afterAll(() => rm(dir, { recursive: true, force: true }));

const stores: [string, Partial<RuntimeConfig>][] = [['fs', { BLOB_STORE: 'fs', BLOB_DIR: dir }]];
const env = process.env;
if (requireServices(env, ['BLOB_S3_BUCKET']))
  stores.push([
    's3',
    {
      BLOB_STORE: 's3',
      BLOB_S3_ENDPOINT: env['BLOB_S3_ENDPOINT'],
      BLOB_S3_REGION: env['BLOB_S3_REGION'] ?? 'us-east-1',
      BLOB_S3_BUCKET: env['BLOB_S3_BUCKET'],
      BLOB_S3_ACCESS_KEY_ID: env['BLOB_S3_ACCESS_KEY_ID'],
      BLOB_S3_SECRET_ACCESS_KEY: env['BLOB_S3_SECRET_ACCESS_KEY'],
      BLOB_S3_FORCE_PATH_STYLE: env['BLOB_S3_FORCE_PATH_STYLE'],
    } as Partial<RuntimeConfig>,
  ]);

/** The store, with what was read from it: `get` is the whole file in memory. */
function watched(store: BlobStore) {
  const reads: ('get' | 'whole' | ByteRange)[] = [];
  const opened: Readable[] = [];
  const blobs: BlobStore = {
    ...store,
    get: (key) => (reads.push('get'), store.get(key)),
    getStream: async (key, range) => {
      reads.push(range ?? 'whole');
      const stream = await store.getStream(key, range);
      if (stream instanceof Readable) opened.push(stream);
      return stream;
    },
  };
  return { blobs, reads, opened };
}

describe.each(stores)('a recording over the upload limit from %s', (_, config) => {
  const store = blobStoreFor(config as RuntimeConfig);
  const ready = (async () => {
    const clock = new FakeClock();
    const signer = new FakeSigner();
    const uow = new MemoryUnitOfWork({ clock, signer });
    const m = await new Invoker(buildRegistry(), uow).run(
      useCases.uploadMedia,
      systemPrincipal(TENANT, 'test'),
      { filename: 'a.mp3', contentType: 'audio/mpeg', bytes: btoa('\xff\xfb\x90\x64sound') }
    );
    // The upload itself stays at its limit; the worker's files are larger, so the bytes go in here.
    const key = mediaKey(TENANT, m.id, 'file.mp3');
    await store.put(key, RECORDING, { contentType: 'audio/mpeg' });
    return { clock, signer, uow, m, key };
  })();
  afterAll(async () => store.delete([(await ready).key]));

  /** What the route told the traffic counter: a site and the bytes it sent. */
  const counted: [string, number][] = [];
  const ask = async (headers: Record<string, string> = {}, method = 'GET') => {
    const { clock, signer, uow, m } = await ready;
    const { blobs, reads, opened } = watched(store);
    const response = await serveMedia(
      { uow, blobs, signer, clock, traffic: { count: (id, n) => counted.push([id, n]) } },
      { id: TENANT, ...DEFAULT_ACCESS },
      m.id,
      'file.mp3',
      new URL(`https://probe.example/media/${m.id}/file.mp3`),
      headers['if-none-match'] ?? null,
      { method, range: headers['range'] ?? null, ifRange: headers['if-range'] ?? null }
    );
    return { response, reads, opened };
  };
  const bytes = async (r: Response) => Buffer.from(await r.arrayBuffer());

  it('arrives whole and in chunks', async () => {
    const { response, reads } = await ask();
    expect(response.status).toBe(200);
    expect(Object.fromEntries(response.headers)).toEqual({
      'accept-ranges': 'bytes',
      'cache-control': 'public, max-age=31536000, immutable',
      'content-length': String(SIZE),
      'content-type': 'audio/mpeg',
      etag: `"${(await ready).m.checksum}:file.mp3"`,
      'x-content-type-options': 'nosniff',
    });
    expect((await bytes(response)).equals(RECORDING)).toBe(true);
    expect(reads).toEqual(['whole']);
  });

  it('a range reads that range from the store', async () => {
    const start = SIZE - 300_000;
    const { response, reads } = await ask({ range: `bytes=${start}-${start + 199_999}` });
    expect(response.status).toBe(206);
    expect(response.headers.get('content-length')).toBe('200000');
    expect(response.headers.get('content-range')).toBe(`bytes ${start}-${start + 199_999}/${SIZE}`);
    expect((await bytes(response)).equals(RECORDING.subarray(start, start + 200_000))).toBe(true);
    expect(reads).toEqual([{ start, end: start + 199_999 }]);
  });

  it('counts a whole and a partial download for the site that sent it, and nothing unsent', async () => {
    counted.length = 0;
    await bytes((await ask()).response);
    await bytes((await ask({ range: 'bytes=100-200099' })).response);
    expect(counted).toEqual([
      [TENANT, SIZE],
      [TENANT, 200_000],
    ]);
    // A listener who leaves after the first chunk is counted for what was handed over.
    const reader = (await ask()).response.body!.getReader();
    const first = (await reader.read()).value!;
    await reader.cancel();
    expect(counted[2]).toEqual([TENANT, first.byteLength]);
    expect(first.byteLength).toBeLessThan(SIZE);
    for (const [headers, method] of [
      [{}, 'HEAD'],
      [{ range: `bytes=${SIZE}-` }, 'GET'],
      [{ 'if-none-match': `"${(await ready).m.checksum}:file.mp3"` }, 'GET'],
    ] as const)
      await bytes((await ask(headers, method)).response);
    expect(counted).toHaveLength(3);
  });

  it('a HEAD tells the size of the whole file and opens nothing, also with a range', async () => {
    for (const headers of [{}, { range: 'bytes=0-9' }] as Record<string, string>[]) {
      const { response, reads } = await ask(headers, 'HEAD');
      expect(response.status).toBe(200);
      expect(response.headers.get('content-length')).toBe(String(SIZE));
      expect(response.headers.get('accept-ranges')).toBe('bytes');
      expect(response.body).toBeNull();
      expect(reads).toEqual([]);
    }
  });

  it('a 416 and a 304 open nothing; the precondition goes before the range', async () => {
    const outside = await ask({ range: `bytes=${SIZE}-` });
    expect(outside.response.status).toBe(416);
    expect(outside.response.headers.get('content-range')).toBe(`bytes */${SIZE}`);
    expect(outside.response.headers.get('content-length')).toBeNull();
    const etag = outside.response.headers.get('etag')!;
    for (const tag of [etag, `"other", W/${etag}`, '*']) {
      const same = await ask({ 'if-none-match': tag, range: 'bytes=0-9' });
      expect(same.response.status).toBe(304);
      expect(same.reads).toEqual([]);
    }
    expect(outside.reads).toEqual([]);
  });

  it('an answer whose body nobody reads never opened the file', async () => {
    const { response, reads } = await ask();
    await response.body!.cancel();
    expect(reads).toEqual([]);
  });

  it('a client that leaves halfway closes the file', async () => {
    const { response, opened } = await ask();
    const reader = response.body!.getReader();
    expect((await reader.read()).value!.length).toBeLessThan(SIZE / 4);
    await reader.cancel();
    expect(opened).toHaveLength(1);
    expect(opened[0]!.destroyed).toBe(true);
  });
});
