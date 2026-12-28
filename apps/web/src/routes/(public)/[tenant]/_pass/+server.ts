// The start of a view pass (ADR 047 rule 5): a secret stays in this browser and its hash goes to
// the admin, where the member logs in as always. A site that is open, or already open to this
// browser, needs none and goes on to the page; so "View the site" in the admin always links here.

import { redirect } from '@sveltejs/kit';
import { siteIsOpen } from '@mycel/core';
import { NO_STORE } from '#lib/server/http/http-cache.js';
import { beginPass, returnPathOf } from '#lib/server/public/closed/pass.js';
import { runtime } from '#lib/server/runtime.js';
import { requireSite } from '#lib/server/site.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url, locals, cookies, setHeaders }) => {
  setHeaders({ 'cache-control': NO_STORE, 'referrer-policy': 'no-referrer' });
  const site = requireSite(locals);
  const returnTo = returnPathOf(site, url.searchParams.get('return'));
  if (siteIsOpen(site.access) || locals.closed === 'viewing') redirect(303, returnTo);
  const state = await beginPass(cookies, site, url, returnTo);
  const admin = new URL(
    `/admin/${site.tenant.slug}/pass?state=${state}`,
    runtime().config.PUBLIC_BASE_URL
  );
  redirect(303, admin.href, { external: [admin.origin] });
};
