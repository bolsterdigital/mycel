// Telling an example from the site's own work, and clearing the examples, against Postgres: the
// read sees one site's items under forced RLS and every kind of sender, and of two people who
// clear at the same moment one does it and the other hears that there is nothing left. What goes
// and what stays is packages/core/src/starter/examples.test.ts, over the memory store.
//
// Skips without DATABASE_URL and APP_DATABASE_URL; in CI that is a failure.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  Invoker,
  STARTER_SENDER,
  StarterInput,
  buildRegistry,
  runStarter,
  systemPrincipal,
  useCases,
  type Principal,
} from '@mycel/core';
import {
  FakeDns,
  FakeInputHasher,
  FakeSigner,
  MemoryBlobStore,
  memoryImageProcessor,
  memoryPlatform,
  runSuffix,
} from '@mycel/core/testing';
import { createDb, createUnitOfWork, uuidv7Ids } from '../index.js';
import { closeTenantWork, migrateSchema, requireDatabase, testTenant } from '../testing.js';

const { skip, operator: operatorUrl, app: appUrl } = requireDatabase('app');
const PHOTO = new TextEncoder().encode('\0\0\0\x1cftypavif');
const INPUT = StarterInput.parse({ name: 'Vrienden van het Wilgenpark', locale: 'nl' });

describe.skipIf(skip)('the examples a site still has, conformance', () => {
  const operatorDb = createDb(operatorUrl);
  const appDb = createDb(appUrl);
  const run = runSuffix();
  const uow = createUnitOfWork(appDb, {
    clock: { now: () => new Date() },
    ids: uuidv7Ids,
    signer: new FakeSigner(),
    inputHasher: new FakeInputHasher(),
    dns: new FakeDns(),
    platform: memoryPlatform,
    media: { blobs: new MemoryBlobStore(), images: memoryImageProcessor },
  });
  const invoker = new Invoker(buildRegistry(), uow);
  const made: string[] = [];

  beforeAll(() => migrateSchema(operatorUrl));
  afterAll(async () => {
    await closeTenantWork(operatorDb, made);
    await operatorDb.destroy();
    await appDb.destroy();
  });

  const site = async (name: string) => {
    const { id } = await testTenant(operatorDb, `voorbeeld-${name}-${run}`, {
      visibility: 'closed',
    });
    made.push(id);
    const admin = systemPrincipal(id, 'test');
    await uow.run(admin, (ctx) => ctx.starter.request(INPUT, new Date()));
    await runStarter(
      { uow, invoker, load: async () => PHOTO },
      systemPrincipal(id, STARTER_SENDER),
      INPUT,
      1
    );
    const items = async () =>
      (await invoker.run(useCases.listItems, admin, { limit: 100 })).items
        .map((i) => i.slug)
        .sort();
    const examples = async () =>
      (await invoker.run(useCases.listExamples, admin, {})).examples.map((e) => e.slug).sort();
    const save = async (slug: string, by: Principal) => {
      const { items: all } = await invoker.run(useCases.listItems, admin, { limit: 100 });
      const { id: itemId, latestRevisionId } = all.find((item) => item.slug === slug)!;
      const { revision } = await invoker.run(useCases.getItem, admin, { itemId });
      await invoker.run(useCases.updateItem, by, {
        itemId,
        baseRevisionId: latestRevisionId,
        document: { ...revision.document, lead: { nl: 'Van onszelf' } } as never,
      });
    };
    const going = async () =>
      (await invoker.run(useCases.listExamples, admin, {})).examples
        .filter((example) => !example.stays)
        .map((example) => example.id);
    return { admin, items, examples, save, going };
  };

  it('are the ones nobody saved, for the site that is asked', { timeout: 60_000 }, async () => {
    const mine = await site('mijn');
    const other = await site('ander');
    const all = [
      'index',
      'nieuws',
      'nieuwsbericht-1',
      'nieuwsbericht-2',
      'over-ons',
      'petitie',
      'zo-maak-je-deze-site-van-jullie',
    ];
    expect(await mine.examples()).toEqual(all);
    // A person, a key, and another job of the system itself, such as an import.
    const { admin } = mine;
    const operatorId = '01900000-0000-7000-8000-0000000450aa';
    await mine.save('nieuws', { ...admin, actor: { kind: 'operator', operatorId } });
    await mine.save('over-ons', { ...admin, actor: { kind: 'api-key', keyId: operatorId } });
    await mine.save('nieuwsbericht-1', systemPrincipal(admin.tenantId, 'import'));
    expect(await mine.examples()).toEqual([
      'index',
      'nieuwsbericht-2',
      'petitie',
      'zo-maak-je-deze-site-van-jullie',
    ]);
    expect(await other.examples()).toEqual(all);
  });

  it('go once when two people clear them at the same moment', { timeout: 60_000 }, async () => {
    const { admin, going, items, examples } = await site('samen');
    const itemIds = await going();
    expect(itemIds).toHaveLength(6);
    const clear = () => invoker.run(useCases.deleteExamples, admin, { itemIds });
    const outcomes = await Promise.allSettled([clear(), clear()]);
    expect(outcomes.map((o) => (o.status === 'fulfilled' ? 'done' : o.reason.code)).sort()).toEqual(
      ['conflict', 'done']
    );
    expect(await items()).toEqual(['index', 'nieuwsbrief']);
    expect(await examples()).toEqual(['index']);
    const { document, publication } = await invoker.run(useCases.getNavigation, admin, {});
    expect(document.menus.map((menu) => menu.nodes)).toEqual([[], []]);
    expect(publication).toHaveLength(1);
  });
});
