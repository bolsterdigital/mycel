// Administration of one recurring gift. The registry owns the permissions, state transitions
// and notifications, so the browser and the API apply the same rules.
import { can, hasChargeRetry, isUuid, useCases } from '@mycel/core';
import { centsOf } from '#lib/money.js';
import { actorNames } from '#lib/server/admin/admin.js';
import { actorLabel } from '#lib/server/content/content-admin.js';
import { act, loaded, text } from '#lib/server/admin/admin-actions.js';
import { refuse } from '#lib/server/http/refuse.js';
import { runtime } from '#lib/server/runtime.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ parent, locals, params }) => {
  await parent();
  const principal = locals.principal!;
  if (!can(principal, 'donations:read')) refuse(403);
  if (!isUuid(params.id)) refuse(404);
  const { subscription, ledger, payments, supporter } = await loaded(
    runtime().invoker.run(useCases.getSubscription, principal, { subscriptionId: params.id })
  );
  const live = ['pending', 'active', 'paused'].includes(subscription.status);
  const managing = can(principal, 'donations:write') && !subscription.cancelAtPeriodEnd;
  const running = subscription.status === 'active' || subscription.status === 'paused';
  const names =
    ledger.some((entry) => entry.cause === 'operator') && can(principal, 'content:read')
      ? await actorNames(principal, locals)
      : null;
  return {
    subscription,
    ledger: ledger.toReversed().map(({ actor, ...entry }) => ({
      ...entry,
      who: entry.cause === 'operator' && names ? actorLabel(actor, names) : null,
    })),
    payments,
    supporter,
    canStop: live && managing,
    canChange: running && managing && subscription.kind === 'donation',
    canSendLink: running && managing && Boolean(subscription.supporterId),
    canRetry:
      managing &&
      subscription.kind === 'donation' &&
      hasChargeRetry(subscription, runtime().clock.now().toISOString()),
  };
};

const change =
  (action: 'pause' | 'resume' | 'amount' | 'retry'): Actions[string] =>
  (event) =>
    act(
      event,
      action,
      {
        conflict: 'admin.giving.change.failed',
        notFound: 'admin.giving.gone',
        invalid: 'admin.giving.amount.invalid',
      },
      async (principal, form) => {
        const { changed } = await runtime().invoker.run(useCases.updateSubscription, principal, {
          subscriptionId: event.params.id,
          action,
          ...(action === 'amount' ? { amount: centsOf(text(form, 'amount')) ?? 0 } : {}),
        });
        return {
          done: changed
            ? (`admin.giving.${action}.done` as const)
            : ('admin.giving.change.same' as const),
        };
      }
    );

export const actions: Actions = {
  pause: change('pause'),
  resume: change('resume'),
  amount: change('amount'),
  retry: change('retry'),
  link: (event) =>
    act(
      event,
      'link',
      { conflict: 'admin.giving.change.failed', notFound: 'admin.giving.gone' },
      async (principal) => {
        const { queued } = await runtime().invoker.run(
          useCases.requestSubscriptionLink,
          principal,
          {
            subscriptionId: event.params.id,
          }
        );
        return {
          done: queued
            ? ('admin.giving.link.done' as const)
            : ('admin.giving.link.skipped' as const),
        };
      }
    ),
  stop: (event) =>
    act(
      event,
      'stop',
      { conflict: 'admin.giving.stop.failed', notFound: 'admin.giving.gone' },
      async (principal) => {
        const { subscription } = await runtime().invoker.run(
          useCases.cancelSubscription,
          principal,
          {
            subscriptionId: event.params.id,
          }
        );
        return {
          done: subscription.cancelAtPeriodEnd
            ? ('admin.giving.stop.memberDone' as const)
            : ('admin.giving.stop.done' as const),
        };
      }
    ),
};
