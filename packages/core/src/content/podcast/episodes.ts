// What a podcast publishes, decided in one place (ADR 046 rule 7): the feed lists an episode and a
// file of that episode is served by the same checks, on the same current state. So an address a
// listener kept closes in the request after the article is withdrawn, restricted, taken out of the
// podcast or marked `noindex`, the podcast is switched off, or the recording is trashed.
//
// The feed lists the public, indexable articles that join the podcast as an episode and whose
// recording on top (`mediaRecording`, the one the watch page shows) has ready audio. The transcript and the
// chapters are the published tracks in the episode's locale, and follow the site's playback policy
// too (ADR 039 rule 4): a site that switched its video off publishes no words from it either.
//
// Rejected: trusting an address because the feed once named it, and a signature in the address
// (it expires in the subscriber's library, ADR 040).
import { chapterList, type Chapter } from '../../media/transcript.js';
import { playableUpload, sitePlaysVideo } from '../../media/video-playback.js';
import { readyAudio, videoAudioKey } from '../../media/video-audio.js';
import type { VideoAudio } from '../../media/ports.js';
import type { VideoRecord } from '../../media/video-model.js';
import type { TransactionContext } from '../../ports.js';
import { mediaRecording } from '../header/article-profile.js';
import { statusOf } from '../lifecycle.js';
import type { ContentDocument } from '../model.js';
import type { PublishedCardRow } from '../ports.js';
import { projectDocument } from '../public.js';
import { indexable } from '../published/feed.js';
import { podcastCover } from './cover.js';
import type { Podcast } from './model.js';

/** Most episodes one feed carries; a podcast app keeps the older ones it has seen. */
export const PODCAST_FEED_MAX = 300;
/** Articles read per step while the feed fills up. */
const STEP = 100;

/** The recording a published document puts in a podcast, or null when it may not or has none. */
async function podcastRecording(
  ctx: TransactionContext,
  doc: ContentDocument,
  locale: string
): Promise<VideoRecord | null> {
  if (doc.type !== 'article' || doc.podcast?.kind !== 'episode') return null;
  if (doc.access.level !== 'public' || !indexable(doc)) return null;
  // The blocks this locale is served: a recording the page does not show is not the episode.
  const block = mediaRecording({ ...doc, blocks: projectDocument(doc, locale).blocks });
  const video = block && (await ctx.videos.get(block.props.videoId));
  return video && !video.trashedAt ? video : null;
}

/** The published tracks of a recording in one locale; none while the site plays no video. */
async function companions(
  ctx: TransactionContext,
  video: VideoRecord,
  locale: string,
  plays: boolean
): Promise<{ transcript: string | null; chapters: Chapter[] | null }> {
  if (!plays || !(await playableUpload(ctx, video))) return { transcript: null, chapters: null };
  const chapters = chapterList(video.publishedChapters?.[locale] ?? '');
  return {
    transcript: video.publishedTracks[locale] || null,
    chapters: chapters.length ? chapters : null,
  };
}

export interface PodcastEpisode {
  row: PublishedCardRow;
  video: VideoRecord;
  audio: VideoAudio;
  transcript: boolean;
  chapters: boolean;
}

/**
 * The newest episodes of a podcast in one locale, by first publication and then item id, and how
 * many recordings before the last of them still wait for their audio.
 */
export async function podcastEpisodes(
  ctx: TransactionContext,
  podcast: Podcast,
  locale: string,
  limit: number = PODCAST_FEED_MAX
): Promise<{ episodes: PodcastEpisode[]; waiting: number }> {
  const plays = await sitePlaysVideo(ctx);
  const episodes: PodcastEpisode[] = [];
  let waiting = 0;
  for (let offset = 0; ; offset += STEP) {
    const rows = await ctx.content.publishedCards(
      { locale, podcast: { id: podcast.id, kind: 'episode' }, order: 'newest' },
      offset,
      STEP
    );
    for (const row of rows) {
      const video = await podcastRecording(ctx, row.document, locale);
      if (!video) continue;
      const audio = await readyAudio(ctx, video);
      if (!audio) {
        waiting++;
        continue;
      }
      const { transcript, chapters } = await companions(ctx, video, locale, plays);
      episodes.push({ row, video, audio, transcript: !!transcript, chapters: !!chapters });
      if (episodes.length === limit) return { episodes, waiting };
    }
    if (!rows.length) return { episodes, waiting };
  }
}

export const PODCAST_FILES = ['episode.mp3', 'transcript.vtt', 'chapters.json'] as const;
export type PodcastFileName = (typeof PODCAST_FILES)[number];

/** A file as the route sends it: bytes in the private store, or text that is made here. */
export type PodcastFile =
  { kind: 'blob'; key: string; version: string } | { kind: 'text'; body: string };

/** One file of an episode in a locale, or null unless the feed would name it now. */
export async function podcastFile(
  ctx: TransactionContext,
  target: { itemId: string; locale: string; file: PodcastFileName }
): Promise<PodcastFile | null> {
  const { itemId, locale, file } = target;
  const item = await ctx.content.get(itemId);
  if (item?.type !== 'article') return null;
  const state = item.publication.find((s) => s.locale === locale);
  if (!state || statusOf(state) !== 'published') return null;
  const doc = (await ctx.content.revision(item.id, state.publishedRevisionId!))?.document;
  if (doc?.type !== 'article' || !doc.podcast) return null;
  if (!(await ctx.podcasts.get(doc.podcast.podcastId))?.enabled) return null;
  const video = await podcastRecording(ctx, doc, locale);
  const audio = video && (await readyAudio(ctx, video));
  if (!audio) return null;
  if (file === 'episode.mp3')
    return {
      kind: 'blob',
      key: videoAudioKey(ctx.principal.tenantId, video.id, audio.fileId!),
      version: audio.sha256!,
    };
  const { transcript, chapters } = await companions(ctx, video, locale, await sitePlaysVideo(ctx));
  if (file === 'transcript.vtt') return transcript ? { kind: 'text', body: transcript } : null;
  if (!chapters) return null;
  const listed = chapters.map(({ start, end, title }) => ({
    startTime: start,
    endTime: end,
    title,
  }));
  return { kind: 'text', body: JSON.stringify({ version: '1.2.0', chapters: listed }) };
}

/** The square cover of a podcast by its fingerprint, or null unless the feed would name it now. */
export async function podcastCoverFile(
  ctx: TransactionContext,
  target: { podcast: string; fingerprint: string }
): Promise<PodcastFile | null> {
  const podcast = await ctx.podcasts.findBySlug(target.podcast);
  if (!podcast?.enabled) return null;
  const { file } = await podcastCover(ctx, podcast);
  return file?.fingerprint === target.fingerprint
    ? { kind: 'blob', key: file.key, version: file.fingerprint }
    : null;
}
