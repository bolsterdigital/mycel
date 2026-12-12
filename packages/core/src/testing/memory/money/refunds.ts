// The same open-intent rule and due order as the Postgres refund repository. Tests can observe
// the attempt without simulating a provider call inside the command's transaction.
import type { RefundRepository } from '../../../money/ports.js';
import { refundIsOpen } from '../../../money/refund-model.js';
import type { TenantStore } from '../store.js';

export function memoryRefunds(store: TenantStore): RefundRepository {
  const rows = store.refundAttempts;
  return {
    async insert(attempt) {
      if (
        [...rows.values()].some((row) => row.paymentId === attempt.paymentId && refundIsOpen(row))
      )
        throw new Error('a refund is already open for this payment');
      rows.set(attempt.key, structuredClone(attempt));
    },
    async latest(paymentId) {
      const [row] = [...rows.values()]
        .filter((row) => row.paymentId === paymentId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.key.localeCompare(a.key));
      return structuredClone(row ?? null);
    },
    async save(attempt) {
      if (rows.has(attempt.key)) rows.set(attempt.key, structuredClone(attempt));
    },
    async due(before, limit) {
      return [...rows.values()]
        .filter((row) => refundIsOpen(row) && row.updatedAt < before)
        .sort((a, b) => a.updatedAt.localeCompare(b.updatedAt) || a.key.localeCompare(b.key))
        .slice(0, limit)
        .map((row) => row.paymentId);
    },
  };
}
