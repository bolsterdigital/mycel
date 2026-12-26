// How a visitor reached the page an act was done on (ADR 044 rules 4 to 7): the closed list of
// classes, the one function that derives a class, and what may be stored. The referring address
// and the query go in and only a class comes out: no host, search term, `utm_` value or click id
// reaches a caller, so none can reach the database, a log or a message.
//
// The value travels through the visitor's browser as a hidden field and is not trusted when it
// comes back: `acceptArrival` takes a class from the list and an edition this tenant sent, and
// anything else is no arrival, which counts as unknown. It never refuses an act.
//
// Rejected: a hidden value signed by the server (the visitor chooses the referrer and the address
// anyway), and a longer list with one class per search engine or network (a small class points at
// a person sooner, and the result is about kinds of places).

import { z } from 'zod';
import type { TransactionContext } from '../ports.js';
import '../mailing/ports.js';
import '../tenants/ports.js';
import { isOwnSite, sameSite } from './own-site.js';
import './ports.js';

/** What can be stored, in the order a result shows them. `unknown` is never stored. */
export const ArrivalClass = z.enum(['edition', 'search', 'social', 'website', 'tagged', 'direct']);
export type ArrivalClass = z.infer<typeof ArrivalClass>;

/** The edition is there exactly when the class is `edition`. */
export const Arrival = z.discriminatedUnion('class', [
  z.object({ class: z.literal('edition'), editionId: z.string().guid() }).strict(),
  z.object({ class: ArrivalClass.exclude(['edition']) }).strict(),
]);
export type Arrival = z.infer<typeof Arrival>;

/** What the server that renders a page knows of its request. */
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

const recording = async (ctx: TransactionContext) =>
  (await ctx.analyticsSettings.get()).value.arrivals;

/**
 * The arrival of the visitor a page with a form is rendered for, or null: the site does not record
 * arrivals, or there is nothing to store. For the server that renders the page, which hands over
 * the request's referrer and address and gets a class back.
 */
export async function arrivalOfVisit(
  ctx: TransactionContext,
  visit: Visit
): Promise<Arrival | null> {
  if (!(await recording(ctx))) return null;
  const asked = z.string().guid().safeParse(visit.url.searchParams.get(EDITION_PARAM));
  const sentEdition =
    asked.success && (await ctx.mailEditions.exists(asked.data)) ? asked.data : null;
  const hostnames = await ctx.hostnames.list();
  return arrivalClassOf({
    ...visit,
    sentEdition,
    isOwnHost: (host) => isOwnSite(host, hostnames) || sameSite(host, visit.url.hostname),
  });
}

/**
 * What of a claimed arrival is stored, or null. Checks the setting again, so a form that was open
 * when recording was switched off stores nothing.
 */
export async function acceptArrival(
  ctx: TransactionContext,
  claimed: unknown
): Promise<Arrival | null> {
  const arrival = Arrival.safeParse(claimed);
  if (!arrival.success || !(await recording(ctx))) return null;
  if (arrival.data.class === 'edition' && !(await ctx.mailEditions.exists(arrival.data.editionId)))
    return null;
  return arrival.data;
}

/** The hidden field's text: the class, and for an edition its id after a colon. */
export const arrivalText = (arrival: Arrival): string =>
  arrival.class === 'edition' ? `edition:${arrival.editionId}` : arrival.class;

/** The text of the hidden field read back; null for anything `arrivalText` does not write. */
export function parseArrivalText(text: string): Arrival | null {
  const [name, editionId, ...rest] = text.split(':');
  if (rest.length) return null;
  const arrival = Arrival.safeParse({
    class: name,
    ...(editionId === undefined ? {} : { editionId }),
  });
  return arrival.success ? arrival.data : null;
}
