// The watch page as the public projection sees it (ADR 039 rule 6, MY-306 step 3 D): an item is
// the watch page of its recording in a locale when the video's record selects it there and the
// served revision is still eligible. Both the selection screen (`media/watch-page.ts`) and the
// published read use `servedReason`, so what an editor is told is selectable and what the page
// tells search cannot disagree. Rejected: storing a flag on the item at selection time, which a
// later publish, restriction or `noindex` would leave stale; and deciding it in the renderer,
// which would put an eligibility rule outside core and out of the JSON read route.
import { z } from 'zod';
import type { TransactionContext } from '../../ports.js';
import { mediaRecording } from '../header/article-profile.js';
import type { ContentDocument } from '../model.js';
import { indexable } from './feed.js';

/**
 * Why a document cannot be the watch page in a locale, in the order the checks run: not
 * published there (or gone), not public, not indexable (`noindex` or canonical elsewhere), or
 * the video is not its recording on top (ADR 025: the media profile's first `video` block).
 */
export const WatchPageReason = z.enum(['unpublished', 'restricted', 'noindex', 'not-on-top']);
export type WatchPageReason = z.infer<typeof WatchPageReason>;

/**
 * Why the published `served` document (its blocks already the ones the reader of the locale is
 * served) cannot be the watch page of `videoId`; null when it can. Publication itself is the
 * caller's check.
 */
export function servedReason(served: ContentDocument, videoId: string): WatchPageReason | null {
  if (served.access.level !== 'public') return 'restricted';
  if (!indexable(served)) return 'noindex';
  return mediaRecording(served)?.props.videoId === videoId ? null : 'not-on-top';
}

/** The item is the selected, eligible watch page of the recording it carries on top. */
export const PublishedWatchPage = z
  .object({
    videoId: z.string().guid(),
    /** The recording's block, the one the header shows. */
    blockId: z.string(),
    /** The item's first publication in this locale: when the video became watchable here. */
    uploadDate: z.string(),
  })
  .strict();
export type PublishedWatchPage = z.infer<typeof PublishedWatchPage>;

/** The watch page `itemId` is in `locale`, or undefined when it is not (or not any more). */
export async function watchPageOf(
  ctx: TransactionContext,
  itemId: string,
  served: ContentDocument,
  locale: string,
  firstPublishedAt: Date
): Promise<PublishedWatchPage | undefined> {
  const recording = mediaRecording(served);
  if (!recording) return undefined;
  const video = await ctx.videos.get(recording.props.videoId);
  if (!video || video.trashedAt || video.watchPages?.[locale] !== itemId) return undefined;
  if (servedReason(served, video.id)) return undefined;
  return { videoId: video.id, blockId: recording.id, uploadDate: firstPublishedAt.toISOString() };
}
