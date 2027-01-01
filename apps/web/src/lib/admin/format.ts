// Formatting the admin's screens share: sizes and moments, in the reader's locale. Rejected: a
// copy per page, which is how two pages start showing one file's size or one date differently.
import { dateLocale } from '@mycel/core';
import { ui } from '../../i18n/index.js';

/** A locale's name in its own language ("Nederlands", "English"), else its code. */
export const languageName = (locale: string): string =>
  new Intl.DisplayNames([locale], { type: 'language' }).of(locale) ?? locale;

/** A byte count in the largest unit that keeps it above one (the media overview and detail). */
export function formatBytes(n: number, locale: string): string {
  const [unit, d] =
    n >= 1024 ** 3
      ? (['gigabyte', 1024 ** 3] as const)
      : n >= 1024 ** 2
        ? (['megabyte', 1024 ** 2] as const)
        : (['kilobyte', 1024] as const);
  return new Intl.NumberFormat(locale, { style: 'unit', unit, maximumFractionDigits: 1 }).format(
    n / d
  );
}

/** A moment as the admin shows it (`ui/display/Moment.svelte`): `text` is what the eye gets, `iso`
 * the `<time datetime>`, `full` the whole date and time, for its title and a screen reader. */
export type When = { text: string; iso: string; full: string };

const DAY_MS = 86_400_000;

/** The calendar day of `at` in `zone`, as a day number, so two moments compare by date there. */
function dayIn(at: Date, zone: string): number {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(at);
  const n = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return Date.UTC(n('year'), n('month') - 1, n('day')) / DAY_MS;
}

interface WhenOptions {
  locale: string;
  zone: string;
  now?: Date;
  /** `false` is the operator's choice of always the full date (#88). */
  relative?: boolean;
}

/** What the forms below are made of: the moment in the reader's zone and language. */
function partsOf(instant: string | Date, { locale, zone, now = new Date() }: WhenOptions) {
  const at = typeof instant === 'string' ? new Date(instant) : instant;
  const format = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(dateLocale(locale), { timeZone: zone, ...options }).format(at);
  const year = (d: Date) =>
    new Intl.DateTimeFormat('en', { timeZone: zone, year: 'numeric' }).format(d);
  return {
    words: new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }),
    time: format({ timeStyle: 'short' }),
    /** Calendar days from now: -1 is yesterday, also when that is an hour ago. */
    days: dayIn(at, zone) - dayIn(now, zone),
    ago: now.getTime() - at.getTime(),
    /** "12 Oct", with the year only outside this one. */
    date: format({
      day: 'numeric',
      month: 'short',
      ...(year(at) === year(now) ? {} : { year: 'numeric' }),
    }),
    /** "12 Oct 2026". */
    day: format({ dateStyle: 'medium' }),
    absolute: format({ dateStyle: 'medium', timeStyle: 'short' }),
    iso: at.toISOString(),
    full: format({ dateStyle: 'long', timeStyle: 'short' }),
  };
}

// Three ways to say when something happened; the place decides which one (the owner's
// rule of 2026-12-29 for every admin). The words and their order come from Intl in the admin's
// locale, the calendar day from the operator's zone, never the server's, and no zone stands in
// the text, because it is the operator's own. Rejected: one form for every place, which put
// "Thursday 19:46" in a list where only the day counts and left the reader to count back; a date
// library (Intl has all of it); and a button per date for the precise one, which the item's own
// screen shows.

/**
 * How long ago, for a list whose rows have a screen of their own: "just now", "5 minutes ago",
 * "3 hours ago", "yesterday", "6 days ago", and a date from a week on ("43 days ago" makes the
 * reader count back). Never a time of day. "Just now" is catalogue copy: Intl says "now", which
 * reads as a state, not a moment.
 */
export function formatWhen(instant: string | Date, options: WhenOptions): When {
  const { words, days, ago, date, absolute, iso, full } = partsOf(instant, options);
  const text = () => {
    if (options.relative === false) return absolute;
    if (ago >= 0 && ago < 60_000) return ui(options.locale)('admin.when.justNow');
    // Within the hour minutes count, also over midnight; after that the calendar day does.
    if (ago >= 0 && ago < 3_600_000) return words.format(-Math.floor(ago / 60_000), 'minute');
    if (ago >= 0 && days === 0) return words.format(-Math.floor(ago / 3_600_000), 'hour');
    return days <= 1 && days > -7 ? words.format(days, 'day') : date;
  };
  return { text: text(), iso, full };
}

/**
 * Day and time, where the hour is the point: a log, a history, a plan, and a list whose rows have
 * no screen of their own. "Yesterday 09:12", "tomorrow 09:00", further away "22 Dec, 14:05".
 */
export function formatMoment(instant: string | Date, options: WhenOptions): When {
  const { words, days, time, date, absolute, iso, full } = partsOf(instant, options);
  const text =
    options.relative === false
      ? absolute
      : Math.abs(days) <= 1
        ? `${words.format(days, 'day')} ${time}`
        : `${date}, ${time}`;
  return { text, iso, full };
}

/** The same short date in every row, "22 Dec 2026", for a table that is read by comparing dates:
 * gifts, and until when they are paid. */
export function formatDay(instant: string | Date, options: WhenOptions): When {
  const { day, absolute, iso, full } = partsOf(instant, options);
  return { text: options.relative === false ? absolute : day, iso, full };
}

/** The whole date and time in a sentence or a field, with the weekday where a plan is confirmed. */
export const formatFull = (
  instant: string | Date,
  { locale, zone, weekday = false }: { locale: string; zone: string; weekday?: boolean }
): string =>
  new Intl.DateTimeFormat(dateLocale(locale), {
    dateStyle: weekday ? 'full' : 'long',
    timeStyle: 'short',
    timeZone: zone,
  }).format(new Date(instant));
