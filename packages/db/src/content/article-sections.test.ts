// An article in more than one section (ADR 012 rule 1, amended 2026-12-28): it stands once in the
// archive, the feed, the overview and the search filter of each, the first is the one a card shows,
// and a search counts it once in its kind. One scenario over the memory adapter and over Postgres,
// held to the same answer. Then, over Postgres alone, what was stored before 0132: a revision and a
// bulk plan that name one `sectionId`, which read as a list of one while their rows stay as they
// were. Beside the adapter rules because that suite is at its size ceiling.
// Rejected: an old revision in the memory adapter, which never holds a document it did not parse.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import { Invoker, anonymousPrincipal, buildRegistry, useCases, type UnitOfWork } from '@mycel/core';
import {
  FakeClock,
  FakeDns,
  FakeInputHasher,
  FakeSigner,
  MemoryUnitOfWork,
  TENANT,
  adminOf,
  memoryPlatform,
  runSuffix,
} from '@mycel/core/testing';
import { createDb, createUnitOfWork, uuidv7Ids } from '../index.js';
import { migrateSchema, requireDatabase, testTenant } from '../testing.js';

const { skip, operator: operatorUrl, app: appUrl } = requireDatabase('app');

/** Three sections and three published articles, an hour apart: `beide`, then `een`, then `los`. */
async function seed(uow: UnitOfWork, clock: FakeClock, tenant: string) {
  const invoker = new Invoker(buildRegistry(), uow);
  const admin = adminOf(tenant);
  const visitor = anonymousPrincipal(tenant, ['content:read']);
  const section = async (slug: string, nl: string) =>
    (await invoker.run(useCases.createSection, admin, { slug, title: { nl } })).id;
  const stad = await section('stad', 'Stad');
  const water = await section('water', 'Water');
  const sport = await section('sport', 'Sport');
  const publish = async (slug: string, sectionIds: string[]) => {
    clock.advance(3_600_000);
    const { item, revision } = await invoker.run(useCases.createItem, admin, {
      slug,
      document: {
        type: 'article',
        defaultLocale: 'nl',
        locales: ['nl'],
        title: { nl: `Singel ${slug}` },
        blocks: [],
        sectionIds,
      },
    });
    await invoker.run(useCases.publishItem, admin, {
      itemId: item.id,
      revisionId: revision.id,
      locale: 'nl',
    });
    return { itemId: item.id, revision };
  };
  const beide = await publish('beide', [water, stad]);
  const een = await publish('een', [stad]);
  await publish('los', []);

  const slugs = (rows: { slug: string }[]) => rows.map((r) => r.slug).join(' ');
  const inSection = async (slug: string, id: string) => {
    const found = await invoker.run(useCases.findPublished, visitor, {
      q: 'singel',
      locale: 'nl',
      section: slug,
    });
    return {
      archive: slugs(
        (await invoker.run(useCases.getPublicSection, visitor, { slug, locale: 'nl' })).articles
      ),
      feed: slugs(
        (await invoker.run(useCases.getFeed, visitor, { section: slug, locale: 'nl' })).entries
      ),
      overview: slugs(
        (
          await invoker.run(useCases.getOverview, visitor, {
            props: { sectionId: id },
            locale: 'nl',
          })
        ).entries
      ),
      published: slugs(
        (await invoker.run(useCases.listPublished, visitor, { sectionId: id })).items
      ),
      worklist: slugs((await invoker.run(useCases.listItems, admin, { sectionId: id })).items),
      found: slugs(found.items),
      articles: found.facets.kinds.article,
      counts: found.facets.sections.map((s) => `${s.name}:${s.count}`).join(' '),
      cards: found.items.map((i) => i.section?.name).join(' '),
    };
  };
  const read = async (slug: string) => {
    const item = await invoker.run(useCases.getPublished, visitor, {
      type: 'article',
      slug,
      locale: 'nl',
    });
    return { section: item.section, sections: item.sections, more: slugs(item.readMore ?? []) };
  };
  const observe = async () => ({
    stad: await inSection('stad', stad),
    water: await inSection('water', water),
    sport: await inSection('sport', sport),
    // Filtered on a kind, an article in two sections still counts once in that kind.
    kind: (
      await invoker.run(useCases.findPublished, visitor, {
        q: 'singel',
        locale: 'nl',
        kind: 'article',
      })
    ).facets.kinds.article,
    beide: await read('beide'),
    los: await read('los'),
  });
  return { invoker, admin, stad, water, sport, beide, een, publish, read, observe };
}

const STAD = { slug: 'stad', name: 'Stad' };
const WATER = { slug: 'water', name: 'Water' };
const lists = (slugs: string) => ({
  archive: slugs,
  feed: slugs,
  overview: slugs,
  published: slugs,
  worklist: slugs,
  found: slugs,
});
const expected = {
  stad: { ...lists('een beide'), articles: 2, counts: 'Stad:2 Water:1', cards: 'Stad Water' },
  water: { ...lists('beide'), articles: 1, counts: 'Stad:2 Water:1', cards: 'Water' },
  sport: { ...lists(''), articles: 0, counts: 'Sport:0 Stad:2 Water:1', cards: '' },
  kind: 3,
  beide: { section: WATER, sections: [WATER, STAD], more: 'een los' },
  los: { section: null, sections: [], more: 'een beide' },
};

describe('an article in more than one section', () => {
  it('stands once in each of them over the memory adapter', async () => {
    const clock = new FakeClock();
    const { observe } = await seed(new MemoryUnitOfWork({ clock }), clock, TENANT);
    expect(await observe()).toEqual(expected);
  });

  describe.skipIf(skip)('over Postgres', () => {
    const operatorDb = createDb(operatorUrl);
    const appDb = createDb(appUrl);
    beforeAll(() => migrateSchema(operatorUrl));
    afterAll(async () => {
      await operatorDb.destroy();
      await appDb.destroy();
    });
    const site = async (name: string) => {
      const clock = new FakeClock(new Date(Date.now() - 48 * 3_600_000));
      const uow = createUnitOfWork(appDb, {
        clock,
        ids: uuidv7Ids,
        signer: new FakeSigner(),
        inputHasher: new FakeInputHasher(),
        dns: new FakeDns(),
        platform: memoryPlatform,
      });
      return seed(uow, clock, (await testTenant(operatorDb, `${name}-${runSuffix()}`)).id);
    };
    /** The stored text of a revision's document. */
    const stored = async (id: string) =>
      (
        await sql<{ text: string }>`
          select document::text as text from content_revisions where id = ${id}`.execute(operatorDb)
      ).rows[0]!.text;

    it('stands once in each of them', async () => {
      const { observe } = await site('rubrieken');
      expect(await observe()).toEqual(expected);
    });

    it('reads a revision from before the list as a list of one and leaves its row', async () => {
      const { invoker, admin, observe, read, publish, stad, water, een } = await site('oud');
      const geen = await publish('geen', []);
      for (const [id, section] of [
        [een.revision.id, stad],
        [geen.revision.id, null],
      ] as const)
        await sql`
          update content_revisions set document = (document - 'sectionIds')
            || jsonb_build_object('sectionId', ${section}::text) where id = ${id}`.execute(
          operatorDb
        );
      const before = [await stored(een.revision.id), await stored(geen.revision.id)];
      expect(before[0]).toContain('"sectionId"');

      const now = await observe();
      expect(now.stad).toEqual(expected.stad);
      expect(now.water).toEqual(expected.water);
      expect(await read('een')).toMatchObject({ section: STAD, sections: [STAD] });
      expect(await read('geen')).toMatchObject({ section: null, sections: [] });

      const { itemId } = een;
      const { revision } = await invoker.run(useCases.getItem, admin, { itemId });
      expect(revision.document).toMatchObject({ sectionIds: [stad] });
      const next = await invoker.run(useCases.updateItem, admin, {
        itemId,
        baseRevisionId: revision.id,
        document: { ...revision.document, sectionIds: [stad, water] } as never,
      });
      const { changes } = await invoker.run(useCases.diffRevisions, admin, {
        itemId,
        fromRevisionId: revision.id,
        toRevisionId: next.revision.id,
      });
      expect(changes).toEqual([{ path: 'sectionIds[1]', after: water }]);
      // The older revision publishes again over the newer one.
      for (const revisionId of [next.revision.id, revision.id])
        await invoker.run(useCases.publishItem, admin, { itemId, revisionId, locale: 'nl' });
      expect(await read('een')).toMatchObject({ sections: [STAD] });
      expect([await stored(een.revision.id), await stored(geen.revision.id)]).toEqual(before);
    });

    it('carries out a bulk plan that was prepared before the list', async () => {
      const { invoker, admin, een, stad, sport } = await site('plan');
      const { itemId, revision } = een;
      const plan = await invoker.run(useCases.createBulk, admin, {
        locale: 'nl',
        items: [
          {
            itemId,
            baseRevisionId: revision.id,
            operation: {
              kind: 'save',
              publish: false,
              document: { ...revision.document, sectionIds: [sport] } as never,
            },
          },
        ],
      });
      const old = (path: string) => sql`(${sql.raw(path)} - 'sectionIds')
        || jsonb_build_object('sectionId', ${sport}::text)`;
      await sql`
        update content_bulk_plan_items set
          selection = jsonb_set(selection, '{operation,document}',
            ${old("(selection#>'{operation,document}')")}),
          preview = jsonb_set(preview, '{candidate}', ${old("(preview->'candidate')")})
        where plan_id = ${plan.id}`.execute(operatorDb);

      expect(await invoker.run(useCases.getBulk, admin, { planId: plan.id })).toEqual(plan);
      const step = await invoker.run(useCases.resumeBulk, admin, { planId: plan.id, version: 1 });
      expect(step.result.status).toBe('changed');
      const saved = await invoker.run(useCases.getItem, admin, { itemId });
      expect(saved.revision.document).toMatchObject({ sectionIds: [sport] });
      expect(stad).not.toBe(sport);
    });
  });
});
