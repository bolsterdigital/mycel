// The previous and the next episode under a Video/audio article (MY-306 step 1 PR 3): a programme
// is a section (ADR 012 rule 3, amended), so the article's neighbours are the articles of its
// section on either side of it in the archive's own order, first publication in this locale
// newest first (`content.public_section.get`). What shows is what that archive shows: published
// in this locale, outside the trash, a restricted article as its teaser card. Read with the item,
// like "Read more", so the site, the read route and MCP carry the same pair and the site's ETag,
// which hashes the render model, moves when a new episode appears. Two queries at most.
//
// Rejected: neighbours among media articles only (the profile lives in the revision's document,
// a filter the card query does not have; a programme's section holds its episodes, and a
// neighbour without a recording shows as a title), a neighbour in another locale's order (the
// reader stays in the locale they read), and a stored link between episodes (a second truth an
// editor would keep up by hand).

import { z } from 'zod';
import type { TransactionContext } from '../../ports.js';
import { articleProfile } from '../header/article-profile.js';
import type { ContentDocument } from '../model.js';
import { OverviewEntry, cardEntry } from './overview.js';
import { cardRecordings } from './recording.js';

export const Episodes = z.object({
  /** The episode published just before this one in this locale, or null at the start. */
  previous: OverviewEntry.nullable(),
  /** The episode published just after, or null for the newest. */
  next: OverviewEntry.nullable(),
});
export type Episodes = z.infer<typeof Episodes>;

/**
 * The neighbours of `doc` (the item `itemId`, first published in `locale` at `firstPublishedAt`)
 * in its section; null when it shows none: not a Video/audio article or not in a section.
 */
export async function episodeNeighbours(
  ctx: TransactionContext,
  doc: ContentDocument,
  itemId: string,
  locale: string,
  firstPublishedAt: Date
): Promise<Episodes | null> {
  if (doc.type !== 'article' || articleProfile(doc) !== 'media' || !doc.sectionId) return null;
  const sectionId = doc.sectionId;
  const side = async (side: 'older' | 'newer') =>
    (
      await ctx.content.publishedCards(
        {
          locale,
          type: 'article',
          sectionId,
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
