// The announcement bar on one page of a site (ADR 045 rules 7, 10 and 11), or null where it shows
// none. The page loaders ask for it and not the layout: a loader knows which page it is, and puts
// the answer in its ETag, so a bar that begins, ends or changes gives the page another validator.
// Whether a page may have a bar at all (`announcement: false`, a campaign's landing page, a
// thank-you view) is the loader's to say; that a bar never leads to the page it stands on is
// decided here, for every kind of page alike.

import { anonymousPrincipal, liveCampaign, type ResolvedAnnouncement } from '@mycel/core';
import { withBase } from '../../../blocks/rich-text.js';
import { announcementBar, opensPage, type AnnouncementBar } from '../../../public/announcement.js';
import { navigationHref } from '../../../public/navigation-href.js';
import { runtime } from '../../runtime.js';
import { sitePath, siteTenant, siteUrls, type Site } from '../../site.js';
import { siteAnnouncement } from '../theme.js';
import { tallyMemory } from './tally-memory.js';

/** What a campaign counts now, for the bar in the page and for its live tally. */
export const publicCount = tallyMemory({
  load: (site, campaignId) =>
    runtime().uow.run(anonymousPrincipal(siteTenant(site), ['content:read']), (ctx) =>
      liveCampaign(ctx, campaignId)
    ),
  failed: (error) =>
    runtime().errors.capture(error, { tags: { operation: 'site.announcement.count' } }),
});

/** A bar in the words, addresses and figures of this site, for its pages and the admin's preview. */
export async function renderedBar(
  site: Site,
  announcement: ResolvedAnnouncement,
  locale: string
): Promise<AnnouncementBar> {
  const { target, campaignId, eventStartsAt } = announcement;
  return announcementBar(
    announcement,
    withBase(sitePath(site, ''), navigationHref(target, locale, site.tenant.defaultLocale)),
    // An event shows its date, also while people can sign up for it, so it needs no count.
    campaignId && !eventStartsAt ? (await publicCount(site, campaignId)).live : null,
    locale
  );
}

/** `page` is where the bar would stand: its path from the site's root, and its item if it is one. */
export async function siteBar(
  site: Site,
  locale: string,
  page: { path: string; itemId?: string }
): Promise<AnnouncementBar | null> {
  const announcement = await siteAnnouncement(site, locale);
  if (!announcement) return null;
  const { target } = announcement;
  if (target.kind === 'content' && target.itemId === page.itemId) return null;
  const href = navigationHref(target, locale, site.tenant.defaultLocale);
  // Compared as public addresses: an editor may paste the full address of a page of this site.
  const absolute = await siteUrls(site);
  if (opensPage(href.startsWith('/') ? absolute(href) : href, absolute(page.path))) return null;
  const bar = await renderedBar(site, announcement, locale);
  // Only a page of the site has a live tally: the admin's preview shows the bar as it arrives.
  return bar.device?.kind === 'tally'
    ? { ...bar, live: sitePath(site, `/_announcement/${announcement.campaignId}`) }
    : bar;
}
