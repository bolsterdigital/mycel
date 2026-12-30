// The previous and the next episode under an episode (ADR 046 rule 5): its neighbours are the
// episodes of the same podcast on either side of it in the order of the podcast's page, first
// publication in this locale newest first (`content.public_podcast.get`). What shows is what that
// page shows: published in this locale, outside the trash, a restricted episode as its teaser
// card, news left out. Read with the item, like "Read more", so the site, the read route and MCP
// carry the same pair and the site's ETag, which hashes the render model, moves when a new episode
// appears. Two queries at most. A podcast that is off has no page to go back to, so its episodes
// show no neighbours either, and neither does an article with a recording and no podcast.
//
// Rejected: the neighbours in the article's section, as ADR 040 had them (an episode stands under
// a subject now, between articles that are no episode), a neighbour in another locale's order (the
// reader stays in the locale they read), and a stored link between episodes (a second truth an
// editor would keep up by hand).

import { z } from 'zod';
import type { TransactionContext } from '../../ports.js';
import type { ContentDocument } from '../model.js';
import { OverviewEntry, cardEntry } from './overview.js';
import { cardRecordings } from './recording.js';

export const Episodes = z.object({
  /** The episode of the podcast published just before this one in this locale, or null at the start. */
  previous: OverviewEntry.nullable(),
  /** The episode published just after, or null for the newest. */
  next: OverviewEntry.nullable(),
});
export type Episodes = z.infer<typeof Episodes>;

/**
 * The neighbours of `doc` (the item `itemId`, first published in `locale` at `firstPublishedAt`)
 * in its podcast; null when it shows none: not an episode, or of a podcast that is off.
 */
export async function episodeNeighbours(
  ctx: TransactionContext,
  doc: ContentDocument,
  itemId: string,
  locale: string,
  firstPublishedAt: Date
): Promise<Episodes | null> {
  if (doc.type !== 'article' || doc.podcast?.kind !== 'episode') return null;
  const podcast = { id: doc.podcast.podcastId, kind: 'episode' } as const;
  if (!(await ctx.podcasts.get(podcast.id))?.enabled) return null;
  const side = async (side: 'older' | 'newer') =>
    (
      await ctx.content.publishedCards(
        {
          locale,
          podcast,
          order: 'newest',
          beside: { firstPublishedAt, itemId, side },
          restricted: true,
        },
        0,
        1
      )
    )[0] ?? null;
  const [previous, next] = [await side('older'), await side('newer')];
  const rows = [previous, next].flatMap((row) => (row ? [row] : []));
  const images = (await ctx.siteSettings.images()).value;
  const { timeZone } = (await ctx.siteSettings.general()).value;
  const recordings = await cardRecordings(
    ctx,
    rows.map((row) => row.document)
  );
  const entry = (row: typeof previous) =>
    row && cardEntry(row, false, locale, images, timeZone, recordings);
  return { previous: entry(previous), next: entry(next) };
}
