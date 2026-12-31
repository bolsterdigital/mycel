// A supporter's own feed (ADR 048) through the running server, as a podcast app asks for it: no
// cookie, only the address. The feed names an episode for members that the public feed leaves out,
// its file answers by range, and after the reader ends the address the feed, a HEAD and a range on
// the kept addresses are 404s nobody stores. The address is made with the use case, because the
// reader's page has no screen for it yet. Who may hear what is core's `podcast/personal.test.ts`.
import { randomUUID } from 'node:crypto';
import { expect, type APIRequestContext } from '@playwright/test';
import { HmacSigner } from '@mycel/api';
import { blobStoreFor, loadConfig } from '@mycel/api/compose';
import {
  SupporterEvent,
  bytesToBase64,
  ingest,
  readerPrincipal,
  systemPrincipal,
  useCases,
} from '@mycel/core';
import { silentMp3 } from '@mycel/core/testing';
import { tenantId, withInvoker } from '../invoker';

/** `slug` is a podcast that is on. */
export async function exercisePersonalFeed(request: APIRequestContext, slug: string) {
  const tenant = await tenantId();
  const system = systemPrincipal(tenant, 'e2e');
  const sound = silentMp3(900);
  const sessionId = randomUUID();
  const reader = readerPrincipal(tenant, sessionId);
  const extra = {
    // The server's own signer: the key in the address has to be one it accepts.
    signer: new HmacSigner(process.env['SIGNING_SECRET']!),
    media: { blobs: blobStoreFor(loadConfig()), images: undefined as never },
  };
  const key = await withInvoker(async (invoker, uow) => {
    const podcastId = (await uow.run(system, (ctx) => ctx.podcasts.findBySlug(slug)))!.id;
    const { id: audioId } = await invoker.run(useCases.createEpisodeAudio, system, {
      filename: 'leden.mp3',
      bytes: sound.length,
    });
    await invoker.run(useCases.uploadEpisodeAudio, system, {
      id: audioId,
      index: 0,
      bytes: bytesToBase64(sound),
    });
    const { item, revision } = await invoker.run(useCases.createItem, system, {
      slug: `${slug}-leden`,
      document: {
        type: 'article',
        defaultLocale: 'nl',
        locales: ['nl'],
        title: { nl: 'Alleen voor leden' },
        lead: { nl: 'Een aflevering voor steuners.' },
        access: { level: 'members', teaser: 'lead' },
        podcast: { kind: 'episode', podcastId, audioId },
        blocks: [],
      } as never,
    });
    await invoker.run(useCases.publishItem, system, {
      itemId: item.id,
      revisionId: revision.id,
      locale: 'nl',
    });
    const email = `${slug}@example.org`;
    const now = new Date();
    await uow.run(system, async (ctx) => {
      await ingest(
        ctx,
        SupporterEvent.parse({
          schema: 'wings.supporter-event.v1',
          id: `seen-${slug}`,
          type: 'newsletter.subscribed',
          email,
          occurred_at: now.toISOString(),
          source: 'e2e',
          source_site: 'urn:mycel:e2e',
          source_ref: email,
          props: { list: 'podcast' },
        })
      );
    });
    const supporter = await invoker.run(useCases.getSupporter, system, { email });
    await uow.run(system, (ctx) =>
      ctx.readerSessions.insert({
        id: sessionId,
        supporterId: supporter.id,
        createdAt: now,
        expiresAt: new Date(now.getTime() + 3_600_000),
        revokedAt: null,
      })
    );
    const made = await invoker.run(useCases.createReaderPodcastFeed, reader, {
      podcast: slug,
      locale: 'nl',
    });
    return made.key!;
  }, extra);

  const publicFeed = await (await request.get(`/probe/podcasts/${slug}/feed.xml`)).text();
  expect(publicFeed).not.toContain('Alleen voor leden');
  expect(publicFeed).not.toContain('/_podcast/personal/');

  const feed = `/probe/_podcast/personal/${key}/feed.xml`;
  const answer = await request.get(feed);
  expect([answer.status(), answer.headers()['cache-control']]).toEqual([200, 'private, no-cache']);
  const xml = await answer.text();
  expect(xml).toContain('Alleen voor leden');
  expect(xml).toContain('Vis &amp; otter');
  expect(xml).not.toContain(key);
  const named = /<enclosure url="([^"]*\/_podcast\/personal\/[^"]+)"/.exec(xml)![1]!;
  const file = `/probe${new URL(named).pathname.replace(/^\/probe(?=\/)/, '')}`;
  const range = { headers: { range: 'bytes=10-19' } };
  const part = await request.get(file, range);
  expect([part.status(), part.headers()['content-range']]).toEqual([
    206,
    `bytes 10-19/${sound.length}`,
  ]);

  await withInvoker(
    (invoker) => invoker.run(useCases.deleteReaderPodcastFeed, reader, { podcast: slug }),
    extra
  );
  for (const url of [feed, file])
    for (const method of ['GET', 'HEAD']) {
      const refused = await request.fetch(url, { method, ...range });
      expect([refused.status(), refused.headers()['cache-control']], url).toEqual([
        404,
        'private, no-store',
      ]);
    }
}
