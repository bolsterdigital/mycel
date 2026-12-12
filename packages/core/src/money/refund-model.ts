// Refund attempts hold the operator's intent and provider receipt separately from the payment
// ledger. A successful POST acknowledges a request; only a later provider fact moves money.
import { z } from 'zod';
import { Actor } from '../principal.js';

export const RefundRefusal = z.enum([
  'already-refunded',
  'too-old',
  'insufficient-balance',
  'provider-refused',
  'provider-failed',
  'provider-canceled',
  'payment-ineligible',
  'site-inactive',
]);
export type RefundRefusal = z.infer<typeof RefundRefusal>;

export const RefundAttempt = z.object({
  key: z.string().guid(),
  paymentId: z.string().guid(),
  status: z.enum(['pending', 'sent', 'unknown', 'done', 'refused']),
  reason: RefundRefusal.nullable(),
  actor: Actor,
  createdAt: z.string().datetime({ offset: true }),
  updatedAt: z.string().datetime({ offset: true }),
});
export type RefundAttempt = z.infer<typeof RefundAttempt>;

export const OPEN_REFUND_STATUSES = ['pending', 'sent', 'unknown'] as const;

export const refundIsOpen = (attempt: RefundAttempt | null): boolean =>
  attempt !== null && attempt.status !== 'done' && attempt.status !== 'refused';
