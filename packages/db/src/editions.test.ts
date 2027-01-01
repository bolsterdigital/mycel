// Newsletter editions through Postgres (ADR 042, migration 0104): `publishedCards` leaves an
// edition out of an article overview, a section archive and a feed, and lists it where editions
// are asked for; a `stories` block reads its piece of the site from the published revision; and
// the table refuses an edition that is a page and a page profile on an article, whatever the
// caller. The cases one by one are the memory suite
// (packages/core/src/content/published/stories.test.ts); this proves the adapter answers the same.

import { describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import { Invoker, anonymousPrincipal, buildRegistry, useCases } from '@mycel/core';
import {
  FakeClock,
  expectedNewsletterArchive,
  observeNewsletterArchive,
  memoryEmailRenderer,
  FakeDns,
  FakeInputHasher,
  FakeSigner,
  MemoryBlobStore,
  MemoryLogger,
  adminOf,
  memoryImageProcessor,
  memoryPlatform,
  runSuffix,
} from '@mycel/core/testing';
import { createDb, createUnitOfWork, uuidv7Ids } from './index.js';
import { closeTenantWork, requireDatabase, testTenant } from './testing.js';

const { skip, operator: operatorUrl, app: appUrl } = requireDatabase('app');
const HOUR = 60 * 60 * 1000;
const DELIVERY = { email: { listId: 'nieuwsbrief', subject: { nl: 'Editie' } } };

describe.skipIf(skip)('newsletter editions in Postgres (ADR 042)', () => {
  it('reserves archives per list and locale in both representations', async () => {
    const owner = createDb(operatorUrl);
    const app = createDb(appUrl);
    const made: string[] = [];
    try {
      const tenant = await testTenant(owner, `archive-${runSuffix()}`, { locales: ['nl', 'en'] });
      made.push(tenant.id);
      const uow = createUnitOfWork(app, {
        clock: new FakeClock(),
        ids: uuidv7Ids,
        log: new MemoryLogger(),
        signer: new FakeSigner(),
        inputHasher: new FakeInputHasher(),
        dns: new FakeDns(),
        platform: memoryPlatform,
        emailRenderer: memoryEmailRenderer,
        media: { blobs: new MemoryBlobStore(), images: memoryImageProcessor },
      });
      const invoker = new Invoker(buildRegistry(), uow);
      expect(await observeNewsletterArchive(invoker, uow, adminOf(tenant.id))).toEqual(
        expectedNewsletterArchive
      );
      // An index row from before mail-only editions were left out finds nothing either.
      await sql`
        insert into content_search
          (tenant_id, item_id, revision_id, locale, title, body, teaser, access_level, tier_ids,
           profile)
        select i.tenant_id, i.id, l.published_revision_id, l.locale,
               array_to_tsvector(array['ouderij']), array_to_tsvector(array['ouderij']), null,
               'public', '{}'::uuid[], 'edition'
        from content_items i join content_item_locales l on l.item_id = i.id
        where i.tenant_id = ${tenant.id} and i.slug = 'by-mail'`.execute(owner);
      const visitor = anonymousPrincipal(tenant.id, ['content:read']);
      const old = { q: 'ouderij', locale: 'nl' };
      expect((await invoker.run(useCases.findPublished, visitor, old)).total).toBe(0);
    } finally {
      // The four editions it sends would go out with the next worker on this database.
      await closeTenantWork(owner, made);
      await app.destroy();
      await owner.destroy();
    }
  });

  it('lists an edition only where editions are asked for and reads its pieces', async () => {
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
      const tenant = (await testTenant(operatorDb, `ed-${runSuffix()}`)).id;
      const admin = adminOf(tenant);
      const visitor = anonymousPrincipal(tenant, ['content:read']);
      const section = (
        await invoker.run(useCases.createSection, admin, { slug: 'stad', title: { nl: 'Stad' } })
      ).id;
      const item = async (slug: string, over: Record<string, unknown> = {}) => {
        clock.advance(HOUR);
        const { item, revision } = await invoker.run(useCases.createItem, admin, {
          slug,
          document: {
            type: 'article',
            defaultLocale: 'nl',
            locales: ['nl'],
            title: { nl: `NL ${slug}` },
            blocks: [],
            ...over,
          } as never,
        });
        await invoker.run(useCases.publishItem, admin, {
          itemId: item.id,
          revisionId: revision.id,
          locale: 'nl',
        });
        return item.id;
      };
      const piece = await item('stuk', { sectionIds: [section], lead: { nl: 'Zo begint het.' } });
      const editionId = await item('editie', {
        profile: 'edition',
        delivery: DELIVERY,
        sectionIds: [section],
        blocks: [{ type: 'stories', version: 1, props: { stories: [{ itemId: piece }] } }],
      });

      const listed = async (source: 'article' | 'edition') =>
        (
          await invoker.run(useCases.getOverview, visitor, {
            props: { source, limit: '12' } as never,
            locale: 'nl',
          })
        ).entries.map((e) => e.slug);
      expect(await listed('article')).toEqual(['stuk']);
      expect(await listed('edition')).toEqual(['editie']);
      const feed = await invoker.run(useCases.getFeed, visitor, { locale: 'nl' });
      expect(feed.entries.map((e) => e.slug)).toEqual(['stuk']);
      const archive = await invoker.run(useCases.getPublicSection, visitor, {
        slug: 'stad',
        locale: 'nl',
      });
      expect(archive.articles.map((a) => a.slug)).toEqual(['stuk']);

      const edition = await invoker.run(useCases.getPublished, visitor, {
        type: 'article',
        slug: 'editie',
        locale: 'nl',
      });
      expect(edition.blocks.map((b) => b.type)).toEqual(['stories']);

      const filter = (editionSent: boolean) =>
        invoker.run(useCases.listItems, admin, {
          type: 'article',
          profile: 'edition',
          editionSent,
        });
      expect((await filter(false)).items.map((i) => i.id)).toEqual([editionId]);
      expect((await filter(true)).total).toBe(0);
      const stored = await invoker.run(useCases.getItem, admin, { itemId: editionId });
      await uow.run(admin, (ctx) =>
        ctx.mailEditions.insert({
          id: ctx.ids.next(),
          itemId: editionId,
          list: 'nieuwsbrief',
          recipients: 1,
          skipped: 0,
          sentAt: clock.now(),
          locales: [
            {
              locale: 'nl',
              revisionId: stored.revision.id,
              subject: 'Editie',
              html: '<p>Test</p>',
              text: 'Test',
            },
          ],
        })
      );
      expect((await filter(false)).total).toBe(0);
      expect((await filter(true)).items.map((i) => i.id)).toEqual([editionId]);

      const copies = await Promise.all([
        invoker.run(useCases.duplicateItem, admin, { itemId: editionId }),
        invoker.run(useCases.duplicateItem, admin, { itemId: editionId }),
      ]);
      expect(new Set(copies.map((copy) => copy.item.slug)).size).toBe(2);
      expect((await filter(false)).total).toBe(2);

      // The table holds the rule too: an edition is an article, a page profile is a page's.
      for (const [type, profile] of [
        ['page', 'edition'],
        ['article', 'event'],
      ] as const)
        await expect(
          sql`update content_items set type = ${type}, profile = ${profile}
              where id = ${piece}::uuid`.execute(operatorDb)
        ).rejects.toThrow(/content_items_profile_type_check/);
    } finally {
      await Promise.all([operatorDb.destroy(), appDb.destroy()]);
    }
  });
});
