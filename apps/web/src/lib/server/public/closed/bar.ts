// What the team's bar under a page needs (ADR 047 rule 11), for a browser with a view pass: the way
// to the edit screen of this page and to the admin, and the way to put the bar away. Null for every
// visitor, and then nothing of it is in the answer.
//
// An open site asks for the pass here, in the layout of a page, so a photo, a feed and a stylesheet
// cost no question and keep their cache. A closed one asked at its gate. Either way the answer goes
// on `locals`, which is how the hook knows that no cache may keep this page (hooks.server.ts).
//
// The site does not know the item to the admin: it names the address on screen, and the admin looks
// up what that is and whether this member may open it (`lib/server/content/address/edit-links.ts`).
// Rejected: the item's id in the link (every kind of page would have to say what it is, and the
// admin would check it again anyway), and a bar for everyone that a script uncovers (the way to the
// admin in every visitor's page, and no bar without JavaScript).

import type { RequestEvent } from '@sveltejs/kit';
import { SITE_PASS_PATH, siteAdminUrl } from '@mycel/core';
import { runtime } from '../../runtime.js';
import { sitePath, type Site } from '../../site.js';
import { standingPass } from './pass.js';

export interface TeamBar {
  /** The site's admin, on the platform's own address. */
  admin: string;
  /** The edit screen of what this address shows; null where an address has none. */
  edit: string | null;
  /** Where "Hide" posts to, and the page it comes back to. */
  hide: string;
  back: string;
}

/** The routes whose address has an edit screen, once the page opened well (the layout knows). */
const EDITABLE_ROUTE =
  /\/\[\[locale=locale\]\]\/(?:\[\.\.\.path\]|(?:people|podcasts|sections)\/\[slug\])$/;

export async function teamBar(
  { locals, cookies, url, route }: Pick<RequestEvent, 'locals' | 'cookies' | 'url' | 'route'>,
  site: Site
): Promise<TeamBar | null> {
  locals.pass ??= await standingPass(cookies, site, url);
  if (!locals.pass || locals.pass.barHidden) return null;
  const admin = siteAdminUrl(runtime().platform, site.tenant.slug);
  const path = url.pathname.slice(sitePath(site, '').length) || '/';
  return {
    admin,
    edit: EDITABLE_ROUTE.test(route.id ?? '')
      ? `${admin}/edit?path=${encodeURIComponent(path)}`
      : null,
    hide: sitePath(site, `${SITE_PASS_PATH}/hide`),
    back: url.pathname + url.search,
  };
}
