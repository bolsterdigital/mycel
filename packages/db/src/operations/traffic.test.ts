// The month of traffic against Postgres (0116): what the in-memory sums cannot prove. Additions
// at the same moment all count, a site reads and claims its own month only, the claim of the
// signal is given once, and the table refuses a day that is not the first.
// Skips without a database; in CI that is a failure.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import { systemPrincipal, type Principal } from '@mycel/core';
import {
  FakeClock,
  FakeDns,
  FakeInputHasher,
  FakeSigner,
  memoryPlatform,
  runSuffix,
} from '@mycel/core/testing';
import { createDb, createUnitOfWork, uuidv7Ids } from '../index.js';
import { closeTenantWork, migrateSchema, requireDatabase, testTenant } from '../testing.js';

const { skip, operator: operatorUrl, app: appUrl } = requireDatabase('app');

describe.skipIf(skip)('the traffic of a site over Postgres', () => {
  const operatorDb = createDb(operatorUrl);
  const appDb = createDb(appUrl);
  const run = runSuffix();
  const clock = new FakeClock(new Date('2026-12-28T12:00:00Z'));
  const uow = createUnitOfWork(appDb, {
    clock,
    ids: uuidv7Ids,
    signer: new FakeSigner(),
    inputHasher: new FakeInputHasher(),
    dns: new FakeDns(),
    platform: memoryPlatform,
  });
  let [a, b]: Principal[] = [];
  const MONTH = '2026-12-01';
  const month = (site: Principal, m = MONTH) => uow.run(site, (ctx) => ctx.traffic.month(m));

  beforeAll(async () => {
    await migrateSchema(operatorUrl);
    const sites = [];
    for (const name of ['a', 'b'])
      sites.push(
        systemPrincipal((await testTenant(operatorDb, `traffic-${name}-${run}`)).id, 'traffic-test')
      );
    [a, b] = sites;
  });

  afterAll(async () => {
    await closeTenantWork(operatorDb, [a?.tenantId ?? '', b?.tenantId ?? '']);
    await operatorDb.destroy();
    await appDb.destroy();
  });

  it('adds what processes write at the same moment and keeps sites and months apart', async () => {
    expect(await month(a!)).toEqual({ audio: 0, video: 0 });
    await Promise.all(
      Array.from({ length: 8 }, () =>
        uow.run(a!, (ctx) => ctx.traffic.add(MONTH, 'audio', 5_000_000_000))
      )
    );
    await uow.run(a!, async (ctx) => {
      await ctx.traffic.set(MONTH, 'video', 9);
      await ctx.traffic.set(MONTH, 'video', 7);
      await ctx.traffic.add('2026-11-01', 'audio', 3);
    });
    await uow.run(b!, (ctx) => ctx.traffic.add(MONTH, 'audio', 1));
    expect(await month(a!)).toEqual({ audio: 40_000_000_000, video: 7 });
    expect(await month(a!, '2026-11-01')).toEqual({ audio: 3, video: 0 });
    expect(await month(b!)).toEqual({ audio: 1, video: 0 });
  });

  it('claims the signal once, for the site and the month that reached the mark', async () => {
    const claim = (site: Principal, threshold: number, m = MONTH) =>
      uow.run(site, (ctx) => ctx.traffic.claimSignal(m, threshold, clock.now()));
    expect(await claim(a!, 40_000_000_008)).toBe(false);
    expect(await claim(b!, 40_000_000_007)).toBe(false);
    expect(await claim(a!, 40_000_000_007, '2026-11-01')).toBe(false);
    const both = await Promise.all([claim(a!, 40_000_000_007), claim(a!, 40_000_000_007)]);
    expect(both.filter(Boolean)).toHaveLength(1);
    expect(await claim(a!, 1)).toBe(false);
    // A later total written over it does not open the month again.
    await uow.run(a!, (ctx) => ctx.traffic.set(MONTH, 'video', 8));
    expect(await claim(a!, 1)).toBe(false);
  });

  it('refuses a month that is not a first day, and a negative sum', async () => {
    const insert = (day: string, bytes: number) =>
      sql`insert into media_traffic (tenant_id, month, audio_bytes)
          values (${a!.tenantId}, ${day}::date, ${bytes})`.execute(operatorDb);
    await expect(insert('2026-10-02', 1)).rejects.toThrow('media_traffic_month_check');
    await expect(insert('2026-10-01', -1)).rejects.toThrow('media_traffic_audio_bytes_check');
  });
});
