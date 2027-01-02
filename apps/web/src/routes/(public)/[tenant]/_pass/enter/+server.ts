// The end of a view pass (ADR 047 rule 5): the admin's code, once and within its minute, in the
// browser that began. Anything else is the fixed page again, which says to try once more; it does
// not say what was wrong with the code. An open site has nothing to refuse: there, whoever comes
// back without a code that works gets the page they asked for, as any visitor does.
//
// A page this browser took as a visitor may still be fresh in its own cache, and would come back
// from there without the bar, so that cache goes (`Clear-Site-Data`). What it holds from now on is
// `no-store`. Rejected: waiting until the copy is stale, eleven minutes in which the bar stays away
// from exactly the page its holder just looked at.

import { redirect } from '@sveltejs/kit';
import { SITE_PASS_PATH, siteIsOpen } from '@mycel/core';
import { NO_STORE } from '#lib/server/http/http-cache.js';
import { closedPage } from '#lib/server/public/closed/page.js';
import { enterPass } from '#lib/server/public/closed/pass.js';
import { requireSite, sitePath } from '#lib/server/site.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url, request, locals, cookies, setHeaders }) => {
  const site = requireSite(locals);
  const code = url.searchParams.get('code') ?? '';
  const { entered, returnTo } = await enterPass(cookies, site, url, code);
  if (!entered && !siteIsOpen(site.access))
    return closedPage(request.headers.get('accept-language'), sitePath(site, SITE_PASS_PATH), {
      retry: true,
    });
  setHeaders({ 'cache-control': NO_STORE, 'referrer-policy': 'no-referrer' });
  if (entered) setHeaders({ 'clear-site-data': '"cache"' });
  redirect(303, returnTo);
};
