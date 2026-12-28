// Which announcement a visitor sees in one locale, and where every other one stands (ADR 045
// rules 3 to 6). Pure: the caller reads the bars, the published targets and the campaigns in one
// batch each and passes them in, so both adapters decide alike and a page costs a fixed number of
// queries. One function answers visitors, the list and an agent, so they cannot disagree.
//
// Rejected: one query that returns the winner (the publication, campaign and event rules would
// live in SQL as well), and a list that works out its own state words (they would drift from what
// the site shows).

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

export const AnnouncementStanding = z.object({
  state: AnnouncementState,
  /** What it says here, its own or inherited; null when it has nothing to say. */
  text: z.string().nullable(),
  /** When it begins; null while that depends on someone switching it on or opening the campaign. */
  startsAt: At.nullable(),
  /** When it ends as things stand; null for a campaign without a closing date. */
  endsAt: At.nullable(),
});
export type AnnouncementStanding = z.infer<typeof AnnouncementStanding>;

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
 * Whether what a bar follows has ended, and when it does (rule 4): a campaign with its
 * participation, an event when it starts, a page that is both with whichever comes first.
 */
export function targetEnd(
  campaign: Campaign | null,
  eventStart: Date | null,
  now: Date
): { over: boolean; endsAt: string | null } {
  const closesAt = campaign?.participation.closesAt;
  const ends = [...(closesAt ? [Date.parse(closesAt)] : []), ...(eventStart ? [+eventStart] : [])];
  return {
    over:
      (campaign !== null && phaseOf(campaign, now) === 'closed') ||
      (eventStart !== null && +eventStart <= +now),
    endsAt: ends.length ? new Date(Math.min(...ends)).toISOString() : null,
  };
}

/** What the bar says and where it leads in the locale, or null when it has nothing to show. */
function shown(
  bar: Announcement,
  found: PublishedTarget | null,
  campaign: Campaign | null,
  { locale, now }: AnnouncementFacts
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
  const text = bar.text[locale] ?? found?.featuredTitle ?? found?.title;
  if (!found || !text) return null;
  const open = campaign && phaseOf(campaign, now) === 'open' ? campaign : null;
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
}

/** One bar on its own; `waiting` until it is known which one shows. */
function place(bar: Announcement, facts: AnnouncementFacts): Placed {
  const { now, timeZone } = facts;
  const itemId = bar.target.kind === 'content' ? bar.target.itemId : null;
  const published = itemId ? facts.targets.get(itemId) : undefined;
  // A zone has no address, so it is no target (rule 2).
  const found = published && published.profile !== 'zone' ? published : null;
  const campaign = (itemId && facts.campaigns.get(itemId)) || null;
  const resolved = shown(bar, found, campaign, facts);

  const followed =
    bar.end.kind === 'target'
      ? targetEnd(campaign, found?.startsAt ? instantOf(found.startsAt, timeZone) : null, now)
      : null;
  const unopened = followed && campaign && phaseOf(campaign, now) === 'upcoming' ? campaign : null;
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
    standing: {
      state: state(),
      text: resolved?.text ?? null,
      startsAt: unopened ? later(begin, opening(unopened)) : begin,
      endsAt: bar.end.kind === 'at' ? bar.end.at : (followed?.endsAt ?? null),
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
 * Where each of `bars` stands in the locale, by id. The one that shows is only right when every
 * running bar of the site is among them (`AnnouncementRepository.running`).
 */
export function placeAnnouncements(
  bars: readonly Announcement[],
  facts: AnnouncementFacts
): Map<string, Pick<Placed, 'standing' | 'resolved'>> {
  const placed = bars.map((bar) => place(bar, facts));
  const [first] = placed
    .filter((p) => p.standing.state === 'waiting')
    .sort((a, b) => before(a.bar, b.bar));
  if (first) first.standing.state = 'showing';
  return new Map(placed.map(({ bar, standing, resolved }) => [bar.id, { standing, resolved }]));
}
