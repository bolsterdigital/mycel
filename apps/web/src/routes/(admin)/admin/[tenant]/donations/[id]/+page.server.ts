// The payment detail reads the same ledger as HTTP and MCP. A form post only records a refund
// request; the provider's report drives what the next page load says happened.
import { can, isUuid, useCases } from '@mycel/core';
import { actorNames } from '#lib/server/admin/admin.js';
import { act, loaded } from '#lib/server/admin/admin-actions.js';
import { actorLabel } from '#lib/server/content/content-admin.js';
import { refuse } from '#lib/server/http/refuse.js';
import { runtime } from '#lib/server/runtime.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ parent, locals, params }) => {
  await parent();
  const principal = locals.principal!;
  if (!can(principal, 'donations:read')) refuse(403);
  if (!isUuid(params.id)) refuse(404);
  const { donation, ledger, refund, refundable, supporter } = await loaded(
    runtime().invoker.run(useCases.getDonation, principal, { paymentId: params.id })
  );
  const names =
    ledger.some((entry) => entry.actor.kind === 'operator') && can(principal, 'content:read')
      ? await actorNames(principal, locals)
      : null;
  return {
    donation: {
      amount: donation.amount,
      currency: donation.currency,
      status: donation.status,
      providerRef: donation.providerRef,
      createdAt: donation.createdAt,
      supporterId: donation.supporterId,
      subscriptionId: donation.subscriptionId,
    },
    ledger: ledger.map(({ actor, ...entry }) => ({
      at: entry.at,
      id: entry.id,
      status: entry.to,
      cause: entry.cause,
      who: actor.kind === 'operator' && names ? actorLabel(actor, names) : null,
    })),
    supporter,
    refund: refund ? { status: refund.status, reason: refund.reason } : null,
    canRefund:
      refundable &&
      principal.tenantStatus !== 'suspended' &&
      runtime().invoker.registry.authorize(useCases.requestRefund, principal),
  };
};

export const actions: Actions = {
  refund: (event) =>
    act(
      event,
      'refund',
      { conflict: 'admin.donations.refund.unavailable', notFound: 'admin.donations.detail.gone' },
      async (principal) => {
        await runtime().invoker.run(useCases.requestRefund, principal, {
          paymentId: event.params.id,
        });
        return {};
      }
    ),
};
