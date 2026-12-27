// Supporter admissions over Postgres (0010; ADR 015 rule 3 with ADR 019 rule 3, TODO #16): the
// seats `form.submit` reserves for addresses whose projection the outbox ingest has not written
// yet. Runs in the use case's own transaction as mycel_app, so a refused submission rolls its
// reservation back with everything else. `lock` is a transaction-scoped advisory lock per tenant,
// the pattern of `members.lock()`; `count` is one statement, so supporters and reservations come
// from one snapshot. The window comes from the injected clock, so a test can age a reservation.
// Rejected: `select ... for update` on the reservations (a first admission has no row to lock).
//
// Counting reads every supporter of the tenant while the tenant's lock is held, so on a large
// site it slows each signup a little more with every supporter. `recentCounts`
// keeps the last count of a large tenant for a minute while its limit is out of reach.
// Admissions of one tenant run one at a time, across processes, so what a minute can add is
// bounded by the time one submission takes: HEADROOM asks for a thousand a second, over twice
// what was measured with commits that did not wait for the disk. Rejected: a counter row kept
// by a trigger (ingest writes the projection before it takes the admission lock and a reader's
// sign-in after it, so the row lock and the advisory lock would deadlock), and the planner's
// estimate (it counts the table, not the tenant, and may be wrong in either direction).

import { sql, type Kysely } from 'kysely';
import { ADMISSION_WINDOW_MS, emailKey, type Clock, type SupporterAdmissions } from '@mycel/core';
import type { Database } from './schema.js';
import { advisoryLock } from './roles.js';

type Trx = Kysely<Database>;

/** Below this many supporters counting is cheap, so the answer is always exact. */
const CHEAP_COUNT = 10_000;
const COUNT_AGE_MS = 60_000;
/** Free seats that a minute of admissions cannot use up. */
const HEADROOM = 60_000;
const recentCounts = new Map<string, { n: number; at: number }>();

export function supporterAdmissions(trx: Trx, tenantId: string, clock: Clock): SupporterAdmissions {
  // Core's admission key: the table never holds the address itself, and an erasure finds the row.
  const hash = (email: string) => emailKey(tenantId, email, 'admission');
  const cutoff = () => new Date(clock.now().getTime() - ADMISSION_WINDOW_MS);
  return {
    async lock() {
      await advisoryLock(trx, 'admissions', tenantId);
    },
    async count(max) {
      const now = clock.now().getTime();
      const recent = recentCounts.get(tenantId);
      if (
        max !== undefined &&
        recent &&
        max - recent.n > HEADROOM &&
        now >= recent.at &&
        now - recent.at < COUNT_AGE_MS
      )
        return recent.n;
      const { rows } = await sql<{ n: string }>`
        select (select count(*) from supporters where tenant_id = ${tenantId})
             + (select count(*) from supporter_admissions
                where tenant_id = ${tenantId} and admitted_at > ${cutoff()}) as n`.execute(trx);
      const n = Number(rows[0]?.n ?? 0);
      if (n >= CHEAP_COUNT) recentCounts.set(tenantId, { n, at: now });
      else recentCounts.delete(tenantId);
      return n;
    },
    async pending(email) {
      const row = await trx
        .selectFrom('supporter_admissions')
        .select('email_hash')
        .where('tenant_id', '=', tenantId)
        .where('email_hash', '=', await hash(email))
        .where('admitted_at', '>', cutoff())
        .executeTakeFirst();
      return row !== undefined;
    },
    async reserve(email) {
      await trx
        .deleteFrom('supporter_admissions')
        .where('tenant_id', '=', tenantId)
        .where('admitted_at', '<=', cutoff())
        .execute();
      await trx
        .insertInto('supporter_admissions')
        .values({ tenant_id: tenantId, email_hash: await hash(email), admitted_at: clock.now() })
        .onConflict((oc) => oc.columns(['tenant_id', 'email_hash']).doNothing())
        .execute();
    },
    async release(email) {
      await trx
        .deleteFrom('supporter_admissions')
        .where('tenant_id', '=', tenantId)
        .where('email_hash', '=', await hash(email))
        .execute();
    },
  };
}
