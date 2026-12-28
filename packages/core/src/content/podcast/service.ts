// The podcast of a section as use cases: the editor's switch with what is still missing, and the
// feed as every front reads it (ADR 040). Switching a podcast on publishes files that listeners
// keep, so it needs `content:publish` and stands apart from `content.section.update`, which an
// editor without that capability uses and which leaves these settings as they are. Both write the
// section on the `updatedAt` the caller read (ADR 027 rule 5).
//
// What is missing never refuses the switch: a cover can be replaced or a description emptied later
// too, and the feed then leaves that field out. The editor reads it next to the switch.
//
// Rejected: the switch inside the section's form (saving a title would publish), and the addresses
// of the files in the answer (the site owns its paths; `itemId` and the locale name a file).
import { z } from 'zod';
import { pickAny, Locale } from '../../i18n/locale.js';
import { notFound } from '../../errors.js';
import type { TransactionContext } from '../../ports.js';
import { defineUseCase } from '../../registry.js';
import { exampleId } from '../../util/ids.js';
import { BaseUpdatedAt, updateEntity } from '../entities.js';
import { effectiveOf } from '../header/effective.js';
import { Slug, type Section } from '../model.js';
import { publishedAuthors, sectionName } from '../public.js';
import { planPodcastCover, podcastCover } from './cover.js';
import { podcastEpisodes } from './episodes.js';
import { PodcastCategory, PodcastInput, SectionPodcast } from './model.js';
import '../../theme/ports.js';

const OFF: SectionPodcast = { enabled: false, category: null, explicit: false, support: null };

const PodcastView = z.object({
  sectionId: z.string().guid(),
  slug: Slug,
  /** The section's `updatedAt`: the base of the next update. */
  updatedAt: z.string().datetime({ offset: true }),
  podcast: SectionPodcast,
});
const view = (section: Section) => ({
  sectionId: section.id,
  slug: section.slug,
  updatedAt: section.updatedAt,
  podcast: section.podcast ?? OFF,
});

export const updatePodcast = defineUseCase({
  name: 'content.podcast.update',
  kind: 'command',
  description:
    "Switch the podcast feed of a section on or off and set its category, explicit mark and support link. While it is on, the audio of every public episode with a recording can be downloaded and kept by podcast apps. A feed that is on needs a category. baseUpdatedAt is the section's updatedAt you read.",
  requires: 'content:publish',
  effect: 'publish',
  input: z.object({
    sectionId: z.string().guid(),
    baseUpdatedAt: BaseUpdatedAt,
    podcast: PodcastInput,
  }),
  output: PodcastView,
  examples: [
    {
      input: {
        sectionId: exampleId(1),
        baseUpdatedAt: '2026-11-01T09:00:00.000Z',
        podcast: {
          enabled: true,
          category: 'News',
          support: { url: 'https://example.org/steun', label: { nl: 'Steun ons' } },
        },
      },
    },
  ],
  async handler(ctx, { sectionId, baseUpdatedAt, podcast }) {
    const section = await updateEntity(
      ctx,
      ctx.sections,
      'section',
      sectionId,
      baseUpdatedAt,
      (current, updatedAt) => ({ ...current, podcast, updatedAt })
    );
    await planPodcastCover(ctx, section);
    return view(section);
  },
});

export const getPodcast = defineUseCase({
  name: 'content.podcast.get',
  kind: 'query',
  description:
    'Read the podcast settings of a section and what its feed has in one locale: the state of the cover, whether there is a description, how many episodes it carries and how many recordings still wait for their audio.',
  requires: 'content:read',
  input: z.object({ sectionId: z.string().guid(), locale: Locale }),
  output: PodcastView.extend({
    feed: z.object({
      cover: z.enum(['ready', 'pending', 'missing', 'unavailable', 'too-small']),
      description: z.boolean(),
      episodes: z.number().int().nonnegative(),
      waiting: z.number().int().nonnegative(),
    }),
  }),
  examples: [{ input: { sectionId: exampleId(1), locale: 'nl' } }],
  async handler(ctx, { sectionId, locale }) {
    const section = await ctx.sections.get(sectionId);
    if (!section) throw notFound('section');
    const { episodes, waiting } = await podcastEpisodes(ctx, section, locale);
    return {
      ...view(section),
      feed: {
        cover: (await podcastCover(ctx, section)).state,
        description: !!section.description?.[locale],
        episodes: episodes.length,
        waiting,
      },
    };
  },
});

const PodcastFeed = z.object({
  title: z.string(),
  description: z.string(),
  /** Names the square cover; null while the section has none that a podcast client takes. */
  cover: z.string().nullable(),
  category: PodcastCategory,
  explicit: z.boolean(),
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
      /** Who made the recording, as its credit says. */
      maker: z.string(),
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

export const getPodcastFeed = defineUseCase({
  name: 'content.podcast_feed.get',
  kind: 'query',
  description:
    'Read the podcast feed of a section in one locale: the show and its newest public, indexable episodes with ready audio, each with a lasting GUID, the size and length of the audio and whether it has a transcript and chapters. Not found while the podcast is off.',
  requires: 'content:read',
  input: z.object({ section: Slug, locale: Locale }).strict(),
  output: PodcastFeed,
  examples: [{ input: { section: 'city', locale: 'en' } }],
  async handler(ctx, { section: slug, locale }) {
    const section = await ctx.sections.findBySlug(slug);
    const podcast = section?.podcast;
    if (!section || !podcast?.enabled || !podcast.category) throw notFound('podcast');
    const images = (await ctx.siteSettings.images()).value;
    const { episodes } = await podcastEpisodes(ctx, section, locale);
    const authorsOf = authorsOnce(ctx);
    const title = sectionName(section, locale);
    const listed = [];
    for (const { row, video, audio, transcript, chapters } of episodes) {
      const doc = row.document;
      const { title: shown, summary } = effectiveOf(doc, locale, images);
      listed.push({
        itemId: row.itemId,
        slug: row.slug,
        guid: `mycel:${row.itemId}:${locale}`,
        title: shown.text,
        summary: summary.text,
        date: row.firstPublishedAt.toISOString(),
        bytes: audio.bytes!,
        seconds: Math.round(audio.durationMs! / 1000),
        authors: await authorsOf(doc.type === 'article' ? doc.authorIds : []),
        maker: video.metadata.maker,
        transcript,
        chapters,
      });
    }
    const { support } = podcast;
    return {
      title,
      description: section.description?.[locale] ?? title,
      cover: (await podcastCover(ctx, section)).file?.fingerprint ?? null,
      category: podcast.category,
      explicit: podcast.explicit,
      support: support && { url: support.url, label: pickAny(support.label, locale) ?? title },
      episodes: listed,
    };
  },
});
