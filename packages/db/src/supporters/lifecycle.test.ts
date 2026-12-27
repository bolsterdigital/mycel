// `admit` and `allows` read only what one address can depend on. This suite holds
// that narrow read to core's rules over the whole register: whatever mix of addresses, moves and
// registrations a tenant holds, both give the same answer (ADR 032). Rejected: a list of chosen
// cases, because a missed dependency is by definition one nobody thought to write down; the
// chosen cases stay in the adapter rules and the erasure conformance.
//
// Skips without DATABASE_URL and APP_DATABASE_URL; in CI that is a failure.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Kysely } from 'kysely';
import { admissionFor, allowsLifecycle, emailKey, systemPrincipal } from '@mycel/core';
import { runSuffix } from '@mycel/core/testing';
import { createDb, uuidv7, withTenant } from '../index.js';
import type { Database } from '../infra/schema.js';
import { closeTenantWork, migrateSchema, requireDatabase, testTenant } from '../testing.js';
import { lifecycleEvidence, lifecycleRepository } from './lifecycle.js';

const { skip, operator: operatorUrl, app: appUrl } = requireDatabase('app');

/** Repeatable pseudo-random numbers, so a failure names a seed that fails again. */
const random = (seed: number) => (n: number) => {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return Math.floor((seed / 2147483648) * n);
};

describe.skipIf(skip)('lifecycle reads', () => {
  const operatorDb = createDb(operatorUrl);
  const appDb = createDb(appUrl);
  const run = runSuffix();
  let tenantId: string;

  beforeAll(async () => {
    await migrateSchema(operatorUrl);
    tenantId = (await testTenant(operatorDb, `lifecycle-${run}`)).id;
  });
  afterAll(async () => {
    await closeTenantWork(operatorDb, [tenantId]);
    await Promise.all([operatorDb.destroy(), appDb.destroy()]);
  });

  /** Runs in one tenant transaction that is always rolled back. */
  const discarded = async (work: (trx: Kysely<Database>) => Promise<void>) => {
    const undo = new Error('undo');
    await withTenant(appDb, systemPrincipal(tenantId, 'test'), async (trx) => {
      await work(trx);
      throw undo;
    }).catch((e) => {
      if (e !== undo) throw e;
    });
  };
  const at = (minute: number) => new Date(Date.UTC(2026, 11, 1, 9, minute));
  const hashOf = (email: string) => emailKey(tenantId, email, 'erasure');

  const supporter = (trx: Kysely<Database>, id: string, email: string) =>
    trx
      .insertInto('supporters')
      .values({
        tenant_id: tenantId,
        id,
        email,
        first_seen: at(0),
        last_activity: at(0),
        applied_through_at: at(0),
        applied_through_id: 'seed',
        updated_at: at(0),
      } as never)
      .execute();
  const lifecycle = async (trx: Kysely<Database>, id: string, email: string, minute: number) =>
    trx
      .insertInto('supporter_lifecycles')
      .values({
        tenant_id: tenantId,
        id,
        email_hash: await hashOf(email),
        submission_id: id,
        started_at: at(minute),
      })
      .execute();
  const registration = async (trx: Kysely<Database>, id: string, email: string, minute: number) =>
    trx
      .insertInto('erasures')
      .values({
        tenant_id: tenantId,
        supporter_id: id,
        email_hash: await hashOf(email),
        erased_at: at(minute),
        actor: JSON.stringify({ kind: 'system', id: 'test' }),
      } as never)
      .onConflict((oc) => oc.doNothing())
      .execute();

  it('answers as core does over the whole register', async () => {
    const seen = { none: 0, refused: 0, joined: 0, opened: 0, movedAway: 0 };
    for (let seed = 1; seed <= 60; seed++) {
      const pick = random(seed);
      const emails = ['a', 'b', 'c', 'd'].map((n) => `${n}-${seed}-${run}@example.org`);
      await discarded(async (trx) => {
        const ids: string[] = [];
        const free = new Set(emails);
        for (let i = 0; i < 5; i++) {
          const id = uuidv7();
          ids.push(id);
          if (pick(4)) await lifecycle(trx, id, emails[pick(4)]!, pick(30));
          // A projection may hold another address than its lifecycle: she moved.
          const email = emails[pick(4)]!;
          if (pick(3) && free.delete(email)) await supporter(trx, id, email);
        }
        for (let i = pick(6); i > 0; i--)
          await registration(trx, ids[pick(5)]!, emails[pick(4)]!, pick(30));

        const all = await lifecycleEvidence(trx);
        const projections = await trx.selectFrom('supporters').select(['id', 'email']).execute();
        const repository = lifecycleRepository(trx, tenantId);
        for (const email of emails) {
          const hash = await hashOf(email);
          for (const id of [undefined, ...ids])
            expect(await repository.allows(email, id), `seed ${seed} allows`).toBe(
              allowsLifecycle(hash, id, all.registrations, all.lifecycles)
            );
        }
        // One admission per seed, because it writes: the evidence above is the state before it.
        const email = emails[pick(4)]!;
        const hash = await hashOf(email);
        const submission = uuidv7();
        const now = at(pick(40));
        const moved = new Set(projections.filter((p) => p.email !== email).map((p) => p.id));
        const wanted = admissionFor(
          hash,
          submission,
          now,
          all.registrations,
          all.lifecycles,
          moved
        );
        expect(await repository.admit(email, submission, now), `seed ${seed} admit`).toBe(wanted);
        if (wanted === undefined) seen.none++;
        else if (wanted === null) seen.refused++;
        else if (wanted === submission) seen.opened++;
        else seen.joined++;
        const ignoringMoves = admissionFor(
          hash,
          submission,
          now,
          all.registrations,
          all.lifecycles
        );
        if (wanted !== ignoringMoves) seen.movedAway++;
      });
    }
    // Every outcome of the rule came by, or the comparison above proves less than it says.
    for (const [outcome, times] of Object.entries(seen)) expect(times, outcome).toBeGreaterThan(0);
  });

  it('reads no more rows when the tenant holds more supporters', async () => {
    const email = `one-${run}@example.org`;
    await discarded(async (trx) => {
      const mine = uuidv7();
      await registration(trx, uuidv7(), email, 1);
      await lifecycle(trx, mine, email, 2);
      await supporter(trx, mine, email);
      for (let i = 0; i < 40; i++) {
        const id = uuidv7();
        const other = `other-${i}-${run}@example.org`;
        await supporter(trx, id, other);
        await lifecycle(trx, id, other, 2);
        await registration(trx, uuidv7(), other, 1);
      }
      let rows = 0;
      const counted = trx.withPlugin({
        transformQuery: ({ node }) => node,
        transformResult: async ({ result }) => {
          rows += result.rows.length;
          return result;
        },
      });
      const repository = lifecycleRepository(counted, tenantId);
      expect(await repository.admit(email, uuidv7(), at(5))).toBe(mine);
      expect(await repository.allows(email, mine)).toBe(true);
      expect(rows).toBeLessThan(12);
    });
  });
});
