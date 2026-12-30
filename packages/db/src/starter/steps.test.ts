// The first steps (0123) against Postgres: what the memory store cannot prove. Of two readers that
// find the same step at the same moment the first moment stays and both hear it; the visitor's side
// of a view pass, which has no rights of its own, may keep the moment, on that site alone; a member
// puts the steps away on their own row, which stays out of an export while the moments go along.
// Which step follows from what is packages/core/src/starter/steps.test.ts.
//
// Skips without DATABASE_URL and APP_DATABASE_URL; in CI that is a failure.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import {
  Invoker,
  anonymousPrincipal,
  buildRegistry,
  issueSitePassCode,
  redeemSitePassCode,
  startSitePass,
  systemPrincipal,
  useCases,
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
import { createDb, createUnitOfWork, uuidv7Ids } from '../index.js';
import { readTenant } from '../portability/export.js';
import { closeTenantWork, migrateSchema, requireDatabase, testTenant } from '../testing.js';

const { skip, operator: operatorUrl, app: appUrl } = requireDatabase('app');
const EARLY = new Date('2027-01-05T10:00:00.000Z');
const LATE = new Date('2027-01-05T11:00:00.000Z');

describe.skipIf(skip)('the first steps, conformance', () => {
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
  });
  const invoker = new Invoker(buildRegistry(), uow);
  const made: string[] = [];

  beforeAll(() => migrateSchema(operatorUrl));
  afterAll(async () => {
    await closeTenantWork(operatorDb, made);
    await operatorDb.destroy();
    await appDb.destroy();
  });

  /** A closed site whose examples are there, as far as its row goes, with one administrator. */
  const site = async (name: string) => {
    const { id } = await testTenant(operatorDb, `stappen-${name}-${run}`, { visibility: 'closed' });
    made.push(id);
    const admin = systemPrincipal(id, 'test');
    const as = <T>(fn: (ctx: TransactionContext) => Promise<T>) => uow.run(admin, fn);
    await as((ctx) =>
      ctx.starter.request({ pack: 'campaign', locale: 'nl', topic: 'other' }, new Date())
    );
    const settle = () => as((ctx) => ctx.starter.settle('placed', new Date()));
    const invite = async (email: string) =>
      (
        await invoker.run(useCases.inviteMember, admin, {
          email: `${email}-${run}@example.org`,
          capabilities: ['tenant:admin'],
        })
      ).operatorId;
    const operatorId = await invite(name);
    const kept = async () => (await as((ctx) => ctx.starter.get()))!.steps;
    return { id, admin, as, settle, invite, operatorId, kept };
  };

  it('keep the first moment, whichever of two readers comes second', async () => {
    const { as, settle, kept } = await site('samen');
    await settle();
    let second!: Promise<unknown>;
    const first = await as(async (ctx) => {
      const answer = await ctx.starter.keepSteps(['petition'], EARLY);
      // Waits for the row, and then reads what this transaction left.
      second = as((later) => later.starter.keepSteps(['petition', 'team'], LATE));
      await new Promise((resolve) => setTimeout(resolve, 100));
      return answer;
    });
    expect(first).toEqual({ petition: EARLY });
    expect(await second).toEqual({ petition: EARLY, team: LATE });
    expect(await kept()).toEqual({ petition: EARLY, team: LATE });
  });

  it('are kept by a view pass, for that site and once its examples are there', async () => {
    const mine = await site('mijn');
    const other = await site('ander');
    await other.settle();
    const view = async ({ id, as, operatorId }: typeof mine) => {
      const { secret, state } = await startSitePass();
      const code = await as((ctx) => issueSitePassCode(ctx, operatorId, state));
      return uow.run(anonymousPrincipal(id, []), (ctx) => redeemSitePassCode(ctx, code!, secret));
    };
    expect(await view(mine)).toMatchObject({ token: expect.any(String) });
    expect(await mine.kept()).toEqual({});
    await mine.settle();
    await view(mine);
    expect(await mine.kept()).toEqual({ view: expect.any(Date) });
    expect(await other.kept()).toEqual({});
  });

  it('are put away on the member’s own row, which no export has, unlike the moments', async () => {
    const { id, admin, as, settle, invite, operatorId } = await site('weg');
    await settle();
    const me = principal({ ...admin, actor: { kind: 'operator', operatorId } });
    const colleague = await invite('collega');
    await invoker.run(useCases.updateFirstSteps, me, { hidden: true });
    const hidden = (who: string) => as((ctx) => ctx.starter.stepsHidden(who));
    expect(await hidden(operatorId)).toBe(true);
    expect(await hidden(colleague)).toBe(false);
    // The same person on a site they do not work on.
    const { as: asOther } = await site('elders');
    expect(await asOther((ctx) => ctx.starter.stepsHidden(operatorId))).toBeNull();
    expect(await asOther((ctx) => ctx.starter.hideSteps(operatorId, true))).toBe(false);

    await invoker.run(useCases.completeFirstSteps, me, {});
    const lines: Record<string, string[]> = {};
    await readTenant(operatorDb, id, (table, line) => {
      (lines[table] ??= []).push(line);
    });
    expect(lines['tenant_memberships']).toHaveLength(2);
    expect(lines['tenant_memberships']!.join()).not.toContain('first_steps_hidden');
    // An empty site: nothing is left to clear, and there is a colleague.
    expect(JSON.parse(lines['site_starter']![0]!).steps).toEqual({
      examples: expect.any(String),
      team: expect.any(String),
    });

    // A later version kept a step this one does not know.
    await sql`update site_starter set steps = steps || '{"later": "2027-01-05T10:00:00.000Z"}'
      where tenant_id = ${id}`.execute(operatorDb);
    expect(Object.keys((await as((ctx) => ctx.starter.get()))!.steps).sort()).toEqual([
      'examples',
      'team',
    ]);
  });
});
