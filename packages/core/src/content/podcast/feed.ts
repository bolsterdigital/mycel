// The feed of a podcast as every front reads it (ADR 046 rule 8): the show and its episodes in one
// locale, without an address of a page or a file, because the site owns its paths.
//
// Rejected: the feed's XML here (MCP and the read route want the values) and the state of the
// podcast's own settings, which is `content.podcast.get` and for an editor only.
import { z } from 'zod';
import { Locale, pickAny } from '../../i18n/locale.js';
import { notFound } from '../../errors.js';
import type { TransactionContext } from '../../ports.js';
import { defineUseCase } from '../../registry.js';
import type { ReaderAccess } from '../access/model.js';
import { effectiveOf } from '../header/effective.js';
import { Slug } from '../model.js';
import { publishedAuthors } from '../public.js';
import { podcastCover } from './cover.js';
import { podcastEpisodes } from './episodes.js';
import { episodePosition } from './link.js';
import { PodcastCategory, PodcastFormat, type Podcast } from './model.js';
import '../ports.js';

const PodcastFeed = z.object({
  title: z.string(),
  description: z.string(),
  /** Who makes the show; null: the site itself. */
  maker: z.string().nullable(),
  /** The fingerprint in the cover's address; null without a drawn cover. */
  cover: z.string().nullable(),
  category: PodcastCategory,
  explicit: z.boolean(),
  format: PodcastFormat,
  support: z.object({ url: z.string(), label: z.string() }).nullable(),
  episodes: z.array(
    z.object({
      itemId: z.string().guid(),
      slug: Slug,
      /** Stays the same whatever changes about the article or its files. */
      guid: z.string(),
      title: z.string(),
      summary: z.string().nullable(),
      /** First publication in this locale. */
      date: z.string().datetime({ offset: true }),
      bytes: z.number().int().positive(),
      seconds: z.number().int().nonnegative(),
      authors: z.array(
        z.object({
          name: z.string(),
          /** The person's public page, when there is one. */
          slug: Slug.nullable(),
        })
      ),
      /** Who made the recording, as its credit says; null for an uploaded file, which has none. */
      maker: z.string().nullable(),
      season: z.number().int().optional(),
      number: z.number().int().optional(),
      transcript: z.boolean(),
      chapters: z.boolean(),
    })
  ),
});

export type PodcastFeed = z.infer<typeof PodcastFeed>;

/** The authors of each article, every person read once per feed. */
function authorsOnce(ctx: TransactionContext) {
  const known = new Map<string, { name: string; slug: string | null }[]>();
  return async (ids: readonly string[]) => {
    const found = [];
    for (const id of ids) {
      if (!known.has(id))
        known.set(
          id,
          (await publishedAuthors(ctx, [id], false)).map(({ name, slug, pageEnabled }) => ({
            name,
            slug: pageEnabled ? slug : null,
          }))
        );
      found.push(...known.get(id)!);
    }
    return found;
  };
}

/**
 * The feed of a podcast in one locale, for everybody or with what `reader` may hear, and the
 * articles in it that are not public. Null while the podcast is off.
 */
export async function readFeed(
  ctx: TransactionContext,
  podcast: Podcast | null,
  locale: string,
  reader: ReaderAccess | null = null
): Promise<{ feed: PodcastFeed; restricted: string[] } | null> {
  if (!podcast?.enabled || !podcast.category) return null;
  const images = (await ctx.siteSettings.images()).value;
  const { episodes } = await podcastEpisodes(ctx, podcast, locale, { reader });
  const authorsOf = authorsOnce(ctx);
  const title = pickAny(podcast.title, locale) ?? podcast.slug;
  const listed = [];
  const restricted: string[] = [];
  for (const { row, video, audio, transcript, chapters } of episodes) {
    const doc = row.document;
    if (doc.access.level !== 'public') restricted.push(row.itemId);
    const { title: shown, summary } = effectiveOf(doc, locale, images);
    listed.push({
      itemId: row.itemId,
      slug: row.slug,
      guid: `mycel:${row.itemId}:${locale}`,
      title: shown.text,
      summary: summary.text,
      date: row.firstPublishedAt.toISOString(),
      bytes: audio.bytes,
      seconds: Math.round(audio.durationMs / 1000),
      authors: await authorsOf(doc.type === 'article' ? doc.authorIds : []),
      maker: video?.metadata.maker ?? null,
      ...episodePosition(doc),
      transcript,
      chapters,
    });
  }
  const { support } = podcast;
  const feed = {
    title,
    description: podcast.description?.[locale] ?? title,
    maker: podcast.maker,
    cover: (await podcastCover(ctx, podcast)).file?.fingerprint ?? null,
    category: podcast.category,
    explicit: podcast.explicit,
    format: podcast.format,
    support: support && { url: support.url, label: pickAny(support.label, locale) ?? title },
    episodes: listed,
  };
  return { feed, restricted };
}

export const getPodcastFeed = defineUseCase({
  name: 'content.podcast_feed.get',
  kind: 'query',
  description:
    'Read the feed of a podcast in one locale: the show and its newest public, indexable episodes with ready audio, each with a lasting GUID, the size and length of the audio and whether it has a transcript and chapters. Not found while the podcast is off.',
  requires: 'content:read',
  input: z.object({ podcast: Slug, locale: Locale }).strict(),
  output: PodcastFeed,
  examples: [{ input: { podcast: 'under-water', locale: 'en' } }],
  async handler(ctx, { podcast: slug, locale }) {
    const read = await readFeed(ctx, await ctx.podcasts.findBySlug(slug), locale);
    if (!read) throw notFound('podcast');
    return read.feed;
  },
});
