// What a podcast app gets when it asks for the audio, the transcript, the chapters or the cover of
// an episode, over a directory store: whole, by HEAD, by range and with the ETag it kept. The heart
// is the withdrawal: after it the same address with the same validator is a 404 nobody may store,
// in every form, and not a byte is read. Which articles are episodes is core's `podcast.test.ts`;
// an uploaded episode is read across its parts, for a listener and in the editor's preview; a file
// over the upload limit goes through the same `blobResponse` as `media-delivery.test.ts`.
import { createHash, randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { blobStoreFor, type RuntimeConfig } from '@mycel/api/compose';
import {
  AUDIO_PROFILE,
  DEFAULT_ACCESS,
  EPISODE_AUDIO_PART_BYTES,
  EXAMPLE_IDS,
  Invoker,
  buildRegistry,
  systemPrincipal,
  useCases,
  videoAudioKey,
  type BlobStore,
  type VideoProvider,
} from '@mycel/core';
import { FakeClock, MemoryUnitOfWork, silentMp3 } from '@mycel/core/testing';
import { postEpisodeAudio, previewEpisodeAudio } from '../../content/podcast/episode-audio.js';
import { serveEpisodeFile, servePodcastCover } from './files.js';

const TENANT = '01900000-0000-7000-8000-00000000aaaa';
const OTHER = '01900000-0000-7000-8000-00000000bbbb';
const AUDIO = randomBytes(300_000);
const VIDEO = EXAMPLE_IDS.video;
const FILES = ['episode.mp3', 'transcript.vtt', 'chapters.json'];
const dir = await mkdtemp(join(tmpdir(), 'mycel-podcast-'));
afterAll(() => rm(dir, { recursive: true, force: true }));

/** Silence of just over one part, so a range can cross from the first into the second. */
const OWN = silentMp3(Math.ceil(EPISODE_AUDIO_PART_BYTES / 417) + 10);

describe('the files of a podcast', () => {
  const store = blobStoreFor({ BLOB_STORE: 'fs', BLOB_DIR: dir } as RuntimeConfig);
  let reads = 0;
  const blobs: BlobStore = {
    ...store,
    getStream: (key, range) => (reads++, store.getStream(key, range)),
  };
  const clock = new FakeClock();
  const uow = new MemoryUnitOfWork({
    clock,
    videoProvider: { libraryId: 'lib' } as unknown as VideoProvider,
  });
  const invoker = new Invoker(buildRegistry(), uow);
  const admin = systemPrincipal(TENANT, 'test');
  let podcastId: string;
  let itemId: string;

  const ask = (
    file: string,
    { method = 'GET', headers = {}, locale = 'nl', tenant = TENANT, id = itemId } = {} as {
      method?: string;
      headers?: Record<string, string>;
      locale?: string;
      tenant?: string;
      id?: string;
    }
  ) =>
    serveEpisodeFile(
      { uow, blobs },
      { id: tenant, ...DEFAULT_ACCESS },
      { itemId: id, locale, file },
      new Request('https://probe.example/', { method, headers })
    );

  async function podcast(enabled: boolean) {
    const { podcast: stored } = await invoker.run(useCases.getPodcast, admin, {
      podcastId,
      locale: 'nl',
    });
    const change = enabled ? useCases.publishPodcast : useCases.unpublishPodcast;
    await invoker.run(change, admin, { podcastId, baseUpdatedAt: stored.updatedAt });
  }

  beforeAll(async () => {
    const { version, value } = await invoker.run(useCases.getIntegrationSettings, admin, {});
    await invoker.run(useCases.updateIntegrationSettings, admin, {
      baseVersion: version,
      settings: { ...value, 'bunny-stream': { enabled: true } },
    });
    ({ id: podcastId } = await invoker.run(useCases.createPodcast, admin, {
      slug: 'show',
      title: { nl: 'Show' },
      category: 'News',
    }));
    const memory = uow.store.for(TENANT);
    memory.videos.set(VIDEO, {
      id: VIDEO,
      posterId: EXAMPLE_IDS.image,
      metadata: { title: { nl: 'Video' }, maker: 'Studio' } as never,
      durationSeconds: 3,
      hasSource: true,
      sourceVersion: 1,
      publishedTracks: { nl: 'WEBVTT\n\n00:00.000 --> 00:02.000\nDag.\n' },
      publishedChapters: { nl: 'WEBVTT\n\n00:00.000 --> 00:03.000\nBegin\n' },
      createdAt: clock.now(),
      trashedAt: null,
    });
    memory.videoUploads.set(VIDEO, {
      videoId: VIDEO,
      uploadKey: VIDEO,
      libraryId: 'lib',
      providerId: VIDEO,
      mp4Height: 720,
      state: 'ready',
      storageBytes: 1,
      durationSeconds: 3,
    });
    const fileId = '01900000-0000-7000-8000-00000000f11e';
    memory.videoAudio.push({
      videoId: VIDEO,
      sourceVersion: 1,
      profile: AUDIO_PROFILE.id,
      state: 'ready',
      fileId,
      bytes: AUDIO.length,
      sha256: createHash('sha256').update(AUDIO).digest('hex'),
      durationMs: 3_000,
      updatedAt: clock.now(),
    });
    await store.put(videoAudioKey(TENANT, VIDEO, fileId), AUDIO, { contentType: 'audio/mpeg' });
    const { item, revision } = await invoker.run(useCases.createItem, admin, {
      slug: 'een',
      document: {
        type: 'article',
        defaultLocale: 'nl',
        locales: ['nl'],
        title: { nl: 'Een' },
        lead: { nl: 'Over een.' },
        podcast: { kind: 'episode', podcastId },
        blocks: [{ type: 'video', version: 1, props: { videoId: VIDEO } }],
      } as never,
    });
    itemId = item.id;
    await invoker.run(useCases.publishItem, admin, {
      itemId,
      revisionId: revision.id,
      locale: 'nl',
    });
    await podcast(true);
  });

  it('sends the audio whole and by range, and tells its size to a HEAD', async () => {
    const whole = await ask('episode.mp3');
    expect(whole.status).toBe(200);
    expect(Object.fromEntries(whole.headers)).toEqual({
      'accept-ranges': 'bytes',
      'cache-control': 'public, no-cache',
      'content-length': String(AUDIO.length),
      'content-type': 'audio/mpeg',
      etag: `"${createHash('sha256').update(AUDIO).digest('hex')}"`,
      'x-content-type-options': 'nosniff',
      'x-robots-tag': 'noindex',
    });
    expect(Buffer.from(await whole.arrayBuffer()).equals(AUDIO)).toBe(true);

    const part = await ask('episode.mp3', { headers: { range: 'bytes=1000-1999' } });
    expect(part.status).toBe(206);
    expect(part.headers.get('content-range')).toBe(`bytes 1000-1999/${AUDIO.length}`);
    expect(Buffer.from(await part.arrayBuffer()).equals(AUDIO.subarray(1000, 2000))).toBe(true);

    reads = 0;
    const head = await ask('episode.mp3', { method: 'HEAD' });
    expect([head.status, head.headers.get('content-length'), head.body]).toEqual([
      200,
      String(AUDIO.length),
      null,
    ]);
    expect(reads).toBe(0);
  });

  it('sends the transcript and the chapters as text any origin may read', async () => {
    const [vtt, chapters] = [await ask('transcript.vtt'), await ask('chapters.json')];
    expect(vtt.headers.get('content-type')).toBe('text/vtt; charset=utf-8');
    expect(await vtt.text()).toMatch(/^WEBVTT/);
    expect(chapters.headers.get('content-type')).toBe('application/json+chapters; charset=utf-8');
    expect(await chapters.json()).toEqual({
      version: '1.2.0',
      chapters: [{ startTime: 0, endTime: 3, title: 'Begin' }],
    });
    for (const r of [vtt, chapters]) expect(r.headers.get('access-control-allow-origin')).toBe('*');
    expect((await ask('transcript.vtt', { method: 'HEAD' })).body).toBeNull();
  });

  it('knows no other file, article, locale or site', async () => {
    for (const r of [
      await ask('poster.jpg'),
      await ask('episode.mp3', { id: 'een' }),
      await ask('episode.mp3', { id: VIDEO }),
      await ask('episode.mp3', { locale: 'en' }),
      await ask('episode.mp3', { tenant: OTHER }),
      await servePodcastCover(
        { uow, blobs },
        { id: TENANT, ...DEFAULT_ACCESS },
        { podcast: 'show', file: `${'0'.repeat(24)}.jpg` },
        new Request('https://probe.example/')
      ),
    ]) {
      expect(r.status).toBe(404);
      expect(r.headers.get('cache-control')).toBe('no-store');
    }
  });

  it('answers a kept ETag with 304 while it is public, and with 404 after a withdrawal', async () => {
    const kept: [string, string][] = [];
    for (const file of FILES) kept.push([file, (await ask(file)).headers.get('etag')!]);
    const conditional = async () => {
      const seen = new Set<number>();
      for (const [file, etag] of kept)
        for (const method of ['GET', 'HEAD'])
          for (const range of [{}, { range: 'bytes=0-9' }] as Record<string, string>[]) {
            const r = await ask(file, { method, headers: { 'if-none-match': etag, ...range } });
            expect(await r.text()).toBe('');
            if (r.status === 404) expect(r.headers.get('cache-control')).toBe('no-store');
            seen.add(r.status);
          }
      return [...seen];
    };
    reads = 0;
    expect(await conditional()).toEqual([304]);
    await podcast(false);
    expect(await conditional()).toEqual([404]);
    expect((await ask('episode.mp3', { headers: { range: 'bytes=0-9' } })).status).toBe(404);
    await podcast(true);
    expect(await conditional()).toEqual([304]);
    await invoker.run(useCases.unpublishItem, admin, { itemId, locale: 'nl' });
    expect(await conditional()).toEqual([404]);
    expect(reads).toBe(0);
  });

  it('sends an uploaded episode across its parts, for as long as the article is public', async () => {
    const post = async (fields: Record<string, string | Blob>) => {
      const data = new FormData();
      for (const [name, value] of Object.entries(fields)) data.set(name, value);
      return postEpisodeAudio(own, admin, data);
    };
    const uploads = new MemoryUnitOfWork({ clock, blobs: store as never });
    Object.assign(uploads, { store: uow.store });
    const own = new Invoker(buildRegistry(), uploads);
    expect(await post({ filename: 'a.mp3', bytes: String(2 ** 31) })).toEqual({
      ok: false,
      status: 400,
      error: 'admin.podcast.audio.tooLarge',
    });
    const begun = await post({ filename: 'a.mp3', bytes: String(OWN.length) });
    if (!begun.ok) throw new Error(begun.error);
    const { id } = begun.file;
    const preview = (
      request = new Request('https://admin.example/'),
      by: typeof admin | null = admin
    ) => previewEpisodeAudio({ uow, blobs }, by, id, request);
    expect((await preview()).status).toBe(404);
    const part = (index: number) =>
      new Blob([
        OWN.slice(index * EPISODE_AUDIO_PART_BYTES, (index + 1) * EPISODE_AUDIO_PART_BYTES),
      ]);
    expect(await post({ id, index: '0', part: new Blob(['no mp3 at all']) })).toMatchObject({
      ok: false,
      error: 'admin.podcast.audio.failed',
    });
    for (const index of [0, 1])
      expect(await post({ id, index: String(index), part: part(index) })).toMatchObject({
        ok: true,
      });

    const { item, revision } = await own.run(useCases.createItem, admin, {
      document: {
        type: 'article',
        defaultLocale: 'nl',
        locales: ['nl'],
        title: { nl: 'Zelf opgenomen' },
        podcast: { kind: 'episode', podcastId, audioId: id },
        blocks: [],
      },
    });
    const listen = (method = 'GET', headers: Record<string, string> = {}) =>
      ask('episode.mp3', { id: item.id, method, headers });
    // Only the editor hears it before the article is published.
    expect((await listen()).status).toBe(404);
    const edge = EPISODE_AUDIO_PART_BYTES;
    const range = { range: `bytes=${edge - 100}-${edge + 99}` };
    const heard = await preview(new Request('https://admin.example/', { headers: range }));
    expect([heard.status, heard.headers.get('cache-control')]).toEqual([206, 'private, no-store']);
    expect((await preview(undefined, null)).status).toBe(403);
    const elsewhere = systemPrincipal(OTHER, 'test');
    expect((await preview(undefined, elsewhere)).status).toBe(404);

    await own.run(useCases.publishItem, admin, {
      itemId: item.id,
      revisionId: revision.id,
      locale: 'nl',
    });
    const whole = await listen();
    expect([whole.status, whole.headers.get('content-length')]).toEqual([200, String(OWN.length)]);
    expect(Buffer.from(await whole.arrayBuffer()).equals(OWN)).toBe(true);
    const across = await listen('GET', range);
    expect(across.headers.get('content-range')).toBe(
      `bytes ${edge - 100}-${edge + 99}/${OWN.length}`
    );
    expect(
      Buffer.from(await across.arrayBuffer()).equals(OWN.subarray(edge - 100, edge + 100))
    ).toBe(true);
    reads = 0;
    expect((await listen('HEAD')).headers.get('content-length')).toBe(String(OWN.length));
    const kept = { 'if-none-match': whole.headers.get('etag')! };
    expect((await listen('GET', kept)).status).toBe(304);
    await own.run(useCases.unpublishItem, admin, { itemId: item.id, locale: 'nl' });
    expect((await listen('GET', kept)).status).toBe(404);
    expect((await listen('HEAD')).status).toBe(404);
    expect(reads).toBe(0);
  });
});
