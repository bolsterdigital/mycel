// What the two confirm routes share (TODO #22B): the headers, the copy per outcome, the path of
// a tokenless outcome page and the language of the answer. The page with the token
// (`confirm/+page.server.ts`) and the outcome after the post (`confirm/[outcome]`) must look and
// behave as one flow, so they read it from here.
//
// Headers: the token is a credential for one consent, so no response of the flow may be stored
// or leak it through `Referer`. `strict-origin` sends at most the origin, never the path or the
// query, to anyone. Rejected: `no-referrer`, which the brief named: under it a browser sends
// `Origin: null` with the form's POST (Fetch, "serializing a request origin"), and SvelteKit's
// CSRF check then refuses the person's own click as cross-site. `applySecurityHeaders` sets the
// public referrer policy only when the route set none, so this one wins (the e2e suite proves it).

import { negotiateLocale, type ConfirmResult } from '@mycel/core';
import { ui, type UiKey } from '../../../i18n/index.js';
import { NO_STORE } from '../http/http-cache.js';
import { sitePath, type Site } from '../site.js';
import { newsletterLinks } from './archive/newsletter.js';
import { welcomeBody } from './archive/welcome.js';

export const CONFIRM_HEADERS = { 'cache-control': NO_STORE, 'referrer-policy': 'strict-origin' };

export type Outcome = ConfirmResult['status'];

/** What the link confirms; a link that confirms only a campaign signature says so (B2 review R1). */
export type Purpose = NonNullable<ConfirmResult['purpose']>;

type Copy = { title: UiKey; body: UiKey };

const SUBSCRIPTION: Record<Outcome | 'pending', Copy> = {
  pending: { title: 'confirm.pending.title', body: 'confirm.pending.body' },
  confirmed: { title: 'confirm.ok.title', body: 'confirm.ok.body' },
  already_confirmed: { title: 'confirm.already.title', body: 'confirm.already.body' },
  invalid: { title: 'confirm.invalid.title', body: 'confirm.invalid.body' },
};

const PARTICIPATION: Record<Outcome | 'pending', Copy> = {
  pending: {
    title: 'confirm.participation.pending.title',
    body: 'confirm.participation.pending.body',
  },
  confirmed: { title: 'confirm.participation.ok.title', body: 'confirm.participation.ok.body' },
  already_confirmed: {
    title: 'confirm.participation.already.title',
    body: 'confirm.participation.already.body',
  },
  invalid: SUBSCRIPTION.invalid,
};

/** The copy of a state of the flow, in the words of what the link confirms. */
export const confirmCopy = (state: Outcome | 'pending', purpose: Purpose | undefined): Copy =>
  (purpose === 'participation' ? PARTICIPATION : SUBSCRIPTION)[state];

/** The button on the page with the token. */
export const confirmButton = (purpose: Purpose | undefined): UiKey =>
  purpose === 'participation' ? 'confirm.participation.pending.button' : 'confirm.pending.button';

/** `?purpose=` of an outcome page; anything else reads as a subscription. */
export const purposeOf = (value: string | null): Purpose | undefined =>
  value === 'participation' ? 'participation' : undefined;

/** The path segment of each outcome page; anything else under `confirm/` is a 404. */
const SEGMENT: Record<Outcome, string> = {
  confirmed: 'confirmed',
  already_confirmed: 'already-confirmed',
  invalid: 'invalid',
};

export const outcomeOf = (segment: string): Outcome | undefined =>
  (Object.keys(SEGMENT) as Outcome[]).find((o) => SEGMENT[o] === segment);

/**
 * The tokenless page an outcome redirects to, carrying the signup's locale so the answer stays
 * in the language the person signed up in, and the list of a subscription, for the way on to that
 * newsletter. Neither says who it was. Rejected: the locale as a path prefix
 * (`/en/confirm/...` would compete with the content route's grammar for one page).
 */
export function outcomePath(
  site: Site,
  outcome: Outcome,
  { locale, purpose, list }: Pick<ConfirmResult, 'locale' | 'purpose' | 'list'> = {}
): string {
  const query = new URLSearchParams();
  if (locale) query.set('locale', locale);
  if (purpose === 'participation') query.set('purpose', purpose);
  if (list) query.set('list', list);
  const path = sitePath(site, `/confirm/${SEGMENT[outcome]}`);
  return query.size ? `${path}?${query}` : path;
}

/** The signup's locale when the site still has it, otherwise negotiated like any other page. */
export function answerLocale(site: Site, request: Request, locale: string | null | undefined) {
  const { tenant } = site;
  if (locale && tenant.locales.includes(locale)) return locale;
  return negotiateLocale(
    request.headers.get('accept-language'),
    tenant.locales,
    tenant.defaultLocale
  );
}

/**
 * What a state of the flow says, and for a confirmed subscription the way on: the newsletter's
 * name, its newest edition and all of them, as far as those are published. `closed` is a visitor of
 * a closed site without a pass, who reads our own words only (`closed/routes.ts`).
 */
export async function confirmMoment(
  site: Site,
  locale: string,
  state: Outcome | 'pending',
  { purpose, list }: { purpose?: Purpose | undefined; list?: string | undefined },
  closed: boolean
) {
  const t = ui(locale);
  const copy = confirmCopy(state, purpose);
  const subscribed = state === 'confirmed' || state === 'already_confirmed';
  const reading =
    subscribed && list && purpose !== 'participation' && !closed
      ? await newsletterLinks(site, list, locale)
      : null;
  return {
    title: t(copy.title),
    body:
      state === 'confirmed' && reading?.name
        ? welcomeBody(reading.name, site.tenant.name, locale)
        : t(copy.body),
    links: [reading?.latest, reading?.all].filter((link) => !!link),
  };
}
