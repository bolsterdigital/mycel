// The play action of an episode's own MP3 and the address it grants (ADR 046 rule 7), over a
// directory store: the grant as JSON and as a player page, the sound whole, by HEAD and by range,
// always `private, no-store`, and the test ADR 040 asks of every grant: grant, withdraw, then a
// HEAD and a range GET on the kept address refuse without a byte read. An episode for supporters
// (ADR 048 rule 12) plays for its reader and for nobody who copied the address. Who gets a grant and what
// closes one is core's `play.test.ts`.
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
  type Principal,
} from '@mycel/core';
import { FakeClock, MemoryUnitOfWork, silentMp3 } from '@mycel/core/testing';
import { grantAudioPlay, serveGrantedAudio } from './play.js';

const TENANT = '01900000-0000-7000-8000-00000000aaaa';
const OTHER = '01900000-0000-7000-8000-00000000bbbb';
const OWN = silentMp3(400);
const dir = await mkdtemp(join(tmpdir(), 'mycel-play-'));
afterAll(() => rm(dir, { recursive: true, force: true }));

describe("the play action of an episode's own MP3", () => {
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
  const deps = { uow, blobs };
  const site = { back: (path: string) => `/site${path}`, defaultLocale: 'nl' };
  let itemId: string;

  const press = (
    fields: Record<string, string> = {},
    tenant = TENANT,
    id = itemId,
    reader: Principal | null = null
  ) =>
    grantAudioPlay(
      deps,
      { id: tenant, ...DEFAULT_ACCESS },
      { itemId: id, locale: 'nl' },
      new Request('https://probe.example/', { method: 'POST', body: new URLSearchParams(fields) }),
      site,
      reader
    );
  const listen = (
    query: string,
    { method = 'GET', headers = {}, tenant = TENANT, locale = 'nl', reader = null } = {} as {
      method?: string;
      headers?: Record<string, string>;
      tenant?: string;
      locale?: string;
      reader?: Principal | null;
    }
  ) =>
    serveGrantedAudio(
      deps,
      { id: tenant, ...DEFAULT_ACCESS },
      { itemId, locale },
      new Request(`https://probe.example/play${query}`, { method, headers }),
      reader
    );
  const granted = async () => ((await (await press({ renew: '1' })).json()) as { src: string }).src;

  beforeAll(async () => {
    const podcast = await invoker.run(useCases.createPodcast, admin, {
      slug: 'show',
      title: { nl: 'Show' },
      category: 'News',
    });
    const { id: audioId } = await invoker.run(useCases.createEpisodeAudio, admin, {
      filename: 'aflevering.mp3',
      bytes: OWN.length,
    });
    await invoker.run(useCases.uploadEpisodeAudio, admin, {
      id: audioId,
      index: 0,
      bytes: bytesToBase64(OWN),
    });
    const { item, revision } = await invoker.run(useCases.createItem, admin, {
      slug: 'zelf-opgenomen',
      document: {
        type: 'article',
        defaultLocale: 'nl',
        locales: ['nl'],
        title: { nl: 'Zelf <opgenomen>' },
        podcast: { kind: 'episode', podcastId: podcast.id, audioId },
        blocks: [],
      },
    });
    itemId = item.id;
    await invoker.run(useCases.publishItem, admin, {
      itemId,
      revisionId: revision.id,
      locale: 'nl',
    });
  });

  it('grants an address to the page and a player page without script', async () => {
    const json = await press({ renew: '1' });
    expect([json.status, json.headers.get('cache-control')]).toEqual([200, 'private, no-store']);
    const grant = (await json.json()) as { src: string; seconds: number; lifetime: number };
    expect(grant).toMatchObject({ seconds: 10, lifetime: 3600 });
    expect(grant.src).toMatch(/^\?file=[0-9a-f-]{36}&exp=\d+&sig=/);

    const page = await press();
    expect([page.status, page.headers.get('cache-control')]).toEqual([200, 'private, no-store']);
    expect(page.headers.get('content-security-policy')).toContain("script-src 'none'");
    const html = await page.text();
    expect(html).toContain('<h1>Zelf &lt;opgenomen&gt;</h1>');
    expect(html).toMatch(/<audio controls autoplay[^>]+src="\?file=/);
    expect(html).toContain('href="/site/articles/zelf-opgenomen"');

    // Another site has no such article, and neither has an address that is no id.
    expect((await press({ renew: '1' }, OTHER)).status).toBe(404);
    expect((await press({}, TENANT, 'geen-id')).status).toBe(404);
  });

  it('sends the sound whole, by HEAD and by range, to be kept by nobody', async () => {
    const src = await granted();
    const whole = await listen(src);
    expect([whole.status, whole.headers.get('content-length')]).toEqual([200, String(OWN.length)]);
    expect(whole.headers.get('content-type')).toBe('audio/mpeg');
    expect(whole.headers.get('cache-control')).toBe('private, no-store');
    expect(whole.headers.get('referrer-policy')).toBe('no-referrer');
    expect(Buffer.from(await whole.arrayBuffer()).equals(OWN)).toBe(true);
    const part = await listen(src, { headers: { range: 'bytes=100-299' } });
    expect([part.status, part.headers.get('content-range')]).toEqual([
      206,
      `bytes 100-299/${OWN.length}`,
    ]);
    expect(part.headers.get('cache-control')).toBe('private, no-store');
    expect(Buffer.from(await part.arrayBuffer()).equals(OWN.subarray(100, 300))).toBe(true);
    const head = await listen(src, { method: 'HEAD' });
    expect([head.status, head.headers.get('accept-ranges')]).toEqual([200, 'bytes']);
  });

  it('refuses an address that was changed, is for another place or has no grant', async () => {
    const src = await granted();
    const query = new URLSearchParams(src);
    const refused = async (response: Promise<Response>) => {
      const { status, headers } = await response;
      expect([status, headers.get('cache-control')]).toEqual([404, 'private, no-store']);
    };
    reads = 0;
    await refused(listen(''));
    await refused(listen(`?file=${query.get('file')}&exp=${query.get('exp')}&sig=x`));
    query.set('exp', String(Number(query.get('exp')) + 60));
    await refused(listen(`?${query}`));
    await refused(listen(src, { tenant: OTHER }));
    await refused(listen(src, { locale: 'en' }));
    expect(reads).toBe(0);
  });

  it('closes a kept address when the grant expires and when the article is withdrawn', async () => {
    const src = await granted();
    const kept = { 'if-none-match': (await listen(src)).headers.get('etag')! };
    expect((await listen(src, { headers: kept })).status).toBe(304);
    await invoker.run(useCases.unpublishItem, admin, { itemId, locale: 'nl' });
    reads = 0;
    for (const asked of [
      { method: 'HEAD' },
      { headers: { range: 'bytes=0-99' } },
      { headers: kept },
    ]) {
      const response = await listen(src, asked);
      expect([response.status, response.headers.get('cache-control')]).toEqual([
        404,
        'private, no-store',
      ]);
    }
    expect(reads).toBe(0);
    const again = await press({ renew: '1' });
    expect([again.status, await again.json()]).toEqual([404, null]);
    expect(await (await press()).text()).not.toContain('<audio');
  });

  it('ends with the grant', async () => {
    const { item } = await invoker.run(useCases.getItem, admin, { itemId });
    await invoker.run(useCases.publishItem, admin, {
      itemId,
      revisionId: item.latestRevisionId,
      locale: 'nl',
    });
    const src = await granted();
    clock.advance(3599_000);
    expect((await listen(src)).status).toBe(200);
    clock.advance(1000);
    expect((await listen(src)).status).toBe(404);
  });

  it('plays an episode for members in the session of its reader alone', async () => {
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
    const { id: supporterId } = await invoker.run(useCases.getSupporter, admin, { email });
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
    const reader = readerPrincipal(TENANT, sessionId);
    const { item, revision } = await invoker.run(useCases.getItem, admin, { itemId });
    const { revision: closed } = await invoker.run(useCases.updateItem, admin, {
      itemId,
      baseRevisionId: item.latestRevisionId,
      document: {
        ...revision.document,
        lead: { nl: 'Voor leden.' },
        access: { level: 'members', teaser: 'lead' },
      } as never,
    });
    await invoker.run(useCases.publishItem, admin, {
      itemId,
      revisionId: closed.id,
      locale: 'nl',
    });

    // A visitor gets no address and no title of what they may not hear.
    const refused = await press();
    expect(refused.status).toBe(404);
    expect(await refused.text()).not.toContain('<audio');
    const page = await press({}, TENANT, itemId, reader);
    expect(page.status).toBe(200);
    expect(await page.text()).toMatch(/<audio controls autoplay[^>]+src="\?file=/);
    const { src } = (await (await press({ renew: '1' }, TENANT, itemId, reader)).json()) as {
      src: string;
    };
    const range = { range: 'bytes=100-299' };
    const part = await listen(src, { headers: range, reader });
    expect([part.status, part.headers.get('cache-control')]).toEqual([206, 'private, no-store']);
    await part.arrayBuffer();

    const kept = { 'if-none-match': part.headers.get('etag')! };
    const closedFor = async (who: Principal | null) => {
      reads = 0;
      for (const asked of [{}, { method: 'HEAD' }, { headers: range }, { headers: kept }]) {
        const { status, headers } = await listen(src, { ...asked, reader: who });
        expect([status, headers.get('cache-control')]).toEqual([404, 'private, no-store']);
      }
      expect(reads).toBe(0);
    };
    await closedFor(null);
    await invoker.run(useCases.signoutReader, reader, {});
    await closedFor(reader);
  });
});
