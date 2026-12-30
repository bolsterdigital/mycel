// A member's code to view their closed site (ADR 047 rule 5). The ordinary admin session and
// membership decide, whatever the member's role: seeing the site as a visitor sees it needs no
// right. The code goes to the site's own address, computed here and never taken from the request,
// and is worth nothing outside the browser whose secret `state` is the hash of.
//
// A GET that writes: it is the redirect of a login, like the OIDC callback, and what a foreign page
// could cause with it is a code nobody can use. Not a use case, like a session (rule 7), so a
// suspended site stays viewable.

import { redirect } from '@sveltejs/kit';
import { SITE_PASS_PATH, SITE_PASS_STATE, issueSitePassCode } from '@mycel/core';
import { requireTenantPrincipal } from '#lib/server/admin/admin.js';
import { refuse } from '#lib/server/http/refuse.js';
import { runtime } from '#lib/server/runtime.js';
import { adminSiteUrls } from '#lib/server/site.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url, params, locals, setHeaders }) => {
  const { tenant, principal, session } = await requireTenantPrincipal(locals, url, params.tenant);
  const state = url.searchParams.get('state') ?? '';
  if (!SITE_PASS_STATE.test(state)) refuse(400);
  const code = await runtime().uow.run(principal, (ctx) =>
    issueSitePassCode(ctx, session.operatorId, state)
  );
  if (!code) refuse(403);
  setHeaders({ 'referrer-policy': 'no-referrer' });
  const enter = (await adminSiteUrls(principal, tenant.slug))(
    `${SITE_PASS_PATH}/enter?code=${code}`
  );
  redirect(303, enter, { external: [new URL(enter).origin] });
};
