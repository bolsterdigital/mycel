// "Hide" on the team's bar (ADR 047 rule 11): a native form post, so it works without JavaScript, and
// back to the page it stood under. The choice is kept on the pass of this browser and ends with it;
// the admin's next link to the site brings the bar back. Without a pass there is nothing to hide
// and nothing happens. On a closed site the gate answers such a request before it gets here.

import { redirect } from '@sveltejs/kit';
import { NO_STORE } from '#lib/server/http/http-cache.js';
import { returnPathOf, setTeamBar } from '#lib/server/public/closed/pass.js';
import { requireSite } from '#lib/server/site.js';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, url, locals, cookies, setHeaders }) => {
  const site = requireSite(locals);
  const back = (await request.formData()).get('return');
  await setTeamBar(cookies, site, url, { hidden: true });
  setHeaders({ 'cache-control': NO_STORE });
  redirect(303, returnPathOf(site, typeof back === 'string' ? back : null));
};
