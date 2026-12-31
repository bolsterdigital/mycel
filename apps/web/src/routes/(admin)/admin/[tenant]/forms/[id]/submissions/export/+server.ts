import { useCases } from '@mycel/core';
import { requireTenantPrincipal } from '#lib/server/admin/admin.js';
import { loaded } from '#lib/server/admin/admin-actions.js';
import { PRIVATE_NO_STORE } from '#lib/server/http/http-cache.js';
import { runtime } from '#lib/server/runtime.js';
import type { RequestHandler } from './$types';

import { adminTimeZone } from '#lib/server/admin/admin.js';
import { submissionFilters } from '../filters.js';
export const POST: RequestHandler = async ({ locals, url, params }) => {
  const { principal } = await requireTenantPrincipal(locals, url, params.tenant);
  const { zone } = await adminTimeZone(locals);
  const file = await loaded(
    runtime().invoker.run(useCases.exportFormSubmissions, principal, {
      formId: params.id,
      locale: locals.lang,
      ...submissionFilters(url.searchParams, zone),
    })
  );
  return new Response('\uFEFF' + file.csv, {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="submissions-${params.id}.csv"`,
      'cache-control': PRIVATE_NO_STORE,
      'x-content-type-options': 'nosniff',
    },
  });
};
