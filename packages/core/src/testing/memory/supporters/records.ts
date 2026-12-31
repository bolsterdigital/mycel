// `ctx.supporterRecords` over a TenantStore: the rows packages/db/src/supporters/records.ts finds
// over Postgres. Whose a submission is, and what of a row reaches the file, is core's.

import type { SupporterRecordReader } from '../../../supporters/record/ports.js';
import { erasedAddressMatcher } from '../../../supporters/erasure.js';
import { EDITION_SUBSCRIBER } from '../../../mailing/edition-delivery.js';
import type { TenantStore } from '../store.js';

/** Oldest first, and by id within one moment, as the adapter orders its rows. */
const oldest = <T, A extends keyof T, I extends keyof T>(rows: Iterable<T>, at: A, id: I): T[] =>
  [...rows].sort(
    (a, b) =>
      new Date(a[at] as Date | string).getTime() - new Date(b[at] as Date | string).getTime() ||
      (a[id] < b[id] ? -1 : 1)
  );

export function memorySupporterRecords(s: TenantStore): SupporterRecordReader {
  /** The supporters whose records refer to a submission. */
  const referring = (submissionId: string) => {
    const ref = `submission:${submissionId}`;
    const rows = [...s.participations.values(), ...s.payments.values()];
    return new Set(
      [
        ...[...s.events.values()].filter((e) => e.source_ref === ref).map((e) => e.supporter_id),
        ...rows.filter((r) => r.submissionId === submissionId).map((r) => r.supporterId),
      ].filter(Boolean)
    );
  };
  return {
    readmittedAt: async (supporterId) => s.supporterLifecycles.get(supporterId)?.startedAt ?? null,
    async submissions(supporterId, addresses) {
      const carries = erasedAddressMatcher(new Set(addresses));
      return structuredClone(
        oldest(s.submissions.values(), 'createdAt', 'id')
          .map((submission) => {
            const who = referring(submission.id);
            const linked = who.has(supporterId);
            return { submission, linked, claimed: who.size > (linked ? 1 : 0) };
          })
          .filter((f) => f.linked || carries(f.submission.values))
      );
    },
    async rows(supporterId, submissionIds) {
      const own = new Set(submissionIds);
      const mine = (r: { supporterId: string | null }) => r.supporterId === supporterId;
      const payments = oldest(s.payments.values(), 'createdAt', 'id').filter(
        (p) => mine(p) || (!p.supporterId && own.has(p.submissionId ?? ''))
      );
      const paidFor = new Set(payments.map((p) => p.subscriptionId));
      return structuredClone({
        participations: oldest(s.participations.values(), 'confirmedAt', 'campaignId').filter(mine),
        payments: payments.map((payment) => ({
          payment,
          ledger: s.ledgerEntries.filter((e) => e.paymentId === payment.id),
        })),
        subscriptions: oldest(s.subscriptions.values(), 'createdAt', 'id')
          .filter((x) => mine(x) || (!x.supporterId && paidFor.has(x.id)))
          .map((subscription) => ({
            subscription,
            ledger: s.subscriptionLedger.filter((e) => e.subscriptionId === subscription.id),
          })),
        mandates: oldest(s.mandates.values(), 'createdAt', 'id').filter(mine),
        editionSends: [...s.mailSends.values()]
          .filter((m) => m.key.startsWith(`${EDITION_SUBSCRIBER}:${supporterId}:`))
          .sort((a, b) => (a.key < b.key ? -1 : 1)),
        automationRuns: oldest(s.mailAutomationRuns.values(), 'startedAt', 'automationId').filter(
          mine
        ),
        transfers: oldest(s.connectionIntents.values(), 'createdAt', 'id')
          .filter(mine)
          .map((intent) => ({
            intent,
            provider: s.connections.get(intent.connectionId)?.provider ?? null,
            receipt: s.mailchimpReceipts.get(intent.id) ?? null,
          })),
        sessions: oldest(s.readerSessions.values(), 'createdAt', 'id').filter(mine),
        podcastFeeds: oldest(s.personalFeeds.values(), 'createdAt', 'id').filter(mine),
      });
    },
  };
}
