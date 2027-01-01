// What the announcement bar above the site header shows (ADR 045 rules 3 and 11), as plain values
// for `SiteAnnouncement.svelte`: words in the page's language, one link and at most one object
// beside them, a campaign's count or the date of an event. Pure and client-safe, so a test needs
// no page and no database.
//
// The count is the public one rounded down to two digits, so a signature does not move the
// validator of every page (rule 10), and nothing in it is made up: "more than" and the plus stand
// there only while the real number is higher than the one shown, and there is no count at zero.
// Rejected: `Intl`'s compact notation ("3.2K"), which is no plain language, and one bar component
// that formats for itself (its rules would only be testable through HTML).

import { dateLocale } from '@mycel/core';
import type { AnnouncementKind, ResolvedAnnouncement } from '@mycel/core';
import { fill, plural, ui, type PluralKey, type Ui, type UiKey } from '../../i18n/index.js';
import type { CampaignTally } from '../campaign-count.js';
import { isCurrent } from '../components/chrome.js';

/** A campaign's count as a tally counter: one tile per digit. */
export interface AnnouncementTally {
  kind: 'tally';
  /** The whole figure in words, for a screen reader; the tiles are its picture. */
  spoken: string;
  /** The currency sign before the digits, or null for people. */
  unit: string | null;
  /** `group` marks the first digit after a thousands separator, wherever the language puts one. */
  digits: { digit: string; group: boolean }[];
  /** The real number is higher than the one shown. */
  more: boolean;
  caption: string;
  /** The sentences of the live tally, with `{n}` and `{amount}` for the script to fill. */
  live: { spoken: string; single: string; several: string };
}

/** The start of an event as the blocks of a desk calendar. */
export interface AnnouncementDate {
  kind: 'date';
  /** The local date and time on the site's clock, for `<time datetime>`. */
  startsAt: string;
  spoken: string;
  weekday: string;
  day: string;
  month: string;
  caption: string;
}

export interface AnnouncementBar {
  href: string;
  label: string;
  text: string;
  action: string;
  device: AnnouncementTally | AnnouncementDate | null;
  /** Where the live tally of this bar asks for its count, on a page of the site; else absent. */
  live?: string;
}

/** The words of a bar without its own: a campaign is called what its card calls it. */
const LABELS = {
  petition: 'block.campaign.kind.petition',
  signup: 'block.campaign.kind.signup',
  fundraiser: 'block.campaign.kind.fundraiser',
  event: 'public.announcement.label.event',
  article: 'public.announcement.label.article',
  page: 'public.announcement.label.page',
  url: 'public.announcement.label.url',
} as const satisfies Record<AnnouncementKind, UiKey>;

/** What the site says where a bar has no label or action words of its own. */
export function standardWords(kind: AnnouncementKind, locale: string) {
  const t = ui(locale);
  return { label: t(LABELS[kind]), action: t(`public.announcement.action.${kind}`) };
}

/** A whole number rounded down to its first two digits: 3247 is 3200, and 42 stays 42. */
export function roundedDown(n: number): number {
  const step = 10 ** Math.max(0, String(n).length - 2);
  return Math.floor(n / step) * step;
}

function countOf(
  people: 'signup' | 'petition',
  tally: CampaignTally,
  t: Ui
): AnnouncementTally | null {
  const { raised } = tally;
  // In whole units of the currency; the cents only make the real sum higher than the one shown.
  const exact = raised ? raised.amount / 100 : tally.participants;
  const shown = roundedDown(Math.floor(exact));
  if (shown <= 0) return null;
  const parts = new Intl.NumberFormat(
    t.lang,
    raised ? { style: 'currency', currency: raised.currency, maximumFractionDigits: 0 } : {}
  ).formatToParts(shown);
  const counted: PluralKey = `public.announcement.count.${people}`;
  const phrase = (n: string, of = shown) =>
    raised ? fill(t('public.announcement.count.fundraiser'), { n }) : plural(t, counted, of, { n });
  const count = phrase(parts.map((p) => p.value).join(''));
  const more = exact > shown;
  return {
    kind: 'tally',
    spoken: more ? fill(t('public.announcement.count.more'), { count }) : count,
    unit: parts.find((p) => p.type === 'currency')?.value ?? null,
    digits: parts
      .filter((p) => p.type === 'integer')
      .flatMap((p, nth) => [...p.value].map((digit, i) => ({ digit, group: nth > 0 && i === 0 }))),
    more,
    // The same phrase without its number, which the tiles show.
    caption: phrase('').trim(),
    live: {
      // A count only grows while someone looks, so what the script says is never the singular.
      spoken: phrase('{n}', 1_000),
      single: t(`public.announcement.news.${raised ? 'fundraiser' : people}.single`),
      several: t(`public.announcement.news.${raised ? 'fundraiser' : people}.several`),
    },
  };
}

function dateOf(startsAt: string, t: Ui): AnnouncementDate {
  // It is the site's own clock already: read and written as UTC, no zone moves it.
  const at = new Date(`${startsAt}:00Z`);
  const part = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(dateLocale(t.lang), { ...options, timeZone: 'UTC' }).format(at);
  const time = part({ timeStyle: 'short' });
  const date = part({ weekday: 'long', day: 'numeric', month: 'long' });
  return {
    kind: 'date',
    startsAt,
    spoken: fill(t('public.announcement.date'), { date, time }),
    weekday: part({ weekday: 'short' }),
    day: part({ day: 'numeric' }),
    month: part({ month: 'short' }),
    caption: fill(t('public.announcement.time'), { time }),
  };
}

/**
 * The bar in the words of `locale`; `tally` is its campaign's public count, null without one. An
 * event people can sign up for shows its date: the bar has room for one object, and when it is
 * tells a visitor more than how many come.
 */
export function announcementBar(
  announcement: ResolvedAnnouncement,
  href: string,
  tally: CampaignTally | null,
  locale: string
): AnnouncementBar {
  const t = ui(locale);
  const { kind, eventStartsAt } = announcement;
  const people = kind === 'signup' ? 'signup' : 'petition';
  const standard = standardWords(kind, locale);
  return {
    href,
    label: announcement.label ?? standard.label,
    text: announcement.text,
    action: announcement.action ?? standard.action,
    device: eventStartsAt ? dateOf(eventStartsAt, t) : tally ? countOf(people, tally, t) : null,
  };
}

/**
 * Whether the absolute address `to` opens the page at `here`, so a bar never leads to the page it
 * stands on (rule 7). A query or fragment does not make it another page.
 */
export function opensPage(to: string, here: string): boolean {
  const [target, page] = [new URL(to), new URL(here)];
  return target.origin === page.origin && isCurrent(target.pathname, page.pathname);
}
