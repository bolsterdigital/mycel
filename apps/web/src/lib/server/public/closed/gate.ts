// The gate of a closed site (ADR 047 rule 3), asked by the hook once the site is known and before
// anything of it is rendered, for every representation: HTML, Markdown, feeds, files and posts.
// `locals.closed` then says how the request got through, for the layout (an open route shows
// nothing of the site) and for the answer's caching (what a pass shows is private).
// Rejected: a check per route or in the layout, which a `+server.ts` route never runs.

import { siteIsOpen } from '@mycel/core';
import type { RequestEvent } from '@sveltejs/kit';
import { PRIVATE_NO_STORE } from '../../http/http-cache.js';
import type { Site } from '../../site.js';
import { wantsMarkdown } from '../text/markdown-page.js';
import { closedPage } from './page.js';
import { holdsPass, passStart } from './pass.js';
import { openOnClosedSite } from './routes.js';

/** The answer that ends this request, or null when the site may answer it. */
export async function closedSite(event: RequestEvent, site: Site): Promise<Response | null> {
  if (siteIsOpen(site.access)) return null;
  if (await holdsPass(event.cookies, site, event.url)) {
    event.locals.closed = 'viewing';
    return null;
  }
  // Never as Markdown: that answer is read by address, not by route, so a published page whose
  // address is also an open route (`/unsubscribe`) would come out whole.
  if (openOnClosedSite(event.route.id) && !wantsMarkdown(event.request, event.url)) {
    event.locals.closed = 'open-route';
    return null;
  }
  return closedPage(
    event.request.headers.get('accept-language'),
    passStart(site, event.request, event.url)
  );
}

/** What a pass shows is this person's alone: no cache keeps it, and it is never revalidated. */
export function privateView(response: Response): void {
  response.headers.set('cache-control', PRIVATE_NO_STORE);
  response.headers.set('x-robots-tag', 'noindex');
}
