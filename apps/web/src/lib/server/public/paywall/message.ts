// The message on an open article (ADR 050 rules 2, 5 and 8) as a render model: the same for
// everyone, so it is in the shared page and its ETag. `static/_site/paywall.js` decides in the
// browser whether and when a reader sees it; without that script it stands after the text.
//
// The words in the page are true for who reads them there. A `metered` message therefore carries
// its own title and text apart (`limit`), which the script puts in once the free articles are read:
// a crawler or a visitor without JavaScript has used none up.
//
// A form with only an address and its consent is in the page without a token, hidden until the
// script runs; any other form is a link to its page. Rejected: the whole form as an ordinary block,
// whose token makes every article uncacheable.

import {
  contentPath,
  isSoft,
  paywallOffers,
  pick,
  type FormDefinition,
  type Paywall,
  type PaywallOffers,
  type PublishedItem,
} from '@mycel/core';
import { plural, ui } from '../../../../i18n/index.js';
import { toRenderForm } from '../../../blocks/render-form.js';
import { sitePath, type Site } from '../../site.js';
import { cardPlaceholder } from '../chrome.js';
import {
  newsletterHref,
  newsletterPath,
  readAsVisitor,
  recordKey,
  signinHref,
  subscriptionLabel,
} from './offers.js';

export interface WallLink {
  /** Words in front of the link that say when to choose it. */
  lead?: string;
  label: string;
  href: string;
}

/** What the card of a message and of the wall on a closed article share. */
export interface WallCard {
  logo: { src: string; width: number; height: number } | null;
  title: string;
  body: string;
  /** The line on top for who is a member already; a message one can close has it in `others`. */
  strip: WallLink | null;
  /** The one button. */
  primary: WallLink | null;
  /** The other offers, under a line. */
  others: WallLink[];
}

/** The signup form in the message: an address and its consent, and nothing else. */
export interface WallSignup {
  formId: string;
  /** Gives a token and takes the signup (`_forms/[id]/message`). */
  action: string;
  /** The article, for where the signup came from. */
  page: string;
  email: { name: string; label: string; example: string };
  consent: { name: string; label: string; help: string | undefined };
  submit: string;
  honeypot: string;
  sending: string;
  failed: string;
  thanks: { title: string; body: string };
}

export interface PaywallMessage extends WallCard {
  form: 'closable' | 'metered';
  itemId: string;
  key: string;
  free: number;
  opensWith: Paywall['opensWith'];
  close: string;
  /** What a `metered` message says at the limit. */
  limit: { title: string; body: string } | null;
  signup: WallSignup | null;
}

export async function wallLogo(site: Site): Promise<WallCard['logo']> {
  return (await cardPlaceholder(site, sitePath(site, ''))).logo;
}

/** The form as it stands in the message, or null for one that asks more than an address. */
export function wallSignup(
  site: Site,
  form: FormDefinition,
  locale: string,
  page: string
): WallSignup | null {
  const fallback = site.tenant.defaultLocale;
  const fields = toRenderForm({ form }, locale, fallback)!.fields;
  const email = fields.find((f) => f.type === 'email');
  const consent = fields.find((f) => f.type === 'consent');
  if (!email || !consent || fields.length !== 2 || consent.conditional) return null;
  const t = ui(locale);
  return {
    formId: form.id,
    action: sitePath(site, `${newsletterPath(form.id, locale, fallback)}/message`),
    page,
    email: { name: email.name, label: email.label, example: t('paywall.email.example') },
    consent: { name: consent.name, label: consent.label, help: consent.help },
    submit: pick(form.submitLabel, locale, fallback) ?? t('paywall.newsletter'),
    honeypot: t('form.honeypot.label'),
    sending: t('paywall.sending'),
    failed: t('paywall.failed'),
    thanks: { title: t('paywall.thanks.title'), body: t('paywall.thanks.body') },
  };
}

/** The message of these offers for an article at `here`; pure, for the tests. */
export function messageOf(
  site: Site,
  offers: PaywallOffers,
  item: { id: string; here: string },
  locale: string,
  logo: WallCard['logo']
): PaywallMessage {
  const t = ui(locale);
  const { paywall, newsletter, subscription, signin } = offers;
  const metered = paywall.form === 'metered';
  // At this limit the newsletter does not open the article, so it comes last, as on the hard wall.
  const paid = metered && paywall.opensWith === 'subscription';
  const join: WallLink | null = subscription && {
    label: subscriptionLabel(subscription, locale),
    href: sitePath(site, subscription.path),
  };
  const letter: WallLink | null = newsletter && {
    label: t('paywall.newsletter'),
    href: newsletterHref(site, newsletter, locale, item.here),
  };
  const login: WallLink | null = signin
    ? {
        lead: t('reader.gate.member'),
        label: t('reader.gate.login'),
        href: signinHref(site, item.here),
      }
    : null;
  const first = paid ? (join ?? letter) : (letter ?? join);
  const primary = first ?? (login && { label: login.label, href: login.href });
  const others: WallLink[] = [];
  if (letter && join)
    others.push(
      paid
        ? {
            ...letter,
            lead: t('paywall.newsletter.opensNot'),
            label: t('paywall.newsletter.free'),
          }
        : { ...join, lead: t(metered ? 'paywall.or' : 'paywall.or.support') }
    );
  // A message someone can close keeps its height for the sheet: signing in stands with the others.
  if (first && login && !metered) others.push(login);
  const own = (words: Paywall['message'], key: 'title' | 'body') =>
    words[key] && pick(words[key], locale, site.tenant.defaultLocale);
  const read = {
    title: t('paywall.read.title'),
    body: t(
      letter && !paid
        ? 'paywall.read.newsletter'
        : join
          ? 'paywall.read.subscription'
          : 'paywall.read.signin'
    ),
  };
  const limit = {
    title: plural(t, 'paywall.limit.title', paywall.freeArticles),
    body: t(
      paid
        ? subscription?.payable
          ? 'paywall.limit.subscription'
          : 'paywall.limit.notYet'
        : letter
          ? 'paywall.limit.newsletter'
          : 'paywall.limit.signin'
    ),
  };
  const words = metered ? limit : read;
  const chosen = {
    title: own(paywall.message, 'title') ?? words.title,
    body: own(paywall.message, 'body') ?? words.body,
  };
  return {
    form: metered ? 'metered' : 'closable',
    itemId: item.id,
    key: recordKey(site),
    free: paywall.freeArticles,
    opensWith: paywall.opensWith,
    logo,
    ...(metered ? read : chosen),
    limit: metered ? chosen : null,
    close: t('paywall.close'),
    strip: first && metered ? login : null,
    primary,
    others,
    signup: newsletter && first === letter ? wallSignup(site, newsletter, locale, item.here) : null,
  };
}

/**
 * The message on this item, or null: only an open article shows one, unless it keeps it off (rule
 * 4). Not a newsletter edition, which has its own signup and mostly readers who have it already.
 */
export async function paywallMessage(
  site: Site,
  item: PublishedItem,
  locale: string
): Promise<PaywallMessage | null> {
  if (item.type !== 'article' || item.access !== 'public') return null;
  if (item.paywall === false || item.edition) return null;
  const offers = await readAsVisitor(site, paywallOffers);
  if (!offers || !isSoft(offers.paywall.form)) return null;
  const here = contentPath(item, locale, site.tenant.defaultLocale);
  return messageOf(site, offers, { id: item.id, here }, locale, await wallLogo(site));
}
