// A podcast's own page (ADR 046 rule 7): the show, its episodes newest first and the news about it,
// as the cards every list shows. A restricted episode is a teaser card here and is not in the feed,
// which only carries what everybody may hear. News comes with the first page alone: it stands
// beside the episodes, and an older item is found through the site's own lists.
//
// Rejected: one list with both kinds (a listener looks for the next episode, not for an
// announcement) and the feed as the source of this page, which leaves out teasers and a recording
// that still waits for its audio.
import { z } from 'zod';
import { entitled } from '../../entitlements/guards.js';
import { notFound } from '../../errors.js';
import { Locale, pickAny } from '../../i18n/locale.js';
import type { TransactionContext } from '../../ports.js';
import { defineUseCase } from '../../registry.js';
import { MAX_PAGE_SIZE } from '../../util/page-size.js';
import { SectionLinkKind, Slug } from '../model.js';
import { episodePosition } from './link.js';
import { Podcast } from './model.js';
import type { ContentDocument } from '../model.js';
import type { PublishedCardRow } from '../ports.js';
import { cardEntry, OverviewEntry } from '../published/overview.js';
import { cardRecordings } from '../published/recording.js';
import '../../mailing/ports.js';

/** One row of news beside the episodes. */
const NEWS = 3;

const position = {
  season: z.number().int().optional(),
  number: z.number().int().optional(),
};

/** Where to follow a podcast elsewhere and how to support it, in one locale. */
const Following = {
  links: z.array(
    z.object({
      kind: SectionLinkKind,
      url: z.string().url(),
      label: z.string().nullable(),
    })
  ),
  support: z.object({ url: z.string(), label: z.string().nullable() }).nullable(),
};

function following(podcast: Podcast, locale: string): z.infer<z.ZodObject<typeof Following>> {
  const { support } = podcast;
  return {
    links: podcast.links.map(({ kind, url, label }) => ({
      kind,
      url,
      label: kind === 'other' && label ? (pickAny(label, locale) ?? null) : null,
    })),
    support: support && { url: support.url, label: pickAny(support.label, locale) ?? null },
  };
}

/**
 * The podcast an article belongs to, while that podcast is on (ADR 046 rule 9). An episode is
 * drawn with the show around it (rule 5), so it carries the cover and where to subscribe; news
 * keeps its own layout and only names the show.
 */
export const PublishedPodcast = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('episode'),
    slug: Slug,
    title: z.string(),
    ...position,
    ...Podcast.pick({ imageId: true, imagePlacement: true }).shape,
    ...Following,
  }),
  z.object({ kind: z.literal('news'), slug: Slug, title: z.string() }),
]);

export async function publishedPodcast(
  ctx: TransactionContext,
  doc: ContentDocument,
  locale: string
): Promise<z.infer<typeof PublishedPodcast> | null> {
  if (doc.type !== 'article' || !doc.podcast) return null;
  const podcast = await ctx.podcasts.get(doc.podcast.podcastId);
  if (!podcast?.enabled) return null;
  const show = { slug: podcast.slug, title: pickAny(podcast.title, locale) ?? podcast.slug };
  if (doc.podcast.kind === 'news') return { kind: 'news', ...show };
  const { imageId, imagePlacement } = podcast;
  return {
    kind: 'episode',
    ...show,
    ...episodePosition(doc),
    imageId,
    imagePlacement,
    ...following(podcast, locale),
  };
}

export const getPublicPodcast = defineUseCase({
  name: 'content.public_podcast.get',
  kind: 'query',
  requires: 'content:read',
  description:
    'Read a podcast that is on in one locale: the show, its newest episode cards including teasers, with the first page the latest news about it, and the signup form to follow it by mail while that is on. Its feed is content.podcast_feed.get.',
  input: z.object({
    slug: Slug,
    locale: Locale,
    offset: z.number().int().min(0).max(100_000).default(0),
    limit: z.number().int().min(1).max(MAX_PAGE_SIZE).default(9),
  }),
  output: z.object({
    podcast: Podcast.pick({ slug: true, imageId: true, imagePlacement: true }).extend({
      title: z.string(),
      description: z.string().nullable(),
      maker: z.string().nullable(),
      ...Following,
      /** The signup form whose list hears of new episodes; null while following is off. */
      follow: z.object({ formId: z.string().guid() }).nullable(),
    }),
    locale: Locale,
    episodes: z.array(OverviewEntry.extend(position)),
    news: z.array(OverviewEntry),
    nextOffset: z.number().int().nullable(),
  }),
  resource: { uriTemplate: 'mycel://public-podcast/{slug}/{locale}' },
  examples: [{ input: { slug: 'under-water', locale: 'en' } }],
  async handler(ctx, { slug, locale, offset, limit }) {
    const podcast = await ctx.podcasts.findBySlug(slug);
    if (!podcast?.enabled) throw notFound('podcast');
    const read = (kind: 'episode' | 'news', from: number, count: number) =>
      ctx.content.publishedCards(
        { locale, podcast: { id: podcast.id, kind }, order: 'newest', restricted: true },
        from,
        count
      );
    const rows = await read('episode', offset, limit + 1);
    if (offset > 0 && !rows.length) throw notFound('podcast page');
    const page = rows.slice(0, limit);
    const news = offset ? [] : await read('news', 0, NEWS);
    const images = (await ctx.siteSettings.images()).value;
    const { timeZone } = (await ctx.siteSettings.general()).value;
    const follow = entitled(ctx.principal, 'mailing.enabled')
      ? await ctx.mailFollows.get({ kind: 'podcast', id: podcast.id })
      : null;
    const recordings = await cardRecordings(
      ctx,
      [...page, ...news].map((row) => row.document)
    );
    const card = (row: PublishedCardRow) =>
      cardEntry(row, false, locale, images, timeZone, recordings);
    return {
      podcast: {
        slug,
        title: pickAny(podcast.title, locale) ?? slug,
        description: podcast.description?.[locale] ?? null,
        maker: podcast.maker,
        imageId: podcast.imageId,
        imagePlacement: podcast.imagePlacement,
        ...following(podcast, locale),
        follow: follow?.enabled ? { formId: follow.formId } : null,
      },
      locale,
      episodes: page.map((row) => ({ ...card(row), ...episodePosition(row.document) })),
      news: news.map(card),
      nextOffset: rows.length > limit && offset + limit <= 100_000 ? offset + limit : null,
    };
  },
});

export const listPublicPodcasts = defineUseCase({
  name: 'content.public_podcast.list',
  kind: 'query',
  requires: 'content:read',
  description:
    'List the podcasts that are on, newest first, with title, description and cover in one locale: the page of all podcasts and the sitemap.',
  input: z.object({
    locale: Locale,
    after: z.string().guid().optional(),
    limit: z.number().int().min(1).max(MAX_PAGE_SIZE).default(50),
  }),
  output: z.object({
    podcasts: z.array(
      Podcast.pick({ slug: true, imageId: true, imagePlacement: true }).extend({
        title: z.string(),
        description: z.string().nullable(),
      })
    ),
    /** The last podcast looked at; a page can hold fewer rows, because drafts are left out. */
    next: z.string().guid().nullable(),
  }),
  examples: [{ input: { locale: 'en' } }],
  async handler(ctx, { locale, after, limit }) {
    const page = await ctx.podcasts.list(after ?? null, limit);
    return {
      podcasts: page.rows
        .filter((podcast) => podcast.enabled)
        .map(({ slug, title, description, imageId, imagePlacement }) => ({
          slug,
          title: pickAny(title, locale) ?? slug,
          description: description?.[locale] ?? null,
          imageId,
          imagePlacement,
        })),
      next: page.next,
    };
  },
});
