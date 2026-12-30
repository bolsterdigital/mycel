// What the admin says about an announcement bar (ADR 045 rule 12): its state and period in the
// list, and around its form what an empty field gives, when visitors will see it and what happens
// to the bar they see now. Core foresees all of that (`turns`, `site.announcement.check`); here it
// becomes sentences in the admin's language. Pure, so a test needs no page and no database.
//
// Rejected: state words in core (copy belongs in the web's catalogs, ADR 007), and sentences put
// together by the form's script, a second maker of the same words in a file without types. The
// preview carries these sentences instead, and the script moves them (`announcement-preview.js`).

import {
  ANNOUNCEMENT_DEFAULT_DAYS,
  type AnnouncementCheck,
  type AnnouncementStanding,
} from '@mycel/core';
import { fill, type Ui } from '../../../i18n/index.js';
import { standardWords } from '../../public/announcement.js';

/** Above this many characters the bar takes three lines or more on a phone. */
export const LONG_TEXT = 60;

/** The admin's words, and how it writes a moment in the place the sentence is for. */
export interface Speaker {
  t: Ui;
  at: (iso: string) => string;
  now: Date;
}

/** When it ends: with what it follows, at a moment of its own, or not as things stand. */
function endWords(
  { t, at }: Speaker,
  { endsAt, follows }: Pick<AnnouncementStanding, 'endsAt' | 'follows'>
): string {
  const key = endsAt ? 'admin.announcement.until' : 'admin.announcement.while';
  return fill(t(follows ? `${key}.${follows}` : key), { at: endsAt ? at(endsAt) : '' });
}

/** The period of one bar in the list: its begin while that is ahead, its end, and its return. */
export function periodWords(speaker: Speaker, standing: AnnouncementStanding): string {
  const { t, at, now } = speaker;
  const { state, startsAt, endsAt, follows, turns } = standing;
  if (state === 'over') {
    // One that was closed by hand still has the end it was planned to have, which is no news.
    if (endsAt && Date.parse(endsAt) <= +now)
      return fill(t('admin.announcement.until'), { at: at(endsAt) });
    return t(follows ? `admin.announcement.ended.${follows}` : 'admin.announcement.state.over');
  }
  const end = endWords(speaker, standing);
  if (startsAt && Date.parse(startsAt) > +now)
    return fill(t('admin.announcement.from'), { at: at(startsAt), end });
  if (state === 'waiting' && turns[0]?.from)
    return fill(t('admin.announcement.returns'), { end, at: at(turns[0].from) });
  if (state !== 'planned') return end;
  return endsAt
    ? fill(t('admin.announcement.opens.until'), { end })
    : t('admin.announcement.opens');
}

export interface StateBadge {
  label: string;
  tone: 'neutral' | 'info' | 'success' | 'warning';
}

/** Where one bar stands, as one badge; `address` when it leads to one and not to an item. */
export function stateBadge(
  t: Ui,
  { state, text, startsAt, turns }: AnnouncementStanding,
  address: boolean
): StateBadge {
  const [first] = turns;
  if (state === 'draft') return { label: t('admin.announcement.state.draft'), tone: 'neutral' };
  if (state === 'over') return { label: t('admin.announcement.state.over'), tone: 'neutral' };
  if (state === 'showing') return { label: t('admin.announcement.state.showing'), tone: 'success' };
  // Also for one that is planned: at its begin it would not show.
  if (text === null)
    return {
      label: t(address ? 'admin.announcement.state.noText' : 'admin.announcement.state.hidden'),
      tone: 'warning',
    };
  // The period beside it says when: a moment in a badge breaks it over three lines.
  if (state === 'waiting')
    return {
      label: t(first ? 'admin.announcement.state.aside' : 'admin.announcement.state.behind'),
      tone: 'neutral',
    };
  if (first?.after && first.from === startsAt)
    return { label: t('admin.announcement.state.takesOver'), tone: 'info' };
  // Without a begin it waits for someone to open its campaign, which no turn foresees.
  return first || !startsAt
    ? { label: t('admin.announcement.state.planned'), tone: 'info' }
    : { label: t('admin.announcement.state.never'), tone: 'warning' };
}

/** The sentences around the form, each in a place of its own; null where there is none. */
export interface BarFacts {
  /** What an empty field gives. */
  label: string;
  text: string;
  action: string;
  end: string;
  when: string | null;
  others: string | null;
  warning: string | null;
}

/** The bar a check is about: what it leads to, whether it is on, and the locale that was asked. */
export interface CheckedBar {
  address: boolean;
  on: boolean;
  /** The content locale, which the words of the site are in. */
  locale: string;
}

function defaultsOf(speaker: Speaker, check: AnnouncementCheck, { address, locale }: CheckedBar) {
  const { t, at } = speaker;
  const { text, end } = check.defaults;
  const kind = check.announcement?.kind ?? (address ? 'url' : null);
  const words = (key: 'label' | 'action') =>
    kind
      ? fill(t('admin.announcement.default.words'), {
          what: t(`admin.announcement.default.what.${kind}`),
          words: standardWords(kind, locale)[key],
        })
      : t('admin.announcement.default.words.none');
  return {
    label: words('label'),
    action: words('action'),
    text: text
      ? fill(t(`admin.announcement.default.text.${text.source}`), { text: text.text })
      : address
        ? t('admin.announcement.default.text.url')
        : fill(t('admin.announcement.default.text.hidden'), { language: languageIn(t, locale) }),
    end:
      end.kind === 'at'
        ? fill(t('admin.announcement.default.end.days'), {
            n: ANNOUNCEMENT_DEFAULT_DAYS,
            at: at(end.at),
          })
        : fill(t('admin.announcement.default.end'), { end: endWords(speaker, check.defaults) }),
  };
}

/** Why the bar will not show as it is, or null. */
function warningOf(
  { t }: Speaker,
  { announcement, standing }: AnnouncementCheck,
  { address, locale }: CheckedBar
): string | null {
  const { state, startsAt, endsAt, follows, turns } = standing;
  if (state === 'over')
    return follows
      ? fill(t('admin.announcement.never.ended'), {
          why: t(`admin.announcement.ended.${follows}`),
        })
      : t('admin.announcement.never.over');
  if (!announcement)
    return address
      ? t('admin.announcement.never.noText')
      : fill(t('admin.announcement.never.hidden'), { language: languageIn(t, locale) });
  if (turns.length || !startsAt) return null;
  if (!endsAt || Date.parse(startsAt) < Date.parse(endsAt))
    return t('admin.announcement.never.behind');
  return t(follows ? `admin.announcement.never.late.${follows}` : 'admin.announcement.never.late');
}

/** When visitors see it: its first turn, and that it comes back after another one. */
function whenOf(speaker: Speaker, { standing }: AnnouncementCheck, on: boolean): string {
  const { t, at } = speaker;
  const [first, second] = standing.turns;
  if (!first) return t('admin.announcement.when.opens');
  const end = endsEarly(standing)
    ? fill(t('admin.announcement.until.other'), { at: at(first.until!) })
    : endWords(speaker, standing);
  const sentence = first.from
    ? fill(t('admin.announcement.when.from'), { at: at(first.from), end })
    : fill(t(on ? 'admin.announcement.when.on' : 'admin.announcement.when.now'), { end });
  return second?.from
    ? `${sentence} ${fill(t('admin.announcement.when.again'), { at: at(second.from) })}`
    : sentence;
}

/** What visitors see now, and what becomes of it once this bar is on. */
function othersOf(speaker: Speaker, { showing }: AnnouncementCheck): string | null {
  if (!showing) return null;
  const { t, at } = speaker;
  const { text, standing } = showing;
  const [first, second] = standing.turns;
  const now = fill(t('admin.announcement.others'), { text, end: endWords(speaker, standing) });
  if (first?.from === null) {
    if (!endsEarly(standing)) return now;
    const from = at(first.until!);
    return `${now} ${
      second?.from
        ? fill(t('admin.announcement.others.laterUntil'), { at: from, again: at(second.from) })
        : fill(t('admin.announcement.others.later'), { at: from })
    }`;
  }
  return `${now} ${
    first
      ? fill(t('admin.announcement.others.asideUntil'), { again: at(first.from) })
      : t('admin.announcement.others.aside')
  }`;
}

/** Whether another bar takes the place of the first turn, before the end of the bar itself. */
function endsEarly({ turns: [first], endsAt }: AnnouncementStanding): boolean {
  return !!first?.until && (!endsAt || Date.parse(first.until) < Date.parse(endsAt));
}

/** The name of a content language in the admin's own: "niet gepubliceerd in het Engels". */
export const languageIn = (t: Ui, locale: string): string =>
  new Intl.DisplayNames([t.lang], { type: 'language' }).of(locale) ?? locale;

/** Everything the form says about the bar it holds; null for a form without a target yet. */
export function barFacts(
  speaker: Speaker,
  check: AnnouncementCheck | null,
  bar: CheckedBar
): BarFacts {
  const { t } = speaker;
  if (!check) {
    const words = t('admin.announcement.default.words.none');
    return {
      label: words,
      action: words,
      text: t('admin.announcement.default.text.none'),
      end: fill(t('admin.announcement.default.end.none'), { n: ANNOUNCEMENT_DEFAULT_DAYS }),
      when: null,
      others: null,
      warning: null,
    };
  }
  const warning = warningOf(speaker, check, bar);
  return {
    ...defaultsOf(speaker, check, bar),
    when: warning ? null : whenOf(speaker, check, bar.on),
    others: othersOf(speaker, check),
    warning,
  };
}
