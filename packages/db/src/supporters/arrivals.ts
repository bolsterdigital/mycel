// `ctx.arrivals` over Postgres: the `arrival` columns of 0109, read and written nowhere else but by
// an erasure (`erasures.ts`) and the tenant export. A stored value core does not accept reads as
// none, which counts as unknown.

import { sql, type Kysely } from 'kysely';
import { Arrival, ArrivalClass, type ArrivalCounts, type ArrivalRepository } from '@mycel/core';
import type { Database } from '../infra/schema.js';

type Trx = Kysely<Database>;

const TABLE = {
  submission: 'form_submissions',
  payment: 'payments',
  subscription: 'subscriptions',
} as const;

function byKey(rows: readonly { key: string; arrival: unknown }[]): Map<string, Arrival> {
  const found = new Map<string, Arrival>();
  for (const row of rows) {
    const arrival = Arrival.safeParse(row.arrival);
    if (arrival.success) found.set(row.key, arrival.data);
  }
  return found;
}

function countsOf(rows: readonly { class: string | null; n: number }[]): ArrivalCounts {
  const counts = new Map<ArrivalClass, number>();
  for (const row of rows) {
    const known = ArrivalClass.safeParse(row.class);
    if (known.success) counts.set(known.data, row.n);
  }
  return counts;
}

const perClass = [
  sql<string | null>`arrival ->> 'class'`.as('class'),
  sql<number>`count(*)::int`.as('n'),
] as const;

export function arrivalRepository(trx: Trx): ArrivalRepository {
  return {
    async record(submissionId, arrival) {
      const value = JSON.stringify(arrival);
      await trx
        .updateTable('form_submissions')
        .set({ arrival: value })
        .where('id', '=', submissionId)
        .execute();
      const paid = await trx
        .updateTable('payments')
        .set({ arrival: value })
        .where('submission_id', '=', submissionId)
        .returning('subscription_id')
        .execute();
      const subscriptions = paid.flatMap((p) => p.subscription_id ?? []);
      if (subscriptions.length)
        await trx
          .updateTable('subscriptions')
          .set({ arrival: value })
          .where('id', 'in', subscriptions)
          .execute();
    },
    async of(kind, ids) {
      if (!ids.length) return new Map();
      return byKey(
        await trx
          .selectFrom(TABLE[kind])
          .select(['id as key', 'arrival'])
          .where('id', 'in', [...ids])
          .where('arrival', 'is not', null)
          .execute()
      );
    },
    ofParticipations: async (supporterId) =>
      byKey(
        await trx
          .selectFrom('campaign_participations')
          .select(['campaign_id as key', 'arrival'])
          .where('supporter_id', '=', supporterId)
          .where('arrival', 'is not', null)
          .execute()
      ),
    async setParticipation(campaignId, supporterId, arrival) {
      await trx
        .updateTable('campaign_participations')
        .set({ arrival: arrival && JSON.stringify(arrival) })
        .where('campaign_id', '=', campaignId)
        .where('supporter_id', '=', supporterId)
        .execute();
    },
    participationCounts: async (campaignId) =>
      countsOf(
        await trx
          .selectFrom('campaign_participations')
          .select(perClass)
          .where('campaign_id', '=', campaignId)
          .where('withdrawn_at', 'is', null)
          .where('arrival', 'is not', null)
          .groupBy(sql`1`)
          .execute()
      ),
    giftCounts: async (campaignId, currency) =>
      countsOf(
        await trx
          .selectFrom('payments')
          .select(perClass)
          .where('campaign_id', '=', campaignId)
          .where('status', '=', 'paid')
          .where('currency', '=', currency)
          .where('arrival', 'is not', null)
          .groupBy(sql`1`)
          .execute()
      ),
  };
}
