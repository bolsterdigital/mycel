// The site's donations (`donation.list`, brief MY-252 PR 2): amount, status and date, newest
// first, narrowed by a GET form to a date range, status and kind, fifty at a time. Only holders of
// `donations:read` get here; the menu hides the entry from everyone else and this load refuses
// them. Who gave is a link to their page, shown to a reader who may also read supporters (the
// use case returns the addresses only then); an anonymous gift or an erased donor reads as such.
// Rejected: a column with the provider's reference (a person asking about a gift names the
// amount and the day; the reference is on the donation's ledger when it gets a page).
import { PaymentGivingKind, PaymentStatus, can, useCases } from '@mycel/core';
import { loaded } from '#lib/server/admin/admin-actions.js';
import { refuse } from '#lib/server/http/refuse.js';
import { runtime } from '#lib/server/runtime.js';
import { filterQuery, paymentFilters } from './filters.js';
import type { PageServerLoad } from './$types';

const PAGE_SIZE = 50;
export const load: PageServerLoad = async ({ parent, locals, url }) => {
  const { timeZone, tenant } = await parent();
  const principal = locals.principal!;
  if (!can(principal, 'donations:read')) refuse(403);
  const { selection, values } = paymentFilters(url.searchParams, timeZone);
  const offset = Math.min(Math.max(Number(url.searchParams.get('from')) || 0, 0), 100_000);
  const page = await loaded(
    runtime().invoker.run(useCases.listDonations, principal, {
      limit: PAGE_SIZE,
      offset,
      ...selection,
    })
  );
  const emails = new Map(page.supporters.map((s) => [s.id, s.email]));
  const query = filterQuery(values);
  const href = (from: number) =>
    `?${filterQuery({ ...values, from: from ? String(from) : undefined })}`;
  return {
    donations: page.donations.map((d) => ({
      id: d.id,
      amount: d.amount,
      currency: d.currency,
      status: d.status,
      createdAt: d.createdAt,
      supporterId: d.supporterId,
      email: d.supporterId ? (emails.get(d.supporterId) ?? null) : null,
    })),
    ...values,
    filters: PaymentStatus.options,
    givingKinds: PaymentGivingKind.options,
    filtered: query.size > 0,
    exportUrl: can(principal, 'supporters:export')
      ? `/admin/${tenant.slug}/donations/export?${query}`
      : null,
    linkSupporters: can(principal, 'supporters:read'),
    paging: {
      ...(offset ? { previous: href(Math.max(offset - PAGE_SIZE, 0)) } : {}),
      ...(page.nextOffset !== null ? { next: href(page.nextOffset) } : {}),
    },
  };
};
