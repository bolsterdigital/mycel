// Which announcement a visitor sees in one locale, and where every other one stands (ADR 045
// rules 3 to 6). Pure: the caller reads the bars, the published targets and the campaigns in one
// batch each and passes them in, so both adapters decide alike and a page costs a fixed number of
// queries. One function answers visitors, the list and an agent, so they cannot disagree. It also
// looks ahead: when each bar shows from now on, by the same rule at every begin and end to come.
//
// Rejected: one query that returns the winner (the publication, campaign and event rules would
// live in SQL as well), a list that works out its own state words (they would drift from what the
// site shows), and a "returns at" the screen derives from the ends of the other bars, which is
// wrong as soon as three of them overlap.

import { z } from 'zod';
import { CampaignKind, type Campaign } from '../campaigns/model.js';
import { phaseOf } from '../campaigns/card.js';
import { ContentType, LocalDateTime, Slug } from '../content/model.js';
import { Locale } from '../i18n/locale.js';
import type { PublishedTarget } from '../navigation/ports.js';
import { instantOf } from '../util/time-zone.js';
import { beginOf, pastOwnEnd, type Announcement } from './model.js';

const At = z.string().datetime({ offset: true });

/** What a bar points at, which gives it the words it has none of its own for (rule 3). */
export const AnnouncementKind = z.enum([
  ...CampaignKind.options,
  'event',
  ...ContentType.options,
  'url',
]);
export type AnnouncementKind = z.infer<typeof AnnouncementKind>;

/**
 * Where a bar stands in one locale: `draft` (off), `planned` (on, but it or the campaign it follows
 * has not begun), `showing`, `waiting` (behind the one that shows), `hidden` (nothing to show here:
 * its target is not published in this locale, or it has no text) or `over`.
 */
export const AnnouncementState = z.enum([
  'draft',
  'planned',
  'showing',
  'waiting',
  'hidden',
  'over',
]);

/** What a bar without an end of its own ends with: a campaign that closes, an event that starts. */
const Follows = z.enum([...CampaignKind.options, 'event']);

/** One stretch of time in which a bar shows, as things stand now. */
const AnnouncementTurn = z.object({
  /** When it comes up; null for the bar that shows already. */
  from: At.nullable(),
  /** When it ends or another bar takes its place; null while nothing planned does. */
  until: At.nullable(),
  /** The bar whose place it takes then; null when no bar shows just before it. */
  after: z.string().guid().nullable(),
});
export type AnnouncementTurn = z.infer<typeof AnnouncementTurn>;

export const AnnouncementStanding = z.object({
  state: AnnouncementState,
  /** What it says here, its own or inherited; null when it has nothing to say. */
  text: z.string().nullable(),
  /** When it begins; null while that depends on someone switching it on or opening the campaign. */
  startsAt: At.nullable(),
  /** When it ends as things stand; null for a campaign without a closing date. */
  endsAt: At.nullable(),
  /** What it ends with; null for a moment of its own, or while the target has nothing to follow. */
  follows: Follows.nullable(),
  /** When visitors see it from now on, in order; empty when they will not as things stand. */
  turns: z.array(AnnouncementTurn),
});
export type AnnouncementStanding = z.infer<typeof AnnouncementStanding>;

/** The text a bar takes over where it has none of its own, and which title of the target it is. */
export const InheritedText = z.object({
  text: z.string(),
  source: z.enum(['featured', 'title']),
});
type InheritedText = z.infer<typeof InheritedText>;

/** The bar as a visitor gets it. The front has the words for a label or action that is null. */
export const ResolvedAnnouncement = z.object({
  id: z.string().guid(),
  kind: AnnouncementKind,
  label: z.string().nullable(),
  text: z.string(),
  action: z.string().nullable(),
  target: z.discriminatedUnion('kind', [
    z.object({
      kind: z.literal('content'),
      itemId: z.string().guid(),
      type: ContentType,
      slug: Slug,
      locale: Locale,
    }),
    z.object({ kind: z.literal('url'), href: z.string() }),
  ]),
  /** The campaign it asks people to take part in, for its public count (rule 11). */
  campaignId: z.string().guid().nullable(),
  /**
   * When the event starts, on the site's clock, also while people can sign up for it; null for a
   * restricted event (rule 6).
   */
  eventStartsAt: LocalDateTime.nullable(),
});
export type ResolvedAnnouncement = z.infer<typeof ResolvedAnnouncement>;

export interface AnnouncementFacts {
  locale: string;
  now: Date;
  /** The site's; an event's start is a time on its clock. */
  timeZone: string;
  /** What the targets publish in `locale`, by item id. */
  targets: ReadonlyMap<string, PublishedTarget>;
  /** By landing item id. */
  campaigns: ReadonlyMap<string, Campaign>;
}

/**
 * Whether what a bar follows has ended, when it does and which of the two that is (rule 4): a
 * campaign with its participation, an event when it starts, a page that is both with whichever
 * comes first.
 */
export function targetEnd(
  campaign: Campaign | null,
  eventStart: Date | null,
  now: Date
): { over: boolean } & Pick<AnnouncementStanding, 'endsAt' | 'follows'> {
  const closesAt = campaign?.participation.closesAt;
  const [first] = [
    ...(campaign && closesAt ? [{ at: Date.parse(closesAt), follows: campaign.kind }] : []),
    ...(eventStart ? [{ at: +eventStart, follows: 'event' as const }] : []),
  ].sort((a, b) => a.at - b.at);
  return {
    over:
      (campaign !== null && phaseOf(campaign, now) === 'closed') ||
      (eventStart !== null && +eventStart <= +now),
    endsAt: first ? new Date(first.at).toISOString() : null,
    follows: first?.follows ?? campaign?.kind ?? null,
  };
}

/** The title a published target lends a bar: the one of its cards, else its own (rule 3). */
const inheritedFrom = (found: PublishedTarget | null): InheritedText | null =>
  found?.featuredTitle
    ? { text: found.featuredTitle, source: 'featured' }
    : found?.title
      ? { text: found.title, source: 'title' }
      : null;

/**
 * What the bar says and where it leads in the locale, or null when it has nothing to show. `open`
 * is the campaign people can take part in while the bar shows: any other lends no words (rule 3).
 */
function shown(
  bar: Announcement,
  found: PublishedTarget | null,
  open: Campaign | null,
  locale: string
): ResolvedAnnouncement | null {
  const own = {
    id: bar.id,
    label: bar.label[locale] ?? null,
    action: bar.action[locale] ?? null,
  };
  if (bar.target.kind === 'url') {
    const text = bar.text[locale];
    if (!text) return null;
    const target = { kind: 'url' as const, href: bar.target.href };
    return { ...own, kind: 'url', text, target, campaignId: null, eventStartsAt: null };
  }
  const text = bar.text[locale] ?? inheritedFrom(found)?.text;
  if (!found || !text) return null;
  const kind = open ? open.kind : found.profile === 'event' ? 'event' : found.type;
  return {
    ...own,
    kind,
    text,
    target: { kind: 'content', itemId: found.itemId, type: found.type, slug: found.slug, locale },
    campaignId: open?.id ?? null,
    eventStartsAt: found.access === 'public' ? found.startsAt : null,
  };
}

interface Placed {
  bar: Announcement;
  standing: AnnouncementStanding;
  resolved: ResolvedAnnouncement | null;
  inherited: InheritedText | null;
}

/** One bar on its own; `waiting` until it is known which one shows. */
function place(bar: Announcement, facts: AnnouncementFacts): Placed {
  const { now, timeZone } = facts;
  const itemId = bar.target.kind === 'content' ? bar.target.itemId : null;
  const published = itemId ? facts.targets.get(itemId) : undefined;
  // A zone has no address, so it is no target (rule 2).
  const found = published && published.profile !== 'zone' ? published : null;
  const campaign = (itemId && facts.campaigns.get(itemId)) || null;
  const phase = campaign && phaseOf(campaign, now);

  const followed =
    bar.end.kind === 'target'
      ? targetEnd(campaign, found?.startsAt ? instantOf(found.startsAt, timeZone) : null, now)
      : null;
  // A bar that waits for its campaign shows only once that is open, so it has those words already.
  const unopened = followed && phase === 'upcoming' ? campaign : null;
  const resolved = shown(bar, found, phase === 'open' ? campaign : unopened, facts.locale);
  const begin = beginOf(bar);
  const state = (): AnnouncementStanding['state'] => {
    if (!bar.publishedAt) return 'draft';
    if (followed ? followed.over : pastOwnEnd(bar, now)) return 'over';
    if (begin && Date.parse(begin) > +now) return 'planned';
    if (!resolved) return 'hidden';
    return unopened ? 'planned' : 'waiting';
  };
  return {
    bar,
    resolved,
    inherited: inheritedFrom(found),
    standing: {
      state: state(),
      text: resolved?.text ?? null,
      startsAt: unopened ? later(begin, opening(unopened)) : begin,
      endsAt: bar.end.kind === 'at' ? bar.end.at : (followed?.endsAt ?? null),
      follows: followed?.follows ?? null,
      turns: [],
    },
  };
}

/** When participation opens by itself; null while someone has to open it. */
const opening = ({ participation: { state, opensAt } }: Campaign) =>
  state === 'open' && opensAt ? new Date(opensAt).toISOString() : null;

/** The later of a begin and an opening; null while the opening is unknown. */
const later = (begin: string | null, opens: string | null) =>
  begin && opens && Date.parse(begin) > Date.parse(opens) ? begin : opens;

/** Rule 5: the latest begin first, then the one made last; the id keeps the order fixed. */
function before(a: Announcement, b: Announcement): number {
  return (
    Date.parse(beginOf(b)!) - Date.parse(beginOf(a)!) ||
    Date.parse(b.createdAt) - Date.parse(a.createdAt) ||
    b.id.localeCompare(a.id)
  );
}

/**
 * Rule 5 at now and at every begin and end to come: gives each bar the turns in which it shows. A
 * bar takes part from its begin until its end, both as `place` found them; one that waits for
 * someone to open its campaign has no begin to count with, so it gets no turn.
 */
function giveTurns(placed: readonly Placed[], now: Date) {
  const taking = placed
    .flatMap(({ bar, standing, resolved }) => {
      const { state, startsAt, endsAt, turns } = standing;
      const begins = state === 'planned' ? startsAt : state === 'waiting' ? now : null;
      if (!resolved || !begins) return [];
      return { bar, turns, from: +new Date(begins), until: endsAt ? Date.parse(endsAt) : Infinity };
    })
    .sort((a, b) => before(a.bar, b.bar));
  const moments = new Set(taking.flatMap(({ from, until }) => [from, until]));
  moments.delete(Infinity);
  let last: (typeof taking)[number] | undefined;
  for (const moment of [...moments].sort((a, b) => a - b)) {
    const next = taking.find(({ from, until }) => from <= moment && moment < until);
    if (next === last) continue;
    const at = new Date(moment).toISOString();
    if (last) last.turns.at(-1)!.until = at;
    next?.turns.push({ from: moment > +now ? at : null, until: null, after: last?.bar.id ?? null });
    last = next;
  }
}

/**
 * Where each of `bars` stands in the locale, by id. The one that shows, and when each does, is
 * only right when every running bar of the site is among them (`AnnouncementRepository.running`).
 */
export function placeAnnouncements(
  bars: readonly Announcement[],
  facts: AnnouncementFacts
): Map<string, Omit<Placed, 'bar'>> {
  const placed = bars.map((bar) => place(bar, facts));
  giveTurns(placed, facts.now);
  for (const { standing } of placed)
    if (standing.turns[0]?.from === null) standing.state = 'showing';
  return new Map(placed.map(({ bar, ...found }) => [bar.id, found]));
}
