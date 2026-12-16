// Refund safety over the registry, payment webhook and the same worker entry point as production.
import { describe, expect, it, vi } from 'vitest';
import { Invoker } from '../invoke.js';
import { systemPrincipal } from '../principal.js';
import {
  FakeClock,
  FakePaymentProvider,
  MemoryUnitOfWork,
  TENANT,
  principal,
} from '../testing/index.js';
import { buildRegistry, useCases } from '../use-cases.js';
import { exampleId } from '../util/ids.js';
import { dispatchRefund } from './refunds.js';
import { dueDonations } from './service.js';
import { paymentWebhookToken, receivePaymentWebhook } from './webhook.js';

function setup() {
  const clock = new FakeClock();
  const provider = new FakePaymentProvider();
  provider.opensAs = 'paid';
  const uow = new MemoryUnitOfWork({ clock, paymentProvider: provider });
  const invoker = new Invoker(buildRegistry(), uow);
  const admin = principal({ capabilities: ['tenant:admin'] });
  const worker = systemPrincipal(TENANT, 'jobs:donations.refund');
  const give = () =>
    invoker.run(useCases.createDonation, admin, useCases.createDonation.examples[0].input);
  const request = (paymentId: string, who = admin) =>
    invoker.run(useCases.requestRefund, who, { paymentId });
  const get = (paymentId: string) => invoker.run(useCases.getDonation, admin, { paymentId });
  const run = (paymentId: string, key: string) => dispatchRefund(uow, worker, { paymentId, key });
  const hook = async (paymentId: string) =>
    receivePaymentWebhook(
      { uow, signer: uow.signer },
      await paymentWebhookToken(uow.signer, TENANT, paymentId),
      `fake_${paymentId}`
    );
  return { admin, clock, provider, uow, invoker, give, request, get, run, hook };
}

describe('refund requests', () => {
  it('refuses another tenant, missing permission, an unpaid gift and membership payments', async () => {
    const { admin, provider, uow, give, request } = setup();
    const { paymentId } = await give();
    await expect(
      request(paymentId, principal({ tenantId: exampleId(0x12) }))
    ).rejects.toMatchObject({ code: 'not_found' });
    for (const capabilities of [
      ['donations:write', 'connections:configure'],
      ['money:refund'],
    ] as const)
      await expect(
        request(paymentId, principal({ capabilities: [...capabilities] }))
      ).rejects.toMatchObject({ code: 'forbidden' });
    await uow.run(admin, (ctx) => ctx.payments.insert({ ...membershipPayment, id: exampleId(5) }));
    await expect(request(exampleId(5))).rejects.toMatchObject({ code: 'conflict' });
    provider.opensAs = 'open';
    await expect(request((await give()).paymentId)).rejects.toMatchObject({ code: 'conflict' });
    expect(provider.refunds).toHaveLength(0);
  });

  it('sends one refund and only changes the ledger, supporter log and totals on the webhook fact', async () => {
    const { admin, invoker, clock, uow, request, get, run, hook, provider } = setup();
    const form = await invoker.run(useCases.createForm, admin, { kind: 'donation' });
    const output = await invoker.run(useCases.submitForm, admin, {
      formId: form.id,
      values: { email: 'refund@example.org', amount: '25' },
      locale: 'nl',
      returnUrl: useCases.createDonation.examples[0].input.returnUrl,
    });
    const {
      donations: [payment],
    } = await invoker.run(useCases.listDonations, admin, {});
    expect(output.status).toBe('accepted');
    const paymentId = payment!.id;
    const supporter = await invoker.run(useCases.getSupporter, admin, {
      email: 'refund@example.org',
    });
    const summary = async () =>
      (await invoker.run(useCases.getDonationSummary, admin, {})).currencies.find(
        (row) => row.currency === 'EUR'
      )!.month;
    expect(await summary()).toMatchObject({ net: 2500 });
    const ordered = await Promise.allSettled([request(paymentId), request(paymentId)]);
    const [accepted] = ordered.filter((result) => result.status === 'fulfilled');
    const [refused] = ordered.filter((result) => result.status === 'rejected');
    expect(refused?.reason).toMatchObject({ code: 'conflict' });
    const { refund } = accepted!.value;
    expect(refund).toMatchObject({ status: 'pending', actor: admin.actor });
    expect(provider.refunds).toHaveLength(0);
    await Promise.all([run(paymentId, refund.key), run(paymentId, refund.key)]);
    expect(provider.refunds).toEqual([
      { key: refund.key, paymentRef: payment!.providerRef, currency: 'EUR', amount: 2500 },
    ]);
    expect(await get(paymentId)).toMatchObject({
      donation: { status: 'paid' },
      refund: { status: 'sent' },
    });
    clock.advance(1000);
    expect(await hook(paymentId)).toBe('checked');
    expect(await hook(paymentId)).toBe('checked');
    const detail = await get(paymentId);
    expect(detail.refund?.status).toBe('done');
    expect(detail.donation.status).toBe('refunded');
    expect(detail.ledger.filter((row) => row.to === 'refunded')).toMatchObject([
      { cause: 'webhook', from: 'paid', actor: admin.actor },
    ]);
    expect(await summary()).toMatchObject({ net: 0 });
    const events = await uow.run(admin, (ctx) => ctx.supporters.eventsFor(supporter.id));
    expect(events.filter((row) => row.type === 'donation.payment.refunded')).toHaveLength(1);
  });

  it('leaves a lost response unknown, then finds it by key without another POST', async () => {
    const { admin, clock, uow, provider, give, request, get, run, hook } = setup();
    const { paymentId } = await give();
    const { refund } = await request(paymentId);
    const actualRefund = provider.refund.bind(provider);
    const send = vi.spyOn(provider, 'refund').mockRejectedValueOnce(new Error('timeout'));
    const lookup = vi.spyOn(provider, 'findRefund');
    await run(paymentId, refund.key);
    await run(paymentId, refund.key);
    expect(send).toHaveBeenCalledTimes(1);
    expect((await get(paymentId)).refund?.status).toBe('unknown');
    clock.advance(16 * 60 * 1000);
    expect(await uow.run(admin, (ctx) => dueDonations(ctx))).toEqual([paymentId]);
    expect(await hook(paymentId)).toBe('checked');
    expect((await get(paymentId)).refund?.status).toBe('unknown');
    expect(lookup).toHaveBeenCalledWith({ key: refund.key, paymentRef: `fake_${paymentId}` });
    await expect(request(paymentId)).rejects.toMatchObject({ code: 'conflict' });
    // The provider finally applies the original POST.
    await actualRefund(send.mock.calls[0]![0]);
    expect(await hook(paymentId)).toBe('checked');
    expect((await get(paymentId)).refund?.status).toBe('done');
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('ends a refused attempt and ignores a replay of its old job', async () => {
    const { provider, give, request, get, run } = setup();
    const { paymentId } = await give();
    const { refund } = await request(paymentId);
    vi.spyOn(provider, 'refund').mockResolvedValueOnce({ status: 'refused', reason: 'too-old' });
    await run(paymentId, refund.key);
    expect(await get(paymentId)).toMatchObject({
      donation: { status: 'paid' },
      refund: { status: 'refused', reason: 'too-old' },
    });
    const next = await request(paymentId);
    await run(paymentId, refund.key);
    expect((await get(paymentId)).refund).toMatchObject({
      key: next.refund.key,
      status: 'pending',
    });
  });
});

const membershipPayment = {
  id: exampleId(5),
  kind: 'membership',
  amount: 1000,
  currency: 'EUR',
  description: 'Membership',
  locale: 'nl',
  provider: 'fake',
  providerRef: 'fake_membership',
  providerStatus: 'paid',
  status: 'paid',
  checkoutUrl: null,
  createdAt: '2026-10-01T10:00:00Z',
  updatedAt: '2026-10-01T10:00:00Z',
  paidAt: '2026-10-01T10:00:00Z',
  supporterId: null,
  subscriptionId: null,
  submissionId: null,
  campaignId: null,
  sequence: 'oneoff',
} as const;
