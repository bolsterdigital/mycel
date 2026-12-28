// Whether a bar still needs the item it leads to (ADR 045 rule 9): one that is on and not over
// keeps its target out of the trash, as a menu does (ADR 030 rule 4). Read under the lock of the
// item, which switching a bar on takes as well.
//
// An event counts as started only when every start it has, of its latest and of each published
// revision, has passed: an event that is being moved to a later date still needs its page.
// Rejected: the start of one locale, where the answer would depend on which one was asked.

import type { Campaign } from '../campaigns/model.js';
import type { ItemRecord } from '../content/ports.js';
import type { TransactionContext } from '../ports.js';
import { instantOf } from '../util/time-zone.js';
import { pastOwnEnd, type Announcement } from './model.js';
import { targetEnd } from './resolve.js';
import './ports.js';
import '../campaigns/ports.js';
import '../content/ports.js';
import '../theme/ports.js';

/** What a bar can follow of an item: its campaign, or its start as an event; null for neither. */
export interface Followed {
  campaign: Campaign | null;
  /** The last of the starts the item has; null for a page that is no event or has no start yet. */
  eventStart: Date | null;
}

export async function followedOf(
  ctx: TransactionContext,
  item: ItemRecord
): Promise<Followed | null> {
  const campaign = await ctx.campaigns.byLandingItem(item.id);
  if (item.profile !== 'event') return campaign && { campaign, eventStart: null };
  const { timeZone } = (await ctx.siteSettings.general()).value;
  const published = item.publication.flatMap((p) => p.publishedRevisionId ?? []);
  const starts: number[] = [];
  for (const id of new Set([item.latestRevisionId, ...published])) {
    const doc = (await ctx.content.revision(item.id, id))?.document;
    const start = doc?.type === 'page' ? doc.event?.startsAt : undefined;
    if (start) starts.push(+instantOf(start, timeZone));
  }
  return { campaign, eventStart: starts.length ? new Date(Math.max(...starts)) : null };
}

/** Whether a bar is over, on or off, given what its target has to follow. */
export const isOver = (bar: Announcement, followed: Followed | null, now: Date): boolean =>
  bar.end.kind === 'at'
    ? pastOwnEnd(bar, now)
    : followed !== null && targetEnd(followed.campaign, followed.eventStart, now).over;

/** The bars that keep `item` out of the trash. */
export async function holdingAnnouncements(
  ctx: TransactionContext,
  item: ItemRecord
): Promise<Announcement[]> {
  const now = ctx.clock.now();
  const bars = (await ctx.announcements.running(now)).filter(
    (bar) => bar.target.kind === 'content' && bar.target.itemId === item.id
  );
  if (!bars.length) return [];
  const followed = await followedOf(ctx, item);
  return bars.filter((bar) => !isOver(bar, followed, now));
}
