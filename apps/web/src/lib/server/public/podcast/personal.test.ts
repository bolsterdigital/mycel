// A supporter's own feed over HTTP (ADR 048), over a directory store: the feed names the exclusive
// file behind a key of its own and the public one at its public address, gives its own address and
// key away nowhere, and answers for one person's copy. Then the test ADR 040 asks of every kept
// address: end the access, and the feed, a HEAD, a range and a kept ETag refuse without a byte read.
// Who may hear what is core's `podcast/personal.test.ts`.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { blobStoreFor, type RuntimeConfig } from '@mycel/api/compose';
import {
  DEFAULT_ACCESS,
  Invoker,
  SupporterEvent,
  buildRegistry,
  bytesToBase64,
  ingest,
  readerPrincipal,
  systemPrincipal,
  useCases,
  type BlobStore,
} from '@mycel/core';
import { FakeClock, MemoryUnitOfWork, silentMp3 } from '@mycel/core/testing';
import { personalPodcastPath } from '../../../public/podcast-path.js';
import { servePersonalPodcast } from './personal.js';

const TENANT = '01900000-0000-7000-8000-00000000aaaa';
const OTHER = '01900000-0000-7000-8000-00000000bbbb';
const SOUND = silentMp3(400);
const dir = await mkdtemp(join(tmpdir(), 'mycel-personal-'));
afterAll(() => rm(dir, { recursive: true, force: true }));

describe("a supporter's own podcast feed", () => {
  const store = blobStoreFor({ BLOB_STORE: 'fs', BLOB_DIR: dir } as RuntimeConfig);
  let reads = 0;
  const blobs: BlobStore = {
    ...store,
    getStream: (key, range) => (reads++, store.getStream(key, range)),
  };
  const clock = new FakeClock();
  const uow = new MemoryUnitOfWork({ clock, blobs });
  const invoker = new Invoker(buildRegistry(), uow);
  const admin = systemPrincipal(TENANT, 'test');
  let counted = 0;
  const deps = { uow, blobs, traffic: { count: (_: string, bytes: number) => (counted += bytes) } };
  const items: Record<string, string> = {};
  let supporterId: string;
  let tierId: string;
  let key: string;

  const ask = (
    path: string,
    { method = 'GET', headers = {}, tenant = TENANT } = {} as {
      method?: string;
      headers?: Record<string, string>;
      tenant?: string;
    }
  ) => {
    const [, , , found, file] = new URL(path, 'https://site.example').pathname.split('/');
    return servePersonalPodcast(
      deps as never,
      {
        tenant: { id: tenant, ...DEFAULT_ACCESS },
        name: 'Otterdam',
        defaultLocale: 'nl',
        absolute: (p) => `https://site.example${p}`,
      },
      { key: found!, file: file! },
      new Request('https://site.example/', { method, headers })
    );
  };
  const feed = () => personalPodcastPath(key, 'feed.xml');
  const enclosures = async () =>
    [...(await (await ask(feed())).text()).matchAll(/<enclosure url="([^"]+)"/g)].map((m) => m[1]!);

  async function episode(slug: string, access?: object) {
    const { id: audioId } = await invoker.run(useCases.createEpisodeAudio, admin, {
      filename: `${slug}.mp3`,
      bytes: SOUND.length,
    });
    await invoker.run(useCases.uploadEpisodeAudio, admin, {
      id: audioId,
      index: 0,
      bytes: bytesToBase64(SOUND),
    });
    const podcast = uow.store.for(TENANT).podcasts.values().next().value!;
    clock.advance(1000);
    const { item, revision } = await invoker.run(useCases.createItem, admin, {
      slug,
      document: {
        type: 'article',
        defaultLocale: 'nl',
        locales: ['nl'],
        title: { nl: `Aflevering ${slug}` },
        lead: { nl: `Over ${slug}.` },
        podcast: { kind: 'episode', podcastId: podcast.id, audioId },
        blocks: [],
        ...(access ? { access } : {}),
      } as never,
    });
    await invoker.run(useCases.publishItem, admin, {
      itemId: item.id,
      revisionId: revision.id,
      locale: 'nl',
    });
    items[slug] = item.id;
  }

  beforeAll(async () => {
    const show = await invoker.run(useCases.createPodcast, admin, {
      slug: 'show',
      title: { nl: 'Show' },
      category: 'News',
    });
    await invoker.run(useCases.publishPodcast, admin, {
      podcastId: show.id,
      baseUpdatedAt: show.updatedAt,
    });
    ({ id: tierId } = await invoker.run(useCases.createAccessTier, admin, {
      slug: 'steun',
      name: { nl: 'Steun' },
    }));
    await episode('open');
    await episode('steun', { level: 'tier', tierIds: [tierId], teaser: 'lead' });
    const email = 'sam@example.org';
    await uow.run(admin, (ctx) =>
      ingest(
        ctx,
        SupporterEvent.parse({
          schema: 'wings.supporter-event.v1',
          id: 'seen-sam',
          type: 'newsletter.subscribed',
          email,
          occurred_at: clock.now().toISOString(),
          source: 'test',
          source_site: 'urn:mycel:test',
          source_ref: email,
          props: { list: 'news' },
        })
      )
    );
    ({ id: supporterId } = await invoker.run(useCases.getSupporter, admin, { email }));
    await grant();
    const sessionId = uow.ids.next();
    await uow.run(admin, (ctx) =>
      ctx.readerSessions.insert({
        id: sessionId,
        supporterId,
        createdAt: clock.now(),
        expiresAt: new Date(clock.now().getTime() + 3_600_000),
        revokedAt: null,
      })
    );
    const made = await invoker.run(
      useCases.createReaderPodcastFeed,
      readerPrincipal(TENANT, sessionId),
      { podcast: 'show', locale: 'nl' }
    );
    key = made.key!;
  });
  // Two changes in one millisecond have no order in the log.
  const grant = () => {
    clock.advance(1000);
    return invoker.run(useCases.createAccessGrant, admin, {
      supporterId,
      tierId,
      kind: 'comp',
      reason: 'Test.',
    });
  };
  const revoke = () => {
    clock.advance(1000);
    return invoker.run(useCases.revokeAccessGrant, admin, { supporterId, tierId, reason: 'Test.' });
  };

  it('names each file where it may be heard, and itself nowhere', async () => {
    const response = await ask(feed());
    expect(Object.fromEntries(response.headers)).toMatchObject({
      'content-type': 'application/rss+xml; charset=utf-8',
      'cache-control': 'private, no-cache',
      'referrer-policy': 'no-referrer',
      'x-robots-tag': 'noindex',
    });
    const body = await response.text();
    expect(body).toContain('<itunes:block>Yes</itunes:block>');
    expect(body).not.toContain('atom:link href');
    expect(body).not.toContain(key);
    expect(body).not.toContain('sam@example.org');
    const [exclusive, open] = await enclosures();
    expect(open).toBe(`https://site.example/_podcast/${items['open']}/nl/episode.mp3`);
    expect(exclusive).toMatch(/^https:\/\/site\.example\/_podcast\/personal\/[^/]+\/episode\.mp3$/);
    expect((await ask(feed(), { method: 'HEAD' })).body).toBeNull();
  });

  it('sends the exclusive sound whole, by range and by HEAD, and counts it', async () => {
    const [address] = await enclosures();
    counted = 0;
    const whole = await ask(address!);
    expect([whole.status, whole.headers.get('cache-control')]).toEqual([200, 'private, no-cache']);
    expect(whole.headers.get('cross-origin-resource-policy')).toBe('cross-origin');
    expect(Buffer.from(await whole.arrayBuffer()).equals(SOUND)).toBe(true);
    expect(counted).toBe(SOUND.length);
    const part = await ask(address!, { headers: { range: 'bytes=100-299' } });
    expect([part.status, part.headers.get('content-range')]).toEqual([
      206,
      `bytes 100-299/${SOUND.length}`,
    ]);
    const head = await ask(address!, { method: 'HEAD' });
    expect(head.headers.get('content-length')).toBe(String(SOUND.length));
  });

  it('refuses every kept address and validator once the access ends', async () => {
    const [address] = await enclosures();
    const kept: [string, string][] = [];
    for (const path of [feed(), address!])
      kept.push([path, (await ask(path)).headers.get('etag')!]);
    const states = async () => {
      const seen = new Set<string>();
      for (const [path, etag] of kept)
        for (const method of ['GET', 'HEAD'])
          for (const range of [{}, { range: 'bytes=0-9' }] as Record<string, string>[]) {
            const r = await ask(path, { method, headers: { 'if-none-match': etag, ...range } });
            seen.add(`${r.status} ${r.headers.get('cache-control')}`);
          }
      return [...seen];
    };
    reads = 0;
    expect(await states()).toEqual(['304 private, no-cache']);
    await revoke();
    expect(await states()).toEqual(['404 private, no-store']);
    const range = { headers: { range: 'bytes=0-9' } };
    expect((await ask(address!, range)).status).toBe(404);
    expect(reads).toBe(0);
    await grant();
    expect(await states()).toEqual(['304 private, no-cache']);
  });

  it('gives one answer for a wrong key, another site and an unknown file', async () => {
    const [address] = await enclosures();
    for (const asked of [
      ask('/_podcast/personal/nee/feed.xml'),
      ask('/_podcast/personal/nee/episode.mp3'),
      ask(personalPodcastPath(key, 'episode.mp3')),
      ask(feed().replace('feed.xml', 'poster.jpg')),
      ask(feed(), { tenant: OTHER }),
      ask(address!, { tenant: OTHER }),
    ]) {
      const { status, headers } = await asked;
      expect([status, headers.get('cache-control')]).toEqual([404, 'private, no-store']);
    }
  });
});
