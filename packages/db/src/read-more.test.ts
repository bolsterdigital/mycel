// "Read more" (MY-304) through Postgres: the two `publishedCards` reads behind it, with the
// section, `exclude`, `restricted` and locale filters of the adapter and its `newest` order, on a
// tenant of its own so other suites' articles cannot fill the row. The cases one by one are the
// memory suite (packages/core/src/content/published/read-more.test.ts); this proves the adapter
// answers the same. The previous and next episode of a podcast (ADR 046 rule 5) are the same
// query's `beside` side with its `podcast` filter, here with equal first-publication times, which
// only the id orders.
// Rejected: a case in `content.test.ts`, which stands at the file-size limit.

import { describe, expect, it } from 'vitest';
import { Invoker, anonymousPrincipal, buildRegistry, useCases } from '@mycel/core';
import {
  FakeClock,
  FakeDns,
  FakeInputHasher,
  FakeSigner,
  MemoryLogger,
  adminOf,
  memoryPlatform,
  runSuffix,
} from '@mycel/core/testing';
import { createDb, createUnitOfWork, uuidv7Ids } from './index.js';
import { requireDatabase, testTenant } from './testing.js';

const { skip, operator: operatorUrl, app: appUrl } = requireDatabase('app');
const HOUR = 60 * 60 * 1000;

describe.skipIf(skip)('read more in Postgres (MY-304)', () => {
  it('picks the section first, fills up, and leaves out itself, drafts and other locales', async () => {
    const operatorDb = createDb(operatorUrl);
    const appDb = createDb(appUrl);
    const clock = new FakeClock(new Date(Date.now() - 48 * HOUR));
    const uow = createUnitOfWork(appDb, {
      clock,
      log: new MemoryLogger(),
      ids: uuidv7Ids,
      signer: new FakeSigner(),
      inputHasher: new FakeInputHasher(),
      dns: new FakeDns(),
      platform: memoryPlatform,
    });
    const invoker = new Invoker(buildRegistry(), uow);
    try {
      const run = runSuffix();
      const tenant = (await testTenant(operatorDb, `rm-${run}`, { locales: ['nl', 'en'] })).id;
      const admin = adminOf(tenant);
      const section = (
        await invoker.run(useCases.createSection, admin, { slug: 'stad', title: { nl: 'Stad' } })
      ).id;
      const item = async (slug: string, over: Record<string, unknown> = {}, locales = ['nl']) => {
        clock.advance(HOUR);
        const { item, revision } = await invoker.run(useCases.createItem, admin, {
          slug,
          document: {
            type: 'article',
            defaultLocale: 'nl',
            locales: ['nl', 'en'],
            title: { nl: `NL ${slug}`, en: `EN ${slug}` },
            blocks: [],
            ...over,
          } as never,
        });
        for (const locale of locales)
          await invoker.run(useCases.publishItem, admin, {
            itemId: item.id,
            revisionId: revision.id,
            locale,
          });
      };
      await item('stad-oud', { sectionIds: [section] });
      await item('los-oud');
      await item('leden', {
        sectionIds: [section],
        access: { level: 'members', teaser: 'lead' },
        lead: { nl: 'Voor leden.' },
      });
      await item('engels', { sectionIds: [section] }, ['en']);
      await item('concept', { sectionIds: [section] }, []);
      await item('los-nieuw');
      await item('stuk', { sectionIds: [section] });
      const read = await invoker.run(
        useCases.getPublished,
        anonymousPrincipal(tenant, ['content:read']),
        { type: 'article', slug: 'stuk', locale: 'nl' }
      );
      expect(read.readMore?.map((e) => [e.slug, e.restricted])).toEqual([
        ['leden', true],
        ['stad-oud', false],
        ['los-nieuw', false],
      ]);
      const archive = await invoker.run(
        useCases.getPublicSection,
        anonymousPrincipal(tenant, ['content:read']),
        { slug: 'stad', locale: 'nl', offset: 1, limit: 1 }
      );
      expect(archive.articles).toHaveLength(1);
      expect(archive.articles[0]).toMatchObject({
        slug: 'leden',
        restricted: true,
        summary: 'Voor leden.',
      });
      expect(archive.nextOffset).toBe(2);

      // Episodes: three published at the same moment in a podcast of their own, between an older
      // and a newer one; every pair follows the order of the podcast's page, and Read more skips
      // the pair. They share one uploaded file: an episode needs a recording to be published.
      const show = await invoker.run(useCases.createPodcast, admin, {
        slug: 'show',
        title: { nl: 'Show' },
        category: 'News',
      });
      await invoker.run(useCases.publishPodcast, admin, {
        podcastId: show.id,
        baseUpdatedAt: show.updatedAt,
      });
      const audioId = uuidv7Ids.next();
      await uow.run(admin, (ctx) =>
        ctx.episodeAudio.insert({
          id: audioId,
          filename: 'aflevering.mp3',
          bytes: 417,
          partBytes: 417,
          parts: ['0'.repeat(64)],
          scan: null,
          durationMs: 26,
          createdAt: clock.now(),
          updatedAt: clock.now(),
        })
      );
      const media = { podcast: { kind: 'episode', podcastId: show.id, audioId } };
      await item('ep-eerst', media);
      await item('ep-a', media);
      clock.advance(-HOUR);
      await item('ep-b', media);
      clock.advance(-HOUR);
      await item('ep-c', media);
      await item('ep-laatst', media);
      const visitor = anonymousPrincipal(tenant, ['content:read']);
      const order = (
        await invoker.run(useCases.getPublicPodcast, visitor, { slug: 'show', locale: 'nl' })
      ).episodes.map((a) => a.slug);
      expect(order[0]).toBe('ep-laatst');
      expect(order[4]).toBe('ep-eerst');
      for (const [i, slug] of order.entries()) {
        const { episodes, readMore } = await invoker.run(useCases.getPublished, visitor, {
          type: 'article',
          slug,
          locale: 'nl',
        });
        expect([episodes?.previous?.slug ?? null, episodes?.next?.slug ?? null]).toEqual([
          order[i + 1] ?? null,
          order[i - 1] ?? null,
        ]);
        const pair = [episodes?.previous?.id, episodes?.next?.id].filter(Boolean);
        expect(readMore?.filter((e) => pair.includes(e.id)) ?? []).toEqual([]);
      }
    } finally {
      await Promise.all([operatorDb.destroy(), appDb.destroy()]);
    }
  });
});
