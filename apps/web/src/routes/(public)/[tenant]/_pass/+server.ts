// The start of a view pass (ADR 047 rule 5): a secret stays in this browser and its hash goes to
// the admin, where the member logs in as always. A browser whose pass still stands goes straight on
// to the page; so "View the site" in the admin always links here, whether the site is open or not.
//
// Coming by here is asking for the team's bar, so one that was put away is there again (rule 11).
// A GET that writes, and what a foreign page could cause with it is a bar its holder may hide.

import { redirect } from '@sveltejs/kit';
import { NO_STORE } from '#lib/server/http/http-cache.js';
import {
  beginPass,
  returnPathOf,
  setTeamBar,
  standingPass,
} from '#lib/server/public/closed/pass.js';
import { runtime } from '#lib/server/runtime.js';
import { requireSite } from '#lib/server/site.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url, locals, cookies, setHeaders }) => {
  setHeaders({ 'cache-control': NO_STORE, 'referrer-policy': 'no-referrer' });
  const site = requireSite(locals);
  const returnTo = returnPathOf(site, url.searchParams.get('return'));
  const pass = locals.pass ?? (await standingPass(cookies, site, url));
  if (pass) {
    if (pass.barHidden) await setTeamBar(cookies, site, url, { hidden: false });
    redirect(303, returnTo);
  }
  const state = await beginPass(cookies, site, url, returnTo);
  const admin = new URL(
    `/admin/${site.tenant.slug}/pass?state=${state}`,
    runtime().config.PUBLIC_BASE_URL
  );
  redirect(303, admin.href, { external: [admin.origin] });
};
