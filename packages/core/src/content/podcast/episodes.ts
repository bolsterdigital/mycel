// What a podcast publishes, decided in one place (ADR 046 rule 7): the feed lists an episode and a
// file of that episode is served by the same checks, on the same current state. So an address a
// listener kept closes in the request after the article is withdrawn, restricted, taken out of the
// podcast or marked `noindex`, the podcast is switched off, or the recording is trashed or replaced.
//
// The feed lists the public, indexable articles that join the podcast as an episode and whose
// recording has ready audio: the MP3 uploaded for the episode, or else that of the video on top
// (`mediaRecording`, the one the watch page shows). An episode with a file of its own never falls
// back to the video. The transcript and the chapters are the published tracks in the episode's
// locale, and follow the site's playback policy too (ADR 039 rule 4): a site that switched its
// video off publishes no words from it either. They keep the video's time, so an uploaded file,
// which may be cut differently, goes without (ADR 046 rule 4).
//
// The same checks serve the personal feed of a supporter (`personal.ts`, ADR 048): then the reader's
// access stands where the public feed asks for a public article, and nothing else differs.
//
// Rejected: trusting an address because the feed once named it, and a signature in the address
// (it expires in the subscriber's library, ADR 040).
import { chapterList, type Chapter } from '../../media/transcript.js';
import { playableUpload, sitePlaysVideo } from '../../media/video-playback.js';
import { readyAudio, videoAudioKey } from '../../media/video-audio.js';
import type { VideoRecord } from '../../media/video-model.js';
import { pickAny } from '../../i18n/locale.js';
import type { TransactionContext } from '../../ports.js';
import { mediaRecording } from '../header/article-profile.js';
import { statusOf } from '../lifecycle.js';
import { hasAccess, type ReaderAccess } from '../access/model.js';
import type { Access, ContentDocument } from '../model.js';
import type { PublishedCardRow } from '../ports.js';
import { projectDocument } from '../public.js';
import { indexable } from '../published/feed.js';
import { podcastCover } from './cover.js';
import { episodeAudioVersion, type EpisodeAudio } from './episode-audio.js';
import type { Podcast } from './model.js';

/** Most episodes one feed carries; a podcast app keeps the older ones it has seen. */
export const PODCAST_FEED_MAX = 300;
/** Articles read per step while the feed fills up. */
const STEP = 100;

/** What an episode sounds like now, wherever the bytes are. */
interface EpisodeSound {
  bytes: number;
  durationMs: number;
  file: PodcastFile;
}

/** `audio` is null while the recording waits for it; `video` for a file of the episode's own. */
interface EpisodeRecording {
  video: VideoRecord | null;
  audio: EpisodeSound | null;
}

/**
 * The recording a published document puts in a podcast, or null when it may not or has none.
 * Without a reader only a public article has one.
 */
async function podcastRecording(
  ctx: TransactionContext,
  doc: ContentDocument,
  locale: string,
  reader: ReaderAccess | null
): Promise<EpisodeRecording | null> {
  if (doc.type !== 'article' || doc.podcast?.kind !== 'episode') return null;
  if (!hasAccess(reader, doc, ctx.clock.now()) || !indexable(doc)) return null;
  if (doc.podcast.audioId) {
    const own = await ctx.episodeAudio.get(doc.podcast.audioId);
    if (!own || own.durationMs === null) return { video: null, audio: null };
    const { bytes, durationMs } = own;
    const file = { kind: 'parts', file: own, version: await episodeAudioVersion(own) } as const;
    return { video: null, audio: { bytes, durationMs, file } };
  }
  // The blocks this locale is served: a recording the page does not show is not the episode.
  const block = mediaRecording({ ...doc, blocks: projectDocument(doc, locale).blocks });
  const video = block && (await ctx.videos.get(block.props.videoId));
  if (!video || video.trashedAt) return null;
  const made = await readyAudio(ctx, video);
  return {
    video,
    audio: made && {
      bytes: made.bytes!,
      durationMs: made.durationMs!,
      file: {
        kind: 'blob',
        key: videoAudioKey(ctx.principal.tenantId, video.id, made.fileId!),
        version: made.sha256!,
      },
    },
  };
}

/** The published tracks of a recording in one locale; none while the site plays no video. */
async function companions(
  ctx: TransactionContext,
  video: VideoRecord | null,
  locale: string,
  plays: boolean
): Promise<{ transcript: string | null; chapters: Chapter[] | null }> {
  if (!video || !plays || !(await playableUpload(ctx, video)))
    return { transcript: null, chapters: null };
  const chapters = chapterList(video.publishedChapters?.[locale] ?? '');
  return {
    transcript: video.publishedTracks[locale] || null,
    chapters: chapters.length ? chapters : null,
  };
}

export interface PodcastEpisode {
  row: PublishedCardRow;
  video: VideoRecord | null;
  audio: EpisodeSound;
  transcript: boolean;
  chapters: boolean;
}

export interface EpisodeSelection {
  limit?: number;
  /** Whose access counts beside the public episodes; none for the public feed. */
  reader?: ReaderAccess | null;
  /** Only episodes with one of these levels of access. */
  levels?: readonly Access['level'][];
}

/**
 * The newest episodes of a podcast in one locale, by first publication and then item id, and how
 * many recordings before the last of them still wait for their audio.
 */
export async function podcastEpisodes(
  ctx: TransactionContext,
  podcast: Podcast,
  locale: string,
  { limit = PODCAST_FEED_MAX, reader = null, levels }: EpisodeSelection = {}
): Promise<{ episodes: PodcastEpisode[]; waiting: number }> {
  const plays = await sitePlaysVideo(ctx);
  const episodes: PodcastEpisode[] = [];
  let waiting = 0;
  for (let offset = 0; ; offset += STEP) {
    const rows = await ctx.content.publishedCards(
      {
        locale,
        podcast: { id: podcast.id, kind: 'episode' },
        order: 'newest',
        restricted: !!reader,
      },
      offset,
      STEP
    );
    for (const row of rows) {
      if (levels && !levels.includes(row.document.access.level)) continue;
      const recording = await podcastRecording(ctx, row.document, locale, reader);
      if (!recording) continue;
      const { video, audio } = recording;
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

/**
 * A file as the route sends it: bytes in the private store, in one blob or in the parts of an
 * uploaded episode (`episodeAudioBlob`), or text that is made here.
 */
export type PodcastFile =
  | { kind: 'blob'; key: string; version: string }
  | { kind: 'parts'; file: EpisodeAudio; version: string }
  | { kind: 'text'; body: string };

/** The article a site publishes in a locale now, or null: what every check here starts from. */
export async function publishedArticle(
  ctx: TransactionContext,
  itemId: string,
  locale: string
): Promise<Extract<ContentDocument, { type: 'article' }> | null> {
  const item = await ctx.content.get(itemId);
  if (item?.type !== 'article') return null;
  const state = item.publication.find((s) => s.locale === locale);
  if (!state || statusOf(state) !== 'published') return null;
  const doc = (await ctx.content.revision(item.id, state.publishedRevisionId!))?.document;
  return doc?.type === 'article' ? doc : null;
}

/** Whose personal feed is asked for a file, and of which podcast (ADR 048). */
export interface Listener {
  reader: ReaderAccess;
  podcastId: string;
}

/** The recording a published document has in the feed of its podcast now, or null without one. */
async function inFeed(
  ctx: TransactionContext,
  doc: ContentDocument,
  locale: string,
  listener: Listener | null = null
) {
  if (doc.type !== 'article' || !doc.podcast) return null;
  const podcast = await ctx.podcasts.get(doc.podcast.podcastId);
  if (!podcast?.enabled || (listener && listener.podcastId !== podcast.id)) return null;
  const recording = await podcastRecording(ctx, doc, locale, listener?.reader ?? null);
  return recording?.audio ? { podcast, video: recording.video, audio: recording.audio } : null;
}

/**
 * The size and length of the audio the feed names for a published document in a locale, or null
 * when it names none now: what the metadata of the article may point at (ADR 046, amendment).
 */
export async function feedAudio(
  ctx: TransactionContext,
  doc: ContentDocument,
  locale: string
): Promise<{ bytes: number; seconds: number } | null> {
  const found = await inFeed(ctx, doc, locale);
  return found && { bytes: found.audio.bytes, seconds: Math.round(found.audio.durationMs / 1000) };
}

/** What the small player on another site shows around the feed's audio of an episode. */
interface EpisodeEmbed {
  slug: string;
  title: string;
  seconds: number;
  /** The podcast, with the fingerprint of its square cover once that is drawn. */
  show: { slug: string; title: string; cover: string | null };
}

/**
 * The player of an episode for other sites, or null unless the feed names its audio now (ADR 046,
 * second amendment). It plays the feed's own file, so there is no grant here that could outlive a
 * withdrawal, and nothing about an episode that others may not have.
 */
export async function episodeEmbed(
  ctx: TransactionContext,
  { itemId, locale }: { itemId: string; locale: string }
): Promise<EpisodeEmbed | null> {
  const doc = await publishedArticle(ctx, itemId, locale);
  const found = doc && (await inFeed(ctx, doc, locale));
  const slug = found && (await ctx.content.get(itemId))?.slug;
  if (!found || !slug) return null;
  const { podcast, audio } = found;
  return {
    slug,
    title: doc.title[locale] ?? '',
    seconds: Math.round(audio.durationMs / 1000),
    show: {
      slug: podcast.slug,
      title: pickAny(podcast.title, locale) ?? podcast.slug,
      cover: (await podcastCover(ctx, podcast)).file?.fingerprint ?? null,
    },
  };
}

/**
 * One file of an episode in a locale, or null unless the feed would name it now: the public one, or
 * the personal one of `listener`.
 */
export async function podcastFile(
  ctx: TransactionContext,
  target: { itemId: string; locale: string; file: PodcastFileName },
  listener: Listener | null = null
): Promise<PodcastFile | null> {
  const { itemId, locale, file } = target;
  const doc = await publishedArticle(ctx, itemId, locale);
  const found = doc && (await inFeed(ctx, doc, locale, listener));
  if (!found) return null;
  const { video, audio } = found;
  if (file === 'episode.mp3') return audio.file;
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
