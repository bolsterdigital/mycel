// Which class a visit gets (ADR 044 rules 4 and 8), for the server that renders a form and for the
// browser that reports a pageview: one list of search engines and networks, one function.
//
// This file reaches the browser as it is compiled: the web build publishes it as an asset and
// `static/_site/pageview.js` imports it from there. So it imports nothing at run time (types only),
// and nothing in it may be meant for the server alone. The web's `analytics.test.ts` holds that.
// Rejected: the lists on the page's tag (every counted page would carry them), a copy in the
// script (two lists that drift apart), and a route that writes the script (a second build).

import type { Arrival, ArrivalClass } from './arrival.js';

/** Where a visitor came from and the address they opened. */
export interface Visit {
  referrer: string | null;
  url: URL;
}

/** The query parameter the click route of an edition adds to an address on the tenant's own site. */
export const EDITION_PARAM = 'edition';

/** Search engines by the registrable part of their name, whatever country they end in. */
const SEARCH_ANY_COUNTRY =
  /^(?:www\.)?(?:google|yandex)\.(?:[a-z]{2,3}|co\.[a-z]{2}|com\.[a-z]{2})$/;
const SEARCH_HOSTS = [
  'bing.com',
  'duckduckgo.com',
  'ecosia.org',
  'search.yahoo.com',
  'startpage.com',
  'qwant.com',
  'search.brave.com',
  'kagi.com',
  'baidu.com',
  'ask.com',
  'seznam.cz',
  'naver.com',
];
const SOCIAL_HOSTS = [
  'facebook.com',
  'instagram.com',
  'threads.com',
  'threads.net',
  'messenger.com',
  'whatsapp.com',
  'wa.me',
  'linkedin.com',
  'lnkd.in',
  'x.com',
  'twitter.com',
  't.co',
  'bsky.app',
  'mastodon.social',
  'mastodon.nl',
  'mastodon.online',
  'mstdn.social',
  'youtube.com',
  'youtu.be',
  'tiktok.com',
  'reddit.com',
  'pinterest.com',
  'snapchat.com',
  'telegram.org',
  't.me',
  'tumblr.com',
  'vk.com',
];

/** `host` is one of `list` or a name under it; `notbing.com` is not under `bing.com`. */
const under = (host: string, list: readonly string[]) =>
  list.some((known) => host === known || host.endsWith(`.${known}`));

const parsed = (address: string | null | undefined): URL | null => {
  try {
    return address ? new URL(address) : null;
  } catch {
    return null;
  }
};

/**
 * The class of a visit, first match wins; null for a visitor who came from another page of the
 * same site, which is not stored. `sentEdition` is the edition the address carries once the
 * caller knows this tenant sent it. An app that names itself instead of a web address gives no
 * referring host and reads as `direct`.
 */
export function arrivalClassOf(
  visit: Visit & { isOwnHost: (host: string) => boolean; sentEdition: string | null }
): Arrival | null {
  if (visit.sentEdition) return { class: 'edition', editionId: visit.sentEdition };
  const from = parsed(visit.referrer);
  const host = from && /^https?:$/.test(from.protocol) ? from.hostname.replace(/\.$/, '') : null;
  if (host && (host === visit.url.hostname || visit.isOwnHost(host))) return null;
  if ([...visit.url.searchParams.keys()].some((key) => key.toLowerCase().startsWith('utm_')))
    return { class: 'tagged' };
  if (!host) return { class: 'direct' };
  if (SEARCH_ANY_COUNTRY.test(host) || under(host, SEARCH_HOSTS)) return { class: 'search' };
  return { class: under(host, SOCIAL_HOSTS) ? 'social' : 'website' };
}

/** The text form of an edition's id; whether this tenant sent it only the server can say. */
const EDITION_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** `sameSite` of `own-site.ts`, which this file cannot import. */
const bare = (host: string) => host.toLowerCase().replace(/^www\./, '');

/**
 * What a pageview may say of a visit: the class alone, or null for `direct` and for a visitor who
 * came from the site itself, which are reported as no source. For the browser, which cannot ask
 * whether an edition was sent, so an address with the id of any edition reads as `edition`; the
 * counter takes a made-up class from anyone anyway. `ownHosts` are the names the page itself knows:
 * every other hostname of the site redirects before a page is served.
 */
export function reportedClass(visit: Visit, ownHosts: readonly string[]): ArrivalClass | null {
  const edition = visit.url.searchParams.get(EDITION_PARAM);
  const found = arrivalClassOf({
    ...visit,
    sentEdition: edition && EDITION_ID.test(edition) ? edition : null,
    isOwnHost: (host) => [visit.url.hostname, ...ownHosts].map(bare).includes(bare(host)),
  });
  return found && found.class !== 'direct' ? found.class : null;
}
