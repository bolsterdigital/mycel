// Campaigns over Postgres (0049). The participation window and state are columns, so the database
// enforces an end after the start and no open archived campaign; the goal is a validated document
// and stays jsonb. `insert` uses `on conflict do nothing` for the two binding keys, so a lost race
// answers false instead of aborting the transaction. Rejected: the whole campaign as one jsonb
// column, which would leave the keys and checks to the application alone.
import { sql, type Kysely, type Selectable } from 'kysely';
import { Campaign, type CampaignParticipation, type CampaignRepository } from '@mycel/core';
import type { Database } from '../infra/schema.js';
import { stepIn, toIso } from '../infra/dates.js';
import { isSharedRead } from '../infra/shared-reads.js';

type Row = Selectable<Database['campaigns']>;

function read(row: Row): Campaign {
  return Campaign.parse({
    id: row.id,
    kind: row.kind,
    landingItemId: row.landing_item_id,
    formId: row.form_id,
    participation: {
      state: row.participation_state,
      opensAt: toIso(row.opens_at),
      closesAt: toIso(row.closes_at),
    },
    goal: row.goal ?? null,
    counterVisible: row.counter_visible,
    erasedCount: row.erased_count,
    startingCount: row.starting_count,
    archivedAt: toIso(row.archived_at),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  });
}

/** Everything a write may change; `erased_count` is the erasure's, never a use case's. */
const fields = (c: Campaign) => ({
  form_id: c.formId,
  participation_state: c.participation.state,
  opens_at: c.participation.opensAt,
  closes_at: c.participation.closesAt,
  goal: c.goal === null ? null : JSON.stringify(c.goal),
  counter_visible: c.counterVisible,
  starting_count: c.startingCount,
  archived_at: c.archivedAt,
  updated_at: c.updatedAt,
});

/**
 * A public page shows its campaign's count, and counting reads every participation: 15 ms per
 * page at 100,000 on the production server, almost as much as its other queries together
 *. So the reads of a page (`isSharedRead`) keep a large count for fifteen seconds in the
 * process, as the announcement bar does (ADR 045 rule 11); a public total per tenant and campaign
 * and nothing about a person. Below LARGE it is exact, and so is every count outside a page.
 * Rejected: a number kept on the campaign row, a second record beside the rows it counts.
 */
const LARGE = 10_000;
const COUNT_AGE_MS = 15_000;
/** A bound, not a budget: this many large campaigns in one process. */
const MAX_KEPT = 500;
const recentCounts = new Map<string, { n: number; at: number }>();

export function campaignRepository(trx: Kysely<Database>, tenantId: string): CampaignRepository {
  const rows = () => trx.selectFrom('campaigns').selectAll();
  const one = async (q: ReturnType<typeof rows>) => {
    const row = await q.executeTakeFirst();
    return row ? read(row) : null;
  };
  return {
    get: (id) => one(rows().where('id', '=', id)),
    lock: (id) => one(rows().where('id', '=', id).forUpdate()),
    byLandingItem: (itemId) => one(rows().where('landing_item_id', '=', itemId)),
    async byLandingItems(itemIds) {
      if (!itemIds.length) return new Map();
      const found = await rows()
        .where('landing_item_id', 'in', [...itemIds])
        .execute();
      return new Map(found.map((r) => [r.landing_item_id, read(r)]));
    },
    byForm: (formId) => one(rows().where('form_id', '=', formId)),
    shareByForm: (formId) => one(rows().where('form_id', '=', formId).forShare()),
    async list({ kind, archived }, offset, limit) {
      let q = rows().where(sql<boolean>`(archived_at is not null) = ${archived}`);
      if (kind) q = q.where('kind', '=', kind);
      const found = await q
        .orderBy('created_at', 'desc')
        .orderBy('id', 'desc')
        .offset(offset)
        .limit(limit)
        .execute();
      return found.map(read);
    },
    async insert(c) {
      const result = await trx
        .insertInto('campaigns')
        .values({
          id: c.id,
          tenant_id: tenantId,
          kind: c.kind,
          landing_item_id: c.landingItemId,
          erased_count: c.erasedCount,
          created_at: c.createdAt,
          ...fields(c),
        })
        .onConflict((oc) => oc.doNothing())
        .returning('id')
        .executeTakeFirst();
      return result !== undefined;
    },
    async update(c, base) {
      const result = await trx
        .updateTable('campaigns')
        .set(fields(c))
        .where('id', '=', c.id)
        .where('updated_at', '=', new Date(base))
        .executeTakeFirst();
      return result.numUpdatedRows === 1n;
    },
    // One statement: insert, or renew a withdrawn row; an active row stays as it is. `xmax = 0`
    // tells an insert from an update without a second read.
    async recordParticipation(p) {
      const row = await sql<{ inserted: boolean }>`
        insert into campaign_participations
          (tenant_id, campaign_id, supporter_id, submission_id, confirmed_at)
        values (${tenantId}, ${p.campaignId}, ${p.supporterId}, ${p.submissionId}, ${p.confirmedAt})
        on conflict (tenant_id, campaign_id, supporter_id) do update
          set submission_id = excluded.submission_id,
              confirmed_at = excluded.confirmed_at,
              withdrawn_at = null
          where campaign_participations.withdrawn_at is not null
        returning (xmax = 0) as inserted`.execute(trx);
      const first = row.rows[0];
      return !first ? 'unchanged' : first.inserted ? 'inserted' : 'renewed';
    },
    async withdrawParticipation(campaignId, supporterId, at) {
      const result = await trx
        .updateTable('campaign_participations')
        .set({ withdrawn_at: at })
        .where('campaign_id', '=', campaignId)
        .where('supporter_id', '=', supporterId)
        .where('withdrawn_at', 'is', null)
        .executeTakeFirst();
      return result.numUpdatedRows === 1n;
    },
    async participation(campaignId, supporterId): Promise<CampaignParticipation | null> {
      const row = await trx
        .selectFrom('campaign_participations')
        .selectAll()
        .where('campaign_id', '=', campaignId)
        .where('supporter_id', '=', supporterId)
        .executeTakeFirst();
      return row
        ? {
            campaignId: row.campaign_id,
            supporterId: row.supporter_id,
            submissionId: row.submission_id,
            confirmedAt: toIso(row.confirmed_at)!,
            withdrawnAt: toIso(row.withdrawn_at),
          }
        : null;
    },
    async activeCounts(ids) {
      const counts = new Map<string, number>();
      const page = isSharedRead(trx);
      const now = Date.now();
      const keyOf = (id: string) => `${tenantId}:${id}`;
      const ask = ids.filter((id) => {
        const recent = page ? recentCounts.get(keyOf(id)) : undefined;
        if (!recent || now < recent.at || now - recent.at >= COUNT_AGE_MS) return true;
        counts.set(id, recent.n);
        return false;
      });
      if (!ask.length) return counts;
      const found = await trx
        .selectFrom('campaign_participations')
        .select(['campaign_id', sql<number>`count(*)::int`.as('n')])
        .where('campaign_id', 'in', ask)
        .where('withdrawn_at', 'is', null)
        .groupBy('campaign_id')
        .execute();
      for (const { campaign_id: id, n } of found) {
        counts.set(id, n);
        if (!page || n < LARGE) continue;
        // Last in, so the first key is the one that was counted longest ago.
        recentCounts.delete(keyOf(id));
        if (recentCounts.size >= MAX_KEPT) recentCounts.delete(recentCounts.keys().next().value!);
        recentCounts.set(keyOf(id), { n, at: now });
      }
      return counts;
    },
    async participationsSince(from, until) {
      const found = await trx
        .selectFrom('campaign_participations')
        .select(['campaign_id', 'supporter_id', 'confirmed_at'])
        .where('withdrawn_at', 'is', null)
        .where('confirmed_at', '>=', from)
        .where('confirmed_at', '<=', until)
        .orderBy('confirmed_at')
        .execute();
      return found.map((r) => ({
        campaignId: r.campaign_id,
        supporterId: r.supporter_id,
        at: toIso(r.confirmed_at)!,
      }));
    },
    async participationSpan(campaignId) {
      const row = await trx
        .selectFrom('campaign_participations')
        .select([
          sql<Date | null>`min(confirmed_at)`.as('first'),
          sql<Date | null>`max(confirmed_at)`.as('last'),
        ])
        .where('campaign_id', '=', campaignId)
        .where('withdrawn_at', 'is', null)
        .executeTakeFirst();
      return row?.first && row.last ? { first: row.first, last: row.last } : null;
    },
    async participationSteps(campaignId, bounds) {
      const steps = Array.from({ length: Math.max(0, bounds.length - 1) }, () => 0);
      if (!steps.length) return steps;
      const found = await trx
        .selectFrom('campaign_participations')
        .select([stepIn('confirmed_at', bounds).as('step'), sql<number>`count(*)::int`.as('n')])
        .where('campaign_id', '=', campaignId)
        .where('withdrawn_at', 'is', null)
        .where('confirmed_at', '>=', bounds[0]!)
        .where('confirmed_at', '<', bounds.at(-1)!)
        .groupBy(sql`1`)
        .execute();
      for (const row of found) steps[row.step] = row.n;
      return steps;
    },
    async recentParticipations(campaignId, from, limit) {
      const found = await trx
        .selectFrom('campaign_participations')
        .select('confirmed_at')
        .where('campaign_id', '=', campaignId)
        .where('withdrawn_at', 'is', null)
        .where('confirmed_at', '>=', from)
        .orderBy('confirmed_at', 'desc')
        .limit(limit)
        .execute();
      return found.map((row) => new Date(row.confirmed_at));
    },
    // The join is on the supporter's row, which RLS keeps to this tenant like the participation
    // itself; an erasure deletes the participation (erasures.ts), so no tombstone address shows.
    async participants(campaignId, { after, limit }) {
      const of = () =>
        trx
          .selectFrom('campaign_participations as p')
          .innerJoin('supporters as s', 's.id', 'p.supporter_id')
          .where('p.campaign_id', '=', campaignId);
      const counts = await of()
        .select([
          sql<number>`count(*)::int`.as('total'),
          sql<number>`(count(*) filter (where p.withdrawn_at is null))::int`.as('active'),
        ])
        .executeTakeFirstOrThrow();
      let rows = of()
        .select(['p.supporter_id', 's.email', 'p.confirmed_at', 'p.withdrawn_at'])
        .orderBy('p.confirmed_at', 'desc')
        .orderBy('p.supporter_id', 'desc')
        .limit(limit);
      if (after)
        rows = rows.where(
          sql<boolean>`(p.confirmed_at, p.supporter_id) < (${after.confirmedAt}::timestamptz, ${after.supporterId}::uuid)`
        );
      return {
        rows: (await rows.execute()).map((r) => ({
          supporterId: r.supporter_id,
          email: r.email,
          confirmedAt: toIso(r.confirmed_at)!,
          withdrawnAt: toIso(r.withdrawn_at),
        })),
        total: counts.total,
        active: counts.active,
      };
    },
  };
}
