// The result mails (0108) against Postgres: what the memory store cannot prove. Of two
// workers that report the same closing one gets through, a site sees and forgets its own rows
// only, and a member's choice sits on their own row, survives a value this version does not know
// and stays out of the tenant export, while what was reported travels with it.
//
// Skips without DATABASE_URL and APP_DATABASE_URL; in CI that is a failure.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import {
  Invoker,
  buildRegistry,
  systemPrincipal,
  useCases,
  type Principal,
  type TransactionContext,
} from '@mycel/core';
import {
  FakeDns,
  FakeInputHasher,
  FakeSigner,
  memoryPlatform,
  principal,
  runSuffix,
} from '@mycel/core/testing';
import { createDb, createUnitOfWork, uuidv7, uuidv7Ids } from '../index.js';
import { readTenant } from '../portability/export.js';
import { closeTenantWork, migrateSchema, requireDatabase, testTenant } from '../testing.js';

const { skip, operator: operatorUrl, app: appUrl } = requireDatabase('app');

describe.skipIf(skip)('result mails conformance', () => {
  const operatorDb = createDb(operatorUrl);
  const appDb = createDb(appUrl);
  const uow = createUnitOfWork(appDb, {
    clock: { now: () => new Date() },
    ids: uuidv7Ids,
    signer: new FakeSigner(),
    inputHasher: new FakeInputHasher(),
    dns: new FakeDns({}),
    platform: memoryPlatform,
  });
  const invoker = new Invoker(buildRegistry(), uow);
  const run = runSuffix();
  let site = '';
  let other = '';
  let member: Principal;
  const as = <T>(tenant: string, fn: (ctx: TransactionContext) => Promise<T>) =>
    uow.run(systemPrincipal(tenant, 'test'), fn);

  beforeAll(async () => {
    await migrateSchema(operatorUrl);
    site = (await testTenant(operatorDb, `results-${run}`)).id;
    other = (await testTenant(operatorDb, `results-b-${run}`)).id;
    const invited = await invoker.run(useCases.inviteMember, systemPrincipal(site, 't'), {
      email: `member-${run}@example.org`,
      capabilities: ['content:read'],
    });
    member = principal({
      tenantId: site,
      capabilities: ['content:read'],
      actor: { kind: 'operator', operatorId: invited.operatorId },
    });
  });
  afterAll(async () => {
    await closeTenantWork(operatorDb, [site, other].filter(Boolean));
    await operatorDb.destroy();
    await appDb.destroy();
  });

  it('lets one of two workers through, per site, until it is forgotten', async () => {
    const campaign = uuidv7();
    const record = (tenant: string) =>
      as(tenant, async (ctx) => {
        const first = await ctx.resultMails.record('closing', campaign, new Date());
        // Hold the row while the other worker asks for it.
        await new Promise((resolve) => setTimeout(resolve, 50));
        return first;
      });
    expect((await Promise.all([record(site), record(site)])).sort()).toEqual([false, true]);
    expect(await as(other, (ctx) => ctx.resultMails.recorded('closing'))).toEqual(new Set());
    expect(await record(other)).toBe(true);

    await as(other, (ctx) => ctx.resultMails.forget('closing', campaign));
    expect(await as(site, (ctx) => ctx.resultMails.recorded('closing'))).toEqual(
      new Set([campaign])
    );
    expect(await record(other)).toBe(true);
  });

  it('keeps a choice on the member’s own row, and out of the export', async () => {
    const read = () => invoker.run(useCases.getResultMails, member, {});
    expect(await read()).toEqual({ closing: true });
    await invoker.run(useCases.updateResultMails, member, { closing: false });
    expect(await read()).toEqual({ closing: false });
    // The same person on a site they do not work on.
    await expect(
      invoker.run(useCases.updateResultMails, { ...member, tenantId: other }, { closing: false })
    ).rejects.toMatchObject({ code: 'not_found' });

    const lines: Record<string, string[]> = {};
    await readTenant(operatorDb, site, (table, line) => {
      (lines[table] ??= []).push(line);
    });
    expect(lines['tenant_memberships']).toHaveLength(1);
    expect(lines['tenant_memberships']![0]).not.toContain('result_mails_off');
    expect(lines['result_mails']).toHaveLength(1);

    await sql`update tenant_memberships set result_mails_off = '{later}'
      where tenant_id = ${site}`.execute(operatorDb);
    expect(await read()).toEqual({ closing: true });
  });
});
