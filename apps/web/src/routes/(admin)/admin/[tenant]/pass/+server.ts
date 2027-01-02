// A member's code to view their site (ADR 047 rule 5). The ordinary admin session and membership
// decide, whatever the member's role: seeing the site as a visitor sees it needs no right. The code
// goes to the site's own address, computed here and never taken from the request, and is worth
// nothing outside the browser whose secret `state` is the hash of.
//
// An open site refuses nobody, so there is no login in front of it either. The admin's links to the
// site lead here, and a member who passes one on sends its reader to the page, not to a login:
// without a session and a membership the way goes back to the site, without a code. A member whose
// login has a step too few for this site is told so, as on any screen (ADR 015 rule 10). Rejected:
// telling a member from a reader on the site's address (it knows nobody, and the admin sends no
// referrer).
//
// A GET that writes: it is the redirect of a login, like the OIDC callback, and what a foreign page
// could cause with it is a code nobody can use. Not a use case, like a session (rule 7), so a
// suspended site stays viewable.

import { redirect } from '@sveltejs/kit';
import {
  SITE_PASS_PATH,
  SITE_PASS_STATE,
  issueSitePassCode,
  operatorAccess,
  siteIsOpen,
} from '@mycel/core';
import { requireTenantPrincipal } from '#lib/server/admin/admin.js';
import { refuse } from '#lib/server/http/refuse.js';
import { runtime } from '#lib/server/runtime.js';
import { absoluteSiteUrl, adminSiteUrls } from '#lib/server/site.js';
import type { RequestHandler } from './$types';

const ENTER = `${SITE_PASS_PATH}/enter`;

/** For whoever is no signed-in member: the way back to this site while it is open, else null. */
async function backToOpenSite({ session }: App.Locals, slug: string): Promise<string | null> {
  const rt = runtime();
  const tenant = await rt.tenants.findBySlug(slug);
  if (!tenant) return null;
  if (session && (await operatorAccess(rt.identity, session, tenant.id)) !== 'not_a_member')
    return null;
  const access = await rt.identity.tenantAccess(tenant.id);
  return siteIsOpen(access) ? absoluteSiteUrl({ tenant, form: 'hostname', access }, ENTER) : null;
}

export const GET: RequestHandler = async ({ url, params, locals, setHeaders }) => {
  const state = url.searchParams.get('state') ?? '';
  const back = SITE_PASS_STATE.test(state) ? await backToOpenSite(locals, params.tenant) : null;
  if (back) {
    setHeaders({ 'referrer-policy': 'no-referrer' });
    redirect(303, back, { external: [new URL(back).origin] });
  }
  const { tenant, principal, session } = await requireTenantPrincipal(locals, url, params.tenant);
  if (!SITE_PASS_STATE.test(state)) refuse(400);
  const code = await runtime().uow.run(principal, (ctx) =>
    issueSitePassCode(ctx, session.operatorId, state)
  );
  if (!code) refuse(403);
  setHeaders({ 'referrer-policy': 'no-referrer' });
  const enter = (await adminSiteUrls(principal, tenant.slug))(`${ENTER}?code=${code}`);
  redirect(303, enter, { external: [new URL(enter).origin] });
};
