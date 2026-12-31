// The personal podcast feeds against Postgres (0127, ADR 048): what the in-memory store cannot
// prove. A feed of site A is no row to site B or without a site, the application can make and delete
// one and change nothing, two renewals at once leave one address, an erasure deletes the row, and a
// deleted podcast takes its feeds along. What a feed opens is core's `podcast/personal.test.ts`.
//
// Skips without DATABASE_URL and APP_DATABASE_URL; in CI that is a failure.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import {
  Invoker,
  SupporterEvent,
  buildRegistry,
  ingest,
  systemPrincipal,
  useCases,
} from '@mycel/core';
import {
  FakeDns,
  FakeInputHasher,
  FakeSigner,
  memoryPlatform,
  runSuffix,
} from '@mycel/core/testing';
import {
  applyErasures,
  createDb,
  createUnitOfWork,
  uuidv7,
  uuidv7Ids,
  withTenant,
} from '../index.js';
import { closeTenantWork, migrateSchema, requireDatabase, testTenant } from '../testing.js';

const { skip, operator: operatorUrl, app: appUrl } = requireDatabase('app');

describe.skipIf(skip)('personal podcast feeds in Postgres', () => {
  const operatorDb = createDb(operatorUrl);
  const appDb = createDb(appUrl);
  const uow = createUnitOfWork(appDb, {
    clock: { now: () => new Date() },
    ids: uuidv7Ids,
    signer: new FakeSigner(),
    inputHasher: new FakeInputHasher(),
    dns: new FakeDns(),
    platform: memoryPlatform,
  });
  const invoker = new Invoker(buildRegistry(), uow);
  const run = runSuffix();
  const admin = (tenant: string) => systemPrincipal(tenant, 'test');
  let a = '';
  let b = '';
  let podcastId = '';

  async function supporter(name: string) {
    const email = `${name}-${run}@example.org`;
    await uow.run(admin(a), (ctx) =>
      ingest(
        ctx,
        SupporterEvent.parse({
          schema: 'wings.supporter-event.v1',
          id: `${name}-${run}`,
          type: 'newsletter.subscribed',
          email,
          occurred_at: new Date().toISOString(),
          source: 'test',
          source_site: 'urn:mycel:test',
          source_ref: email,
          props: { list: 'news' },
        })
      )
    );
    return { email, id: (await invoker.run(useCases.getSupporter, admin(a), { email })).id };
  }
  const feed = (supporterId: string, podcast = podcastId) => ({
    id: uuidv7(),
    supporterId,
    podcastId: podcast,
    createdAt: new Date(),
  });
  const podcast = async (slug: string) =>
    (
      await invoker.run(useCases.createPodcast, admin(a), {
        slug: `${slug}-${run}`,
        title: { nl: slug },
        category: 'News',
      })
    ).id;
  const get = (tenant: string, id: string) =>
    uow.run(admin(tenant), (ctx) => ctx.personalFeeds.get(id));

  beforeAll(async () => {
    await migrateSchema(operatorUrl);
    a = (await testTenant(operatorDb, `feeds-a-${run}`)).id;
    b = (await testTenant(operatorDb, `feeds-b-${run}`)).id;
    podcastId = await podcast('show');
  });
  afterAll(async () => {
    await closeTenantWork(operatorDb, [a, b]);
    await operatorDb.destroy();
    await appDb.destroy();
  });

  it('keeps a feed to its site, to make and to delete and never to change', async () => {
    const { id } = await supporter('sam');
    const mine = feed(id);
    await uow.run(admin(a), (ctx) => ctx.personalFeeds.replace(mine));
    expect(await get(a, mine.id)).toEqual(mine);
    expect(await get(b, mine.id)).toBeNull();
    const seen = await sql<{ n: string }>`select count(*) as n from podcast_feeds`.execute(appDb);
    expect(Number(seen.rows[0]!.n)).toBe(0);
    for (const statement of [
      sql`update podcast_feeds set supporter_id = id`,
      sql`update podcast_feeds set created_at = now()`,
    ])
      await expect(withTenant(appDb, admin(a), (trx) => statement.execute(trx))).rejects.toThrow(
        /permission denied/
      );
    await uow.run(admin(b), async (ctx) => {
      expect(await ctx.personalFeeds.remove(id, podcastId)).toBe(false);
      expect(await ctx.personalFeeds.ofSupporter(id)).toEqual([]);
    });
    const next = feed(id);
    await uow.run(admin(a), (ctx) => ctx.personalFeeds.replace(next));
    expect(await get(a, mine.id)).toBeNull();
    expect(await uow.run(admin(a), (ctx) => ctx.personalFeeds.ofSupporter(id))).toEqual([next]);
  });

  it('leaves one address after two renewals at once', async () => {
    const { id, email } = await supporter('kim');
    // As the use case does: under the lock of the supporter's address.
    const renew = () =>
      uow.run(admin(a), async (ctx) => {
        await ctx.supporters.lock(email);
        await ctx.personalFeeds.replace(feed(id));
      });
    await Promise.all([renew(), renew(), renew()]);
    expect(await uow.run(admin(a), (ctx) => ctx.personalFeeds.ofSupporter(id))).toHaveLength(1);
  });

  it('goes with an erased supporter and with a deleted podcast, and nothing else does', async () => {
    const [gone, stays] = [await supporter('gone'), await supporter('stays')];
    const other = await podcast('ander');
    const feeds = [feed(gone.id), feed(stays.id), feed(stays.id, other)];
    for (const f of feeds) await uow.run(admin(a), (ctx) => ctx.personalFeeds.replace(f));
    await uow.run(admin(a), (ctx) => ctx.erasures.register(gone.id, gone.email));
    expect(await applyErasures(operatorDb, a)).toBeGreaterThan(0);
    await invoker.run(useCases.deletePodcast, admin(a), { podcastId: other });
    const left = [];
    for (const f of feeds) left.push(!!(await get(a, f.id)));
    expect(left).toEqual([false, true, false]);
    expect(await applyErasures(operatorDb, a)).toBe(0);
  });
});
