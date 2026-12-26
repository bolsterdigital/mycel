// `ctx.arrivals` over a TenantStore: what packages/db/src/supporters/arrivals.ts does in the
// `arrival` columns of 0109. Here each kind of row has a map from its key to its arrival, so the
// rows themselves carry none, as the types say. A row that is gone has no arrival to give.

import type { Arrival, ArrivalClass } from '../../../analytics/arrival.js';
import type { ArrivalRepository } from '../../../analytics/ports.js';
import type { TenantStore } from '../store.js';

const participationKey = (campaignId: string, supporterId: string) =>
  `${campaignId} ${supporterId}`;

const countsOf = (arrivals: readonly (Arrival | undefined)[]) => {
  const counts = new Map<ArrivalClass, number>();
  for (const a of arrivals) if (a) counts.set(a.class, (counts.get(a.class) ?? 0) + 1);
  return counts;
};

export function memoryArrivals(s: TenantStore): ArrivalRepository {
  const kept = s.arrivals;
  const rows = { submission: s.submissions, payment: s.payments, subscription: s.subscriptions };
  return {
    async record(submissionId, arrival) {
      if (s.submissions.has(submissionId)) kept.submission.set(submissionId, { ...arrival });
      for (const p of s.payments.values()) {
        if (p.submissionId !== submissionId) continue;
        kept.payment.set(p.id, { ...arrival });
        if (p.subscriptionId) kept.subscription.set(p.subscriptionId, { ...arrival });
      }
    },
    async of(kind, ids) {
      const found = new Map<string, Arrival>();
      for (const id of ids) {
        const arrival = rows[kind].has(id) && kept[kind].get(id);
        if (arrival) found.set(id, { ...arrival });
      }
      return found;
    },
    async ofParticipations(supporterId) {
      const found = new Map<string, Arrival>();
      for (const [key, p] of s.participations) {
        const arrival = kept.participation.get(key);
        if (p.supporterId === supporterId && arrival) found.set(p.campaignId, { ...arrival });
      }
      return found;
    },
    async setParticipation(campaignId, supporterId, arrival) {
      const key = participationKey(campaignId, supporterId);
      if (arrival && s.participations.has(key)) kept.participation.set(key, { ...arrival });
      else kept.participation.delete(key);
    },
    participationCounts: async (campaignId) =>
      countsOf(
        [...s.participations]
          .filter(([, p]) => p.campaignId === campaignId && !p.withdrawnAt)
          .map(([key]) => kept.participation.get(key))
      ),
    giftCounts: async (campaignId, currency) =>
      countsOf(
        [...s.payments.values()]
          .filter(
            (p) => p.campaignId === campaignId && p.status === 'paid' && p.currency === currency
          )
          .map((p) => kept.payment.get(p.id))
      ),
  };
}
