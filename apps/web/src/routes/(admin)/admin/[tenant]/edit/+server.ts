// "Edit this page" on the team's bar (ADR 047 rule 11): the site names the address on screen and
// this route leads on to what edits it, for a member who is signed in; it shows nothing itself. An
// address without an edit screen leads to the dashboard, as a stale or a made-up one does.

import { redirect } from '@sveltejs/kit';
import { requireTenantPrincipal } from '#lib/server/admin/admin.js';
import { editLink } from '#lib/server/content/address/edit-links.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url, params, locals }) => {
  const { tenant, principal } = await requireTenantPrincipal(locals, url, params.tenant);
  const path = url.searchParams.get('path') ?? '';
  redirect(303, (await editLink(principal, tenant, path)) ?? `/admin/${tenant.slug}`);
};
