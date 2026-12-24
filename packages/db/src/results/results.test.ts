// The result mails (0108) against Postgres: what the memory store cannot prove. Of two
// workers that report the same closing one gets through, a site sees and forgets its own rows
// only; two workers that find the same step reached make one report, from counts and dates that
// Postgres gives; a month is reported once, from midnight to midnight; and a member's choice sits on their own row, survives a value this version does not know
// and stays out of the tenant export, while what was reported travels with it.
//
// Skips without DATABASE_URL and APP_DATABASE_URL; in CI that is a failure.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import {
  CAMPAIGN_MILESTONE_REACHED,
  Invoker,
  SupporterEvent,
  buildRegistry,
  ingest,
  reportMilestones,
  reportMonth,
  MONTH_REPORTED,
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
  let now = () => new Date();
  const uow = createUnitOfWork(appDb, {
    clock: { now: () => now() },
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

  it('reports a step once when two workers find it, and an old one never', async () => {
    const campaign = async (name: string, signed: Date) => {
      const { id } = await invoker.run(useCases.composeCampaign, systemPrincipal(site, 'test'), {
        kind: 'petition',
        title: { nl: name },
        defaultLocale: 'nl',
        locales: ['nl'],
        goal: { target: 100, milestones: [2] },
      });
      await as(site, async (ctx) => {
        const c = (await ctx.campaigns.get(id))!;
        await ctx.campaigns.update(
          { ...c, participation: { ...c.participation, state: 'open' } },
          c.updatedAt
        );
        for (const signer of ['een', 'twee']) {
          const ref = uuidv7();
          await ingest(
            ctx,
            SupporterEvent.parse({
              schema: 'wings.supporter-event.v1',
              id: `results-${ref}`,
              type: 'petition.signed',
              email: `${name}-${signer}-${run}@example.org`,
              occurred_at: signed.toISOString(),
              source: 'mycel',
              source_site: 'urn:mycel:test',
              source_ref: `submission:${ref}`,
              props: { campaign_id: id },
            })
          );
        }
      });
      return id;
    };
    const fresh = await campaign('nieuw', new Date(Date.now() - 60_000));
    const old = await campaign('oud', new Date(Date.now() - 8 * 86_400_000));
    const report = () =>
      as(site, async (ctx) => {
        const made = await reportMilestones(ctx);
        // Hold the rows while the other worker asks for them.
        await new Promise((resolve) => setTimeout(resolve, 50));
        return made;
      });
    expect((await Promise.all([report(), report()])).sort()).toEqual([0, 1]);
    expect(await report()).toBe(0);
    expect(await as(site, (ctx) => ctx.resultMails.recorded('milestone'))).toEqual(
      new Set([`${fresh}:2`, `${old}:2`])
    );
    const events = await operatorDb
      .selectFrom('outbox')
      .select('props')
      .where('tenant_id', '=', site)
      .where('type', '=', CAMPAIGN_MILESTONE_REACHED)
      .execute();
    expect(events.map((e) => e.props)).toMatchObject([
      { step: 2, next: 100, result: { campaignId: fresh, participants: 2 } },
    ]);
    await as(site, async (ctx) => {
      for (const id of [fresh, old]) await ctx.resultMails.forget('milestone', `${id}:2`);
    });
  });

  it('reports a month once when two workers find it, from midnight to midnight there', async () => {
    const join = (name: string, at: string, type = 'newsletter.subscribed') =>
      as(other, (ctx) =>
        ingest(
          ctx,
          SupporterEvent.parse({
            schema: 'wings.supporter-event.v1',
            id: `results-${uuidv7()}`,
            type,
            email: `${name}-${run}@example.org`,
            occurred_at: at,
            source: 'test',
            source_site: 'urn:mycel:test',
            source_ref: `month-${uuidv7()}`,
            props: { list: 'nieuws' },
          })
        )
      );
    // December 2026 in Amsterdam, to the second.
    await join('voor', '2026-11-30T22:59:59Z');
    await join('eerste', '2026-11-30T23:00:00Z');
    await join('laatste', '2026-12-31T22:59:59Z');
    await join('na', '2026-12-31T23:00:00Z');
    await join('voor', '2026-12-15T10:00:00Z', 'newsletter.unsubscribed');
    const report = () =>
      as(other, async (ctx) => {
        const made = await reportMonth(ctx);
        // Hold the row while the other worker asks for it.
        await new Promise((resolve) => setTimeout(resolve, 50));
        return made;
      });
    now = () => new Date('2027-01-01T07:30:00Z');
    try {
      expect((await Promise.all([report(), report()])).sort()).toEqual([0, 1]);
      expect(await report()).toBe(0);
    } finally {
      now = () => new Date();
    }
    const events = await operatorDb
      .selectFrom('outbox')
      .select('props')
      .where('tenant_id', '=', other)
      .where('type', '=', MONTH_REPORTED)
      .execute();
    expect(events.map((e) => e.props)).toMatchObject([
      {
        month: '2026-12',
        campaigns: [],
        lists: [{ list: 'nieuws', joined: 2, left: 1, members: 3 }],
        money: { received: [] },
      },
    ]);
  });

  it('keeps a choice on the member’s own row, and out of the export', async () => {
    const read = () => invoker.run(useCases.getResultMails, member, {});
    expect(await read()).toEqual({ closing: true, milestone: true, month: true });
    await invoker.run(useCases.updateResultMails, member, {
      closing: false,
      milestone: true,
      month: true,
    });
    expect(await read()).toEqual({ closing: false, milestone: true, month: true });
    // The same person on a site they do not work on.
    await expect(
      invoker.run(
        useCases.updateResultMails,
        { ...member, tenantId: other },
        { closing: false, milestone: true, month: true }
      )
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
    expect(await read()).toEqual({ closing: true, milestone: true, month: true });
  });
});
