// The site's monthly and yearly gifts (`donation.subscription.list`, MY-254 PR 2), the second list
// of Donations: who gives, how much per interval, where it stands, when the next charge is due and
// how many charges failed in a row. Newest first, narrowed by a GET form to one status and one
// kind (a gift or a membership, MY-254 PR 4), fifty at a time. Only holders of `donations:read` get here, like the payments list; who gives is a link
// to their page for a reader who may also read supporters. Rejected: one table for payments and
// subscriptions (a payment happened once, a subscription goes on; their columns differ).
import { SubscriptionKind, SubscriptionStatus, can, pickAny, useCases } from '@mycel/core';
import { tierDirectory } from '#lib/server/access/tiers.js';
import { loaded } from '#lib/server/admin/admin-actions.js';
import { refuse } from '#lib/server/http/refuse.js';
import { runtime } from '#lib/server/runtime.js';
import { filterQuery, recurringFilters } from '../filters.js';
import type { PageServerLoad } from './$types';

const PAGE_SIZE = 50;

export const load: PageServerLoad = async ({ parent, locals, url }) => {
  const { locale, timeZone, tenant } = await parent();
  const principal = locals.principal!;
  if (!can(principal, 'donations:read')) refuse(403);
  const filters = recurringFilters(url.searchParams);
  const { status, kind, attention } = filters;
  const offset = Math.min(Math.max(Number(url.searchParams.get('from')) || 0, 0), 100_000);
  const [page, summary] = await Promise.all([
    loaded(
      runtime().invoker.run(useCases.listSubscriptions, principal, {
        limit: PAGE_SIZE,
        offset,
        ...filters,
      })
    ),
    loaded(runtime().invoker.run(useCases.getDonationSummary, principal, { timeZone })),
  ]);
  const emails = new Map(page.supporters.map((s) => [s.id, s.email]));
  // The tier a membership buys, by name; a member of the team without `content:read` sees none.
  const tiers = new Map(
    can(principal, 'content:read') && page.subscriptions.some((s) => s.tierId)
      ? (await tierDirectory(principal)).map((t) => [t.id, pickAny(t.name, locale) ?? t.slug])
      : []
  );
  const href = (from: number) =>
    `?${filterQuery({ ...filters, from: from ? String(from) : undefined })}`;
  return {
    subscriptions: page.subscriptions.map((s) => ({
      id: s.id,
      kind: s.kind,
      amount: s.amount,
      currency: s.currency,
      interval: s.interval,
      status: s.status,
      nextChargeAt: s.nextChargeAt,
      failedAttempts: s.failedAttempts,
      supporterId: s.supporterId,
      email: s.supporterId ? (emails.get(s.supporterId) ?? null) : null,
      tier: s.tierId ? (tiers.get(s.tierId) ?? null) : null,
    })),
    status: status ?? '',
    kind: kind ?? '',
    attention: attention ?? '',
    summary,
    exportUrl: can(principal, 'supporters:export')
      ? `/admin/${tenant.slug}/donations/export?${filterQuery({ scope: 'recurring', ...filters })}`
      : null,
    failedCount: page.failedCount,
    filters: SubscriptionStatus.options,
    kinds: SubscriptionKind.options,
    filtered: Boolean(status || kind || attention),
    linkSupporters: can(principal, 'supporters:read'),
    paging: {
      ...(offset ? { previous: href(Math.max(offset - PAGE_SIZE, 0)) } : {}),
      ...(page.nextOffset !== null ? { next: href(page.nextOffset) } : {}),
    },
  };
};
