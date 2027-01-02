// Where a link in the admin opens the site ("View the site", "View on the site"). An address nobody
// can open is no link: a locale that is not live has none, nor has a zone, which only shows inside
// other pages. Each goes through the view pass (ADR 047), which sends a browser that already holds
// one straight on: a closed site answers 403 without it, and an open one shows no way back to the
// edit screen. Who receives such a link and is no member gets the page itself on an open site.
// Rejected: the pass inside `adminSiteUrls`, whose addresses also go into mail and feeds: those are
// for readers, who should see the address of the page.

import {
  FRONT_PAGE,
  can,
  contentPath,
  useCases,
  type ContentItem,
  type Principal,
  type TenantInfo,
} from '@mycel/core';
import { runtime } from '../../runtime.js';
import { adminSiteUrls } from '../../site.js';

type Tenant = Pick<TenantInfo, 'slug' | 'defaultLocale'>;

/** `url`, an address of the site, as a member opens it; `pass` is the layout's `sitePass`. */
export const throughPass = (url: string, pass: string): string =>
  `${pass}?return=${encodeURIComponent(new URL(url).pathname)}`;

/** The locales an item can be opened in on the site. */
const viewable = (item: Pick<ContentItem, 'profile' | 'publication'>): string[] =>
  item.profile === 'zone'
    ? []
    : item.publication.filter((p) => p.publishedRevisionId).map((p) => p.locale);

/** "View on the site" per locale of `item`: its address where it is live, else null. */
export async function itemLinks(
  principal: Principal,
  tenant: Tenant,
  item: ContentItem,
  pass: string
): Promise<(locale: string) => string | null> {
  const live = viewable(item);
  if (!live.length) return () => null;
  const url = await adminSiteUrls(principal, tenant.slug);
  return (locale) =>
    live.includes(locale)
      ? throughPass(url(contentPath(item, locale, tenant.defaultLocale)), pass)
      : null;
}

/**
 * "View the site": the front page in the content locale `work`, else in the site's own, else in one
 * it is live in. Null while there is none, or for a member who may not read content.
 */
export async function frontPageLink(
  principal: Principal,
  tenant: Tenant,
  work: string
): Promise<string | null> {
  if (!can(principal, 'content:read')) return null;
  const { items } = await runtime().invoker.run(useCases.listItems, principal, {
    type: 'page',
    slug: FRONT_PAGE,
    limit: 1,
  });
  const live = items.flatMap(viewable);
  const locale = [work, tenant.defaultLocale, ...live].find((l) => live.includes(l));
  if (!locale) return null;
  const url = await adminSiteUrls(principal, tenant.slug);
  return url(contentPath({ type: 'page', slug: FRONT_PAGE }, locale, tenant.defaultLocale));
}
