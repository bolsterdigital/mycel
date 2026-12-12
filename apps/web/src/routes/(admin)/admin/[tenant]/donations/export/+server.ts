// Both donation lists POST to the audited command. A GET could run an export during prefetch.
import { useCases } from '@mycel/core';
import { adminTimeZone, requireTenantPrincipal } from '#lib/server/admin/admin.js';
import { loaded } from '#lib/server/admin/admin-actions.js';
import { PRIVATE_NO_STORE } from '#lib/server/http/http-cache.js';
import { runtime } from '#lib/server/runtime.js';
import { paymentFilters, recurringFilters } from '../filters.js';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ locals, url, params }) => {
  const { principal } = await requireTenantPrincipal(locals, url, params.tenant);
  const { zone } = await adminTimeZone(locals);
  const filter =
    url.searchParams.get('scope') === 'recurring'
      ? { subscriptions: recurringFilters(url.searchParams) }
      : paymentFilters(url.searchParams, zone).selection;
  const file = await loaded(runtime().invoker.run(useCases.exportDonations, principal, filter));
  return new Response('\uFEFF' + file.csv, {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': file.truncated
        ? 'attachment; filename="donations-first-50000.csv"'
        : 'attachment; filename="donations.csv"',
      'cache-control': PRIVATE_NO_STORE,
      'x-content-type-options': 'nosniff',
      'x-export-truncated': String(file.truncated),
    },
  });
};
