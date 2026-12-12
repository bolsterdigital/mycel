// Refunds (ADR 005): the command commits an attributed intent and its dispatch job together.
// Claim before calling the provider, so a crash or a lost response leaves a lookup, never a
// second POST. Only reconciliation may record money moving. Rejected: invoking the PSP inside
// the command transaction, which could roll back the only evidence of a request already sent.
import { z } from 'zod';
import { requireEntitled } from '../entitlements/guards.js';
import { notFound, UseCaseError } from '../errors.js';
import { jobKey } from '../jobs/types.js';
import '../jobs/ports.js';
import type { Principal } from '../principal.js';
import { storedActor } from '../principal.js';
import type { TransactionContext, UnitOfWork } from '../ports.js';
import { defineUseCase } from '../registry.js';
import { exampleId } from '../util/ids.js';
import type { Payment } from './model.js';
import type { PaymentProvider, ProviderRefund } from './ports.js';
import { RefundAttempt, refundIsOpen } from './refund-model.js';

export const requestRefund = defineUseCase({
  name: 'donation.refund',
  kind: 'command',
  description:
    'Request a full refund of a paid donation. The request is audited and sent once; the payment status changes when the provider confirms the refund. Membership payments cannot be refunded here.',
  requires: 'money:refund',
  alsoRequires: ['connections:configure'],
  effect: 'refund',
  input: z.object({ paymentId: z.string().guid() }).strict(),
  output: z.object({ paymentId: z.string().guid(), refund: RefundAttempt }),
  examples: [{ input: { paymentId: exampleId(0x1) } }],
  async handler(ctx, { paymentId }) {
    requireEntitled(ctx.principal, 'donations.enabled');
    const payment = await ctx.payments.lock(paymentId);
    if (!payment) throw notFound('donation');
    const previous = await ctx.refunds.latest(paymentId);
    if (!canRequestRefund(payment, ctx.paymentProvider) || refundIsOpen(previous))
      throw new UseCaseError('conflict', 'this payment cannot be refunded now');

    const at = ctx.clock.now();
    // UUIDv7 does not order two requests made in the same millisecond.
    const createdAt =
      previous && previous.createdAt >= at.toISOString()
        ? new Date(Date.parse(previous.createdAt) + 1).toISOString()
        : at.toISOString();
    const refund = RefundAttempt.parse({
      key: ctx.ids.next(),
      paymentId,
      status: 'pending',
      reason: null,
      actor: storedActor(ctx.principal.actor),
      createdAt,
      updatedAt: createdAt,
    });
    await ctx.refunds.insert(refund);
    await ctx.jobs.enqueue({
      type: 'donations.refund',
      key: jobKey('donations.refund', refund.key),
      runAt: at,
      payload: { paymentId, key: refund.key },
    });
    return { paymentId, refund };
  },
});

export function canRequestRefund(payment: Payment, provider: PaymentProvider | null): boolean {
  return (
    payment.status === 'paid' &&
    payment.kind === 'donation' &&
    provider?.id === payment.provider &&
    Boolean(provider.refund && provider.findRefund)
  );
}

async function save(
  ctx: TransactionContext,
  attempt: RefundAttempt,
  status: RefundAttempt['status'],
  reason: RefundAttempt['reason'] = null
): Promise<RefundAttempt> {
  const now = ctx.clock.now().toISOString();
  const change = {
    ...attempt,
    status,
    reason,
    updatedAt: now > attempt.updatedAt ? now : attempt.updatedAt,
  };
  await ctx.refunds.save(change);
  return change;
}

/** A job may repeat but only the owner of the durable pending → unknown claim may POST. */
export async function dispatchRefund(
  uow: UnitOfWork,
  principal: Principal,
  { paymentId, key }: { paymentId: string; key: string }
): Promise<void> {
  const claimed = await uow.run(principal, async (ctx) => {
    const payment = await ctx.payments.lock(paymentId);
    const attempt = payment && (await ctx.refunds.latest(paymentId));
    if (!payment || attempt?.key !== key || attempt.status !== 'pending') return false;
    if (await refuseDispatch(ctx, payment, attempt)) return false;
    const provider = ctx.paymentProvider;
    if (!provider?.findRefund || provider.id !== payment.provider)
      throw new Error('the payment provider is unavailable for refund dispatch');
    // A restored queue can still hold a pending job for a request this key already made.
    // A failure to look up this key can safely retry the job while the attempt is still pending.
    const previous = await provider.findRefund({ key, paymentRef: payment.providerRef });
    if (previous) {
      await saveReceipt(ctx, attempt, previous);
      return false;
    }
    await save(ctx, attempt, 'unknown');
    return true;
  });
  if (!claimed) return;

  await uow.run(principal, async (ctx) => {
    const payment = await ctx.payments.lock(paymentId);
    const attempt = payment && (await ctx.refunds.latest(paymentId));
    if (!payment || attempt?.key !== key || attempt.status !== 'unknown') return;
    if (await refuseDispatch(ctx, payment, attempt)) return;
    const provider = ctx.paymentProvider;
    if (!provider?.refund || provider.id !== payment.provider) return;
    let reply: ProviderRefund;
    try {
      reply = await provider.refund({
        key,
        paymentRef: payment.providerRef,
        amount: payment.amount,
        currency: payment.currency,
      });
    } catch {
      ctx.log.warn('donation.refund.outcome-unknown', { paymentId, provider: provider.id });
      return;
    }
    await saveReceipt(ctx, attempt, reply);
  });
}

async function refuseDispatch(
  ctx: TransactionContext,
  payment: Payment,
  attempt: RefundAttempt
): Promise<boolean> {
  const reason =
    ctx.principal.tenantStatus === 'suspended'
      ? 'site-inactive'
      : payment.status !== 'paid' || payment.kind !== 'donation'
        ? 'payment-ineligible'
        : null;
  if (!reason) return false;
  await save(ctx, attempt, 'refused', reason);
  return true;
}

async function saveReceipt(ctx: TransactionContext, attempt: RefundAttempt, reply: ProviderRefund) {
  if (reply.status === 'refused') await save(ctx, attempt, 'refused', reply.reason);
  else await save(ctx, attempt, 'sent');
}

/** Read the provider fact under the payment lock before looking at aggregate payment status. */
export async function readRefundFact(
  ctx: TransactionContext,
  payment: Payment,
  provider: PaymentProvider
): Promise<RefundAttempt | null> {
  const attempt = await ctx.refunds.latest(payment.id);
  if (!attempt || !refundIsOpen(attempt) || !provider.findRefund) return null;
  const fact = await provider.findRefund({ key: attempt.key, paymentRef: payment.providerRef });
  if (!fact) {
    await save(ctx, attempt, attempt.status);
    return null;
  }
  if (fact.status === 'refused') {
    await save(ctx, attempt, 'refused', fact.reason);
    return null;
  }
  if (fact.amount !== payment.amount || fact.currency !== payment.currency)
    throw new Error('the provider refund does not match the recorded payment');
  if (fact.status === 'refunded') return save(ctx, attempt, 'done');
  await save(ctx, attempt, 'sent');
  return null;
}
