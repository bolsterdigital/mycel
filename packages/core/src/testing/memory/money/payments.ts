// Payments and their ledger in memory (ADR 005), with the same order and filters as 0072. The
// fake provider is the other side of a payment for tests and for a trial installation: a test
// settles a payment by its reference and the next `donation.check` finds it. A paid first payment
// leaves a mandate, and a charge of it succeeds unless the test says otherwise (`chargesAs`,
// `failNext`, `loseNext` for a call that charged but never answered, or whose charge lands late,
// `refuseNext` for a charge the provider declines and makes nothing for).

import type { LedgerEntry, Payment } from '../../../money/model.js';
import type {
  ChargeRefusal,
  ChargeRequest,
  FindChargeRequest,
  FindRefundRequest,
  RefundRequest,
  ProviderRefund,
  CheckoutRequest,
  PaymentProvider,
  PaymentRepository,
  PaymentFilter,
  ProviderOutcome,
  ProviderPayment,
} from '../../../money/ports.js';
import type { TenantStore } from '../store.js';
import { spanOf, stepOf } from '../campaigns.js';
import { matchesSubscription } from './subscriptions.js';

function paymentSelection(s: TenantStore, filter: PaymentFilter) {
  return [...s.payments.values()]
    .filter((payment) => {
      const { status, supporterId, subscriptionId, from, until, givingKind, subscriptions } =
        filter;
      const sub = payment.subscriptionId ? s.subscriptions.get(payment.subscriptionId) : undefined;
      const at = Date.parse(payment.createdAt);
      const kind =
        payment.kind === 'membership'
          ? 'membership'
          : sub?.interval === 'month'
            ? 'monthly'
            : sub?.interval === 'year'
              ? 'yearly'
              : 'oneoff';
      return (
        (!status || payment.status === status) &&
        (!supporterId || payment.supporterId === supporterId) &&
        (!subscriptionId || payment.subscriptionId === subscriptionId) &&
        (!from || at >= Date.parse(from)) &&
        (!until || at < Date.parse(until)) &&
        (!givingKind || kind === givingKind) &&
        (!subscriptions || (sub && matchesSubscription(sub, subscriptions)))
      );
    })
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || b.id.localeCompare(a.id));
}

/** The statuses whose entry moves money, as `movements` in 0072's adapter. */
const MOVED = new Set(['paid', 'refunded', 'charged_back']);

export function memoryPayments(
  s: TenantStore,
  lock: (id: string) => Promise<void>
): PaymentRepository {
  const rows = s.payments;
  /** The entries that moved money on payments in `currency` naming the campaign. */
  const campaignEntries = (campaignId: string, currency: string) =>
    s.ledgerEntries.filter((e) => {
      const payment = rows.get(e.paymentId);
      return MOVED.has(e.to) && payment?.campaignId === campaignId && e.currency === currency;
    });
  return {
    async insert(payment) {
      rows.set(payment.id, structuredClone(payment));
    },
    get: async (id) => structuredClone(rows.get(id) ?? null),
    async lock(id) {
      await lock(id);
      return structuredClone(rows.get(id) ?? null);
    },
    async save(payment) {
      if (rows.has(payment.id)) rows.set(payment.id, structuredClone(payment));
    },
    list: async (filter, offset, limit) =>
      structuredClone(paymentSelection(s, filter).slice(offset, offset + limit)),
    exportRows: async (filter, limit) =>
      paymentSelection(s, filter)
        .slice(0, limit)
        .map((payment) => ({
          payment: structuredClone(payment),
          interval: payment.subscriptionId
            ? (s.subscriptions.get(payment.subscriptionId)?.interval ?? null)
            : null,
          email: payment.supporterId
            ? (s.projections.get(payment.supporterId)?.email ?? null)
            : null,
        })),
    async raised(campaignIds, currency) {
      const sums = new Map<string, { amount: number; gifts: number }>();
      for (const p of rows.values()) {
        if (p.status !== 'paid' || p.currency !== currency || !p.campaignId) continue;
        if (!campaignIds.includes(p.campaignId)) continue;
        const sum = sums.get(p.campaignId) ?? { amount: 0, gifts: 0 };
        sums.set(p.campaignId, { amount: sum.amount + p.amount, gifts: sum.gifts + 1 });
      }
      return sums;
    },
    recentlyRaised: async (campaignId, currency, from, limit) =>
      [...rows.values()]
        .filter(
          (p) =>
            p.status === 'paid' &&
            p.sequence !== 'recurring' &&
            p.currency === currency &&
            p.campaignId === campaignId
        )
        .flatMap((p) => (p.paidAt ? { at: new Date(p.paidAt), amount: p.amount } : []))
        .filter(({ at }) => at >= from)
        .sort((a, b) => b.at.getTime() - a.at.getTime())
        .slice(0, limit),
    due: async (before, limit) =>
      structuredClone(
        [...rows.values()]
          .filter((p) => (p.status === 'created' || p.status === 'open') && p.updatedAt < before)
          .sort((a, b) => a.updatedAt.localeCompare(b.updatedAt) || a.id.localeCompare(b.id))
          .slice(0, limit)
      ),
    async appendLedger(entry) {
      s.ledgerEntries.push(structuredClone(entry));
    },
    // The order of appending, as `seq` in 0072: not `at` or the id, which tie within one walk.
    ledger: async (paymentId) =>
      structuredClone(s.ledgerEntries.filter((e: LedgerEntry) => e.paymentId === paymentId)),
    movements: async (from, until) =>
      s.ledgerEntries
        .filter((e) => {
          const at = Date.parse(e.at);
          return MOVED.has(e.to) && at >= from.getTime() && at <= until.getTime();
        })
        .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
        .map(({ to, amount, currency, at }) => ({ to, amount, currency, at })),
    campaignSpan: async (campaignId, currency) =>
      spanOf(campaignEntries(campaignId, currency).map((e) => e.at)),
    async campaignMovements(campaignId, currency, bounds) {
      const sums = new Map<
        string,
        { step: number; to: LedgerEntry['to']; amount: number; count: number }
      >();
      for (const e of campaignEntries(campaignId, currency)) {
        const step = stepOf(e.at, bounds);
        if (step < 0) continue;
        const sum = sums.get(`${step} ${e.to}`) ?? { step, to: e.to, amount: 0, count: 0 };
        sum.amount += e.amount;
        sum.count += 1;
        sums.set(`${step} ${e.to}`, sum);
      }
      return [...sums.values()];
    },
  };
}

/**
 * A payment provider that settles nothing by itself: `settle` plays the donor (or the bank) and
 * `failNext` an outage. One checkout per key, as a real provider keeps its idempotency key.
 */
export class FakePaymentProvider implements PaymentProvider {
  readonly id = 'fake';
  readonly requests: CheckoutRequest[] = [];
  readonly charges: ChargeRequest[] = [];
  readonly refunds: RefundRequest[] = [];
  readonly #refunds = new Map<string, RefundRequest>();
  readonly #payments = new Map<string, ProviderPayment>();
  /** Charges by their key, as a provider keeps its idempotency key. */
  readonly #charges = new Map<string, string>();
  /** First payments, whose `paid` leaves a mandate. */
  readonly #firsts = new Set<string>();
  #failing = false;
  #losing: false | 'answer' | 'late' = false;
  #refusing = false;
  /** A charge sent but not yet arrived at the provider (`loseNext(true)`), until `land`. */
  #landing: ChargeRequest | null = null;
  /** What a new checkout starts as; `paid` plays a provider that settles at once. */
  opensAs: ProviderOutcome = 'open';
  /** What a new charge starts as: settled at once, or `open` until `settle`. */
  chargesAs: ProviderOutcome = 'paid';

  async createCheckout(request: CheckoutRequest): Promise<ProviderPayment> {
    if (this.#failing) {
      this.#failing = false;
      throw new Error(`fake provider outage for ${request.returnUrl}`);
    }
    const ref = `fake_${request.key}`;
    const known = this.#payments.get(ref);
    if (known) return { ...known };
    this.requests.push(request);
    const payment: ProviderPayment = {
      ref,
      outcome: this.opensAs,
      raw: this.opensAs,
      checkoutUrl: this.opensAs === 'open' ? `https://pay.example/checkout/${ref}` : null,
    };
    this.#payments.set(ref, payment);
    if (request.sequence === 'first') this.#firsts.add(ref);
    return this.#answer(ref);
  }

  async fetchPayment(ref: string): Promise<ProviderPayment | null> {
    if (this.#failing) {
      this.#failing = false;
      throw new Error('fake provider outage');
    }
    return this.#payments.has(ref) ? this.#answer(ref) : null;
  }

  async chargeMandate(request: ChargeRequest): Promise<ProviderPayment | ChargeRefusal> {
    if (this.#failing) {
      this.#failing = false;
      throw new Error('fake provider outage');
    }
    const known = this.#charges.get(request.key);
    if (known) return this.#answer(known);
    if (this.#refusing) {
      this.#refusing = false;
      this.charges.push(request);
      return { refused: true, raw: 'no_mandate' };
    }
    if (this.#losing === 'late') {
      this.#losing = false;
      this.#landing = request;
      throw new Error('fake provider timeout before the charge arrived');
    }
    this.#record(request);
    if (this.#losing) {
      this.#losing = false;
      throw new Error('fake provider timeout after charging');
    }
    return this.#answer(this.#charges.get(request.key)!);
  }

  #record(request: ChargeRequest): void {
    this.charges.push(request);
    const ref = `fake_${request.paymentId}`;
    this.#payments.set(ref, {
      ref,
      outcome: this.chargesAs,
      raw: this.chargesAs,
      checkoutUrl: null,
    });
    this.#charges.set(request.key, ref);
  }

  async refund(request: RefundRequest): Promise<ProviderRefund> {
    this.refunds.push(request);
    const previous = await this.findRefund(request);
    if (previous) return previous;
    const payment = this.#payments.get(request.paymentRef);
    if (payment?.outcome !== 'paid') return { status: 'refused', reason: 'payment-ineligible' };
    this.#refunds.set(request.key, request);
    this.settle(request.paymentRef, 'refunded');
    return { status: 'refunded', amount: request.amount, currency: request.currency };
  }

  async findRefund({ key, paymentRef }: FindRefundRequest): Promise<ProviderRefund | null> {
    const refund = this.#refunds.get(key);
    return refund?.paymentRef === paymentRef
      ? { status: 'refunded', amount: refund.amount, currency: refund.currency }
      : null;
  }

  async findCharge({ key }: FindChargeRequest): Promise<ProviderPayment | null> {
    if (this.#failing) {
      this.#failing = false;
      throw new Error('fake provider outage');
    }
    const ref = this.#charges.get(key);
    return ref ? this.#answer(ref) : null;
  }

  /** The payment, with the mandate a paid first payment leaves. */
  #answer(ref: string): ProviderPayment {
    const payment = { ...this.#payments.get(ref)! };
    if (this.#firsts.has(ref) && payment.outcome === 'paid')
      payment.mandate = {
        customerRef: `cst_${ref}`,
        mandateRef: `mdt_${ref}`,
        method: 'directdebit',
        valid: true,
      };
    return payment;
  }

  /** The provider's side moves; `raw` is its own word when that differs from ours. */
  settle(ref: string, outcome: ProviderOutcome, raw: string = outcome): void {
    const payment = this.#payments.get(ref);
    if (!payment) throw new Error(`fake provider has no payment ${ref}`);
    this.#payments.set(ref, {
      ...payment,
      outcome,
      raw,
      checkoutUrl: outcome === 'open' ? payment.checkoutUrl : null,
    });
  }

  /** The provider forgets a payment, as after its own retention. */
  forget(ref: string): void {
    this.#payments.delete(ref);
  }

  failNext(): void {
    this.#failing = true;
  }

  /** The next new charge is declined with certainty; nothing is made. */
  refuseNext(): void {
    this.#refusing = true;
  }

  /**
   * The next charge goes through at the provider, but its answer never arrives. `late`: the
   * request itself is still on its way, so the provider knows nothing of it until `land`.
   */
  loseNext(late = false): void {
    this.#losing = late ? 'late' : 'answer';
  }

  /** The charge `loseNext(true)` held back reaches the provider and is made. */
  land(): void {
    const request = this.#landing;
    this.#landing = null;
    if (request && !this.#charges.has(request.key)) this.#record(request);
  }
}
