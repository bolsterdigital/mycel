// A closed site against Postgres (0117, ADR 047): what the memory store cannot prove. The setting
// reaches both lookups that run before a tenant context exists; a code is redeemed once under
// concurrency; the foreign key ends a pass with the membership under forced RLS, for a removed
// member and for an erased operator; another site sees neither; an export carries the setting and
// no pass; and the janitor reaches only what is long over.
//
// Skips without DATABASE_URL, APP_DATABASE_URL and AUTH_DATABASE_URL; in CI that is a failure.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import {
  Invoker,
  anonymousPrincipal,
  buildRegistry,
  issueSitePassCode,
  redeemSitePassCode,
  sitePassStands,
  startSitePass,
  systemPrincipal,
  useCases,
} from '@mycel/core';
import {
  FakeDns,
  FakeInputHasher,
  FakeSigner,
  memoryPlatform,
  runSuffix,
  testPlatformActor,
} from '@mycel/core/testing';
import {
  createDb,
  createIdentityStore,
  createSiteDirectory,
  createUnitOfWork,
  eraseOperator,
  sweepRateLimits,
  uuidv7Ids,
} from '../index.js';
import { TABLES, readTenant } from '../portability/export.js';
import { closeTenantWork, migrateSchema, requireDatabase, testTenant } from '../testing.js';

const { skip, operator: operatorUrl, app: appUrl, auth: authUrl } = requireDatabase('app', 'auth');

describe.skipIf(skip)('closed site conformance', () => {
  const operatorDb = createDb(operatorUrl);
  const appDb = createDb(appUrl);
  const authDb = createDb(authUrl);
  const run = runSuffix();
  const uow = createUnitOfWork(appDb, {
    clock: { now: () => new Date() },
    ids: uuidv7Ids,
    signer: new FakeSigner(),
    inputHasher: new FakeInputHasher(),
    dns: new FakeDns(),
    platform: memoryPlatform,
  });
  const invoker = new Invoker(buildRegistry(), uow);
  const sites = createSiteDirectory(authDb, { ttlMs: 0 });
  const identity = createIdentityStore(authDb, uuidv7Ids);
  let site = { id: '', hostname: '' };
  let other = '';

  beforeAll(async () => {
    await migrateSchema(operatorUrl);
    const closed = await testTenant(operatorDb, `dicht-${run}`, { visibility: 'closed' });
    site = { id: closed.id, hostname: closed.primaryHostname! };
    other = (await testTenant(operatorDb, `open-${run}`)).id;
  });
  afterAll(async () => {
    await closeTenantWork(operatorDb, [site.id, other].filter(Boolean));
    await operatorDb.destroy();
    await appDb.destroy();
    await authDb.destroy();
  });

  const admin = (tenantId = site.id) => systemPrincipal(tenantId, 'test');
  const member = async (name: string) =>
    (
      await invoker.run(useCases.inviteMember, admin(), {
        email: `${name}-${run}@example.org`,
        capabilities: ['content:read'],
      })
    ).operatorId;
  const code = async (operatorId: string) => {
    const { secret, state } = await startSitePass();
    const issued = await uow.run(admin(), (ctx) => issueSitePassCode(ctx, operatorId, state));
    return { secret, code: issued! };
  };
  const redeem = (c: { code: string; secret: string }) =>
    uow.run(anonymousPrincipal(site.id, []), (ctx) => redeemSitePassCode(ctx, c.code, c.secret));
  const stands = (token: string, tenantId = site.id) =>
    uow.run(anonymousPrincipal(tenantId, []), (ctx) => sitePassStands(ctx, token));

  it('reaches the site directory and the identity store, from creation on', async () => {
    const seen = async () => [
      (await sites.resolve(site.hostname))!.access.visibility,
      (await identity.tenantAccess(site.id)).visibility,
    ];
    expect(await seen()).toEqual(['closed', 'closed']);
    expect((await identity.tenantAccess(other)).visibility).toBe('public');
    await invoker.run(useCases.updateSiteVisibility, admin(), { visibility: 'public' });
    expect(await seen()).toEqual(['public', 'public']);
    await invoker.run(useCases.updateSiteVisibility, admin(), { visibility: 'closed' });
    expect(await seen()).toEqual(['closed', 'closed']);
  });

  it('gives one of two simultaneous requests the pass, on this site only', async () => {
    const issued = await code(await member('race'));
    const made = (await Promise.all([redeem(issued), redeem(issued)])).filter((p) => p !== null);
    expect(made).toHaveLength(1);
    expect(await stands(made[0]!.token)).toBe(true);
    expect(await stands(made[0]!.token, other)).toBe(false);
  });

  it('ends a pass with the membership and with an erased operator', async () => {
    const removed = await member('removed');
    const erased = await member('erased');
    const passes = [
      (await redeem(await code(removed)))!.token,
      (await redeem(await code(erased)))!.token,
    ];
    await invoker.run(useCases.removeMember, admin(), { operatorId: removed });
    await eraseOperator(operatorDb, erased, testPlatformActor);
    expect(await Promise.all(passes.map((t) => stands(t)))).toEqual([false, false]);
  });

  it('keeps five rows per operator', async () => {
    const busy = await member('busy');
    for (let i = 0; i < 7; i++) await redeem(await code(busy));
    const { rows } = await sql<{ n: number }>`select count(*)::int as n from site_passes
      where operator_id = ${busy}`.execute(operatorDb);
    expect(rows[0]!.n).toBe(5);
  });

  it('exports the setting and never a pass, and sweeps only what is over', async () => {
    const lines: string[] = [];
    await readTenant(operatorDb, site.id, (table, line) => {
      if (table === 'site_visibility') lines.push(line);
    });
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0]!)).toMatchObject({ visibility: 'closed' });
    expect(TABLES.site_passes).toBe('operational');

    const sweeper = await member('sweep');
    const live = (await redeem(await code(sweeper)))!.token;
    const old = (await redeem(await code(sweeper)))!.token;
    await sql`update site_passes set created_at = now() - interval '14 hours',
        expires_at = now() - interval '2 hours'
      where token_hash = encode(sha256(${old}::bytea), 'hex')`.execute(operatorDb);
    await sweepRateLimits(operatorDb);
    const { rows } = await sql<{ n: number }>`select count(*)::int as n from site_passes
      where operator_id = ${sweeper}`.execute(operatorDb);
    expect(rows[0]!.n).toBe(1);
    expect(await stands(live)).toBe(true);
  });
});
