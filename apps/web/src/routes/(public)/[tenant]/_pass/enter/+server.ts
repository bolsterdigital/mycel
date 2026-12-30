// The end of a view pass (ADR 047 rule 5): the admin's code, once and within its minute, in the
// browser that began. Anything else is the fixed page again, which says to try once more; it does
// not say what was wrong with the code.

import { redirect } from '@sveltejs/kit';
import { SITE_PASS_PATH } from '@mycel/core';
import { NO_STORE } from '#lib/server/http/http-cache.js';
import { closedPage } from '#lib/server/public/closed/page.js';
import { enterPass } from '#lib/server/public/closed/pass.js';
import { requireSite, sitePath } from '#lib/server/site.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url, request, locals, cookies, setHeaders }) => {
  const site = requireSite(locals);
  const returnTo = await enterPass(cookies, site, url, url.searchParams.get('code') ?? '');
  if (!returnTo)
    return closedPage(request.headers.get('accept-language'), sitePath(site, SITE_PASS_PATH), {
      retry: true,
    });
  setHeaders({ 'cache-control': NO_STORE, 'referrer-policy': 'no-referrer' });
  redirect(303, returnTo);
};
