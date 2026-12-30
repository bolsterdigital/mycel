// How a page counts a large campaign (repository.ts § LARGE): exact outside a page and below ten
// thousand, and for fifteen seconds the same number on every page of one tenant's campaign.
import { sql } from 'kysely';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Invoker, buildRegistry, systemPrincipal, useCases, type Principal } from '@mycel/core';
import {
  FakeClock,
  FakeDns,
  FakeInputHasher,
  FakeSigner,
  adminOf,
  memoryPlatform,
  runSuffix,
} from '@mycel/core/testing';
import { createDb, createUnitOfWork, uuidv7Ids, withTenant } from '../index.js';
import { migrateSchema, requireDatabase, testTenant } from '../testing.js';

const { skip, operator, app } = requireDatabase('app');

describe.skipIf(skip)('the count of a large campaign', () => {
  const owner = createDb(operator);
  const db = createDb(app);
  const uow = createUnitOfWork(db, {
    clock: new FakeClock(),
    ids: uuidv7Ids,
    signer: new FakeSigner(),
    inputHasher: new FakeInputHasher(),
    dns: new FakeDns(),
    platform: memoryPlatform,
  });
  const invoker = new Invoker(buildRegistry(), uow);

  async function campaign(name: string, signatures: number) {
    const { id: tenant } = await testTenant(owner, `count-${name}-${runSuffix()}`);
    const { id } = await invoker.run(useCases.composeCampaign, adminOf(tenant), {
      kind: 'petition',
      title: { nl: 'Red het park' },
      defaultLocale: 'nl',
      locales: ['nl'],
    });
    const sign = (n: number) =>
      withTenant(owner, systemPrincipal(tenant, 'test'), (trx) =>
        sql`with s as (
              insert into supporters (tenant_id, id, email, first_seen, last_activity, lists,
                                      applied_through_at, applied_through_id, pending_lists, grants)
              select ${tenant}, gen_random_uuid(), gen_random_uuid() || '@example.org', now(),
                     now(), '{}', now(), 'seed', '{}', '[]'::jsonb
              from generate_series(1, ${n}::int) returning id)
            insert into campaign_participations
              (tenant_id, campaign_id, supporter_id, submission_id, confirmed_at)
            select ${tenant}, ${id}, s.id, gen_random_uuid(), now() from s`.execute(trx)
      );
    await sign(signatures);
    const count = (reader: Principal) =>
      uow.read!(reader, async (ctx) => (await ctx.campaigns.activeCounts([id])).get(id));
    return {
      sign,
      page: () => uow.share(() => count(systemPrincipal(tenant, 'test'))),
      exact: () => count(systemPrincipal(tenant, 'test')),
    };
  }

  beforeAll(() => migrateSchema(operator));
  afterEach(() => {
    vi.useRealTimers();
  });
  afterAll(async () => {
    await db.destroy();
    await owner.destroy();
  });

  it('is kept for fifteen seconds on a page, and exact anywhere else', async () => {
    const large = await campaign('large', 10_000);
    vi.useFakeTimers({ toFake: ['Date'] });
    expect(await large.page()).toBe(10_000);
    await large.sign(1);
    expect(await large.page()).toBe(10_000);
    expect(await large.exact()).toBe(10_001);
    vi.setSystemTime(Date.now() + 15_000);
    expect(await large.page()).toBe(10_001);
  });

  it('is always exact below ten thousand', async () => {
    const small = await campaign('small', 3);
    expect(await small.page()).toBe(3);
    await small.sign(1);
    expect(await small.page()).toBe(4);
  });
});
