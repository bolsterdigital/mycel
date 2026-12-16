// Refund intentions are mutable only in status, reason and time. The payment's lock serialises
// dispatch, reconciliation and new requests, while the partial unique index guards open intents.
import type { Kysely } from 'kysely';
import {
  OPEN_REFUND_STATUSES,
  RefundAttempt,
  storedActor,
  type RefundRepository,
} from '@mycel/core';
import type { Database } from '../infra/schema.js';
import { toIso } from '../infra/dates.js';

export function refundRepository(trx: Kysely<Database>, tenantId: string): RefundRepository {
  return {
    async insert(attempt) {
      await trx
        .insertInto('refund_attempts')
        .values({
          tenant_id: tenantId,
          key: attempt.key,
          payment_id: attempt.paymentId,
          status: attempt.status,
          reason: attempt.reason,
          actor: JSON.stringify(storedActor(attempt.actor)),
          created_at: attempt.createdAt,
          updated_at: attempt.updatedAt,
        })
        .execute();
    },
    async latest(paymentId) {
      const row = await trx
        .selectFrom('refund_attempts')
        .selectAll()
        .where('payment_id', '=', paymentId)
        .orderBy('created_at', 'desc')
        .orderBy('key', 'desc')
        .executeTakeFirst();
      return row
        ? RefundAttempt.parse({
            key: row.key,
            paymentId: row.payment_id,
            status: row.status,
            reason: row.reason,
            actor: row.actor,
            createdAt: toIso(row.created_at),
            updatedAt: toIso(row.updated_at),
          })
        : null;
    },
    async save(attempt) {
      await trx
        .updateTable('refund_attempts')
        .set({ status: attempt.status, reason: attempt.reason, updated_at: attempt.updatedAt })
        .where('key', '=', attempt.key)
        .execute();
    },
    async due(before, limit) {
      const rows = await trx
        .selectFrom('refund_attempts')
        .select('payment_id')
        .where('status', 'in', OPEN_REFUND_STATUSES)
        .where('updated_at', '<', new Date(before))
        .orderBy('updated_at')
        .orderBy('key')
        .limit(limit)
        .execute();
      return rows.map((row) => row.payment_id);
    },
  };
}
