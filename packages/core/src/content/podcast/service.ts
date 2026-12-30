// The podcasts of a site as use cases (ADR 046 rule 1). A draft is an editor's (`content:write`).
// Switching one on publishes files that listeners keep, so `publish` and `unpublish` ask for
// `content:publish`, and so does every change to a podcast that is on: there is no draft beside
// the live one. Every write is on the `updatedAt` the caller read (ADR 027 rule 5).
//
// What is still missing never refuses the switch, except the category, without which no directory
// takes the feed: a cover can be replaced or a description emptied later too, and the feed then
// leaves that field out. `get` says what is missing, next to the switch.
//
// Rejected: `enabled` as a field of `update` (saving a title could publish), and the addresses of
// files in an answer (the site owns its paths; `itemId` and the locale name a file).
import { z } from 'zod';
import { Locale } from '../../i18n/locale.js';
import { notFound, UseCaseError } from '../../errors.js';
import type { TransactionContext } from '../../ports.js';
import { can } from '../../principal.js';
import { defineUseCase } from '../../registry.js';
import { exampleId } from '../../util/ids.js';
import { MAX_PAGE_SIZE } from '../../util/page-size.js';
import {
  assertFreeSlug,
  BaseUpdatedAt,
  recordCover,
  slugTaken,
  updateEntity,
  withCoverAndLinks,
} from '../entities.js';
import { Slug } from '../model.js';
import { DEFAULT_PAGE_SIZE } from '../service.js';
import { planPodcastCover, podcastCover } from './cover.js';
import { podcastEpisodes } from './episodes.js';
import { Podcast, PodcastInput } from './model.js';
import '../ports.js';

const PodcastId = z.string().guid();
const WHAT = 'a podcast';

function assertMayChange(ctx: TransactionContext, { enabled }: Podcast): void {
  if (enabled && !can(ctx.principal, 'content:publish'))
    throw new UseCaseError('forbidden', 'a podcast that is on needs content:publish', [
      { path: 'podcastId', message: 'content.podcast.on-needs-publish' },
    ]);
}

function assertComplete({ enabled, category }: Podcast): void {
  if (enabled && !category)
    throw new UseCaseError('invalid_input', 'a podcast that is on needs a category', [
      { path: 'category', message: 'content.podcast.category-required' },
    ]);
}

export const createPodcast = defineUseCase({
  name: 'content.podcast.create',
  kind: 'command',
  description:
    'Create a podcast as a draft: no page and no feed until content.podcast.publish. Articles join it through their own document.',
  requires: 'content:write',
  consumes: null,
  input: PodcastInput.extend({ slug: Slug }),
  output: Podcast,
  examples: [
    {
      input: {
        slug: 'under-water',
        title: { nl: 'Onder water', en: 'Under water' },
        category: 'Science',
        support: { url: 'https://example.org/steun', label: { nl: 'Steun ons' } },
      },
    },
  ],
  async handler(ctx, { slug, ...fields }) {
    await assertFreeSlug(ctx.podcasts, slug, WHAT);
    const now = ctx.clock.now().toISOString();
    const podcast: Podcast = {
      ...withCoverAndLinks(fields),
      id: ctx.ids.next(),
      slug,
      enabled: false,
      enabledAt: null,
      createdAt: now,
      updatedAt: now,
    };
    await ctx.media.lock();
    await recordCover(ctx, 'podcast', podcast);
    if (!(await ctx.podcasts.insert(podcast))) throw slugTaken(WHAT, slug);
    return podcast;
  },
});

export const updatePodcast = defineUseCase({
  name: 'content.podcast.update',
  kind: 'command',
  description:
    'Replace the fields of a podcast. Omit cover and links to retain them, send null to clear a cover or crop and [] to clear links. The slug can change until the podcast is first published. A podcast that is on changes at once and needs content:publish. baseUpdatedAt is the updatedAt you read.',
  requires: 'content:write',
  input: PodcastInput.extend({
    podcastId: PodcastId,
    baseUpdatedAt: BaseUpdatedAt,
    slug: Slug.optional(),
  }),
  output: Podcast,
  examples: [
    {
      input: {
        podcastId: exampleId(1),
        baseUpdatedAt: '2026-11-01T09:00:00.000Z',
        title: { nl: 'Onder water' },
        category: 'Science',
      },
    },
  ],
  async handler(ctx, { podcastId, baseUpdatedAt, slug, ...fields }) {
    await ctx.media.lock();
    const podcast = await updateEntity(
      ctx,
      ctx.podcasts,
      'podcast',
      podcastId,
      baseUpdatedAt,
      async (current, updatedAt) => {
        assertMayChange(ctx, current);
        const moved = slug !== undefined && slug !== current.slug;
        if (moved && current.enabledAt)
          throw new UseCaseError('invalid_input', 'the slug of a published podcast is fixed', [
            { path: 'slug', message: 'content.podcast.slug-fixed' },
          ]);
        if (moved) await assertFreeSlug(ctx.podcasts, slug, WHAT);
        const next: Podcast = {
          ...withCoverAndLinks(fields, current),
          id: current.id,
          slug: slug ?? current.slug,
          enabled: current.enabled,
          enabledAt: current.enabledAt,
          createdAt: current.createdAt,
          updatedAt,
        };
        assertComplete(next);
        await recordCover(ctx, 'podcast', next);
        return next;
      }
    );
    await planPodcastCover(ctx, podcast);
    return podcast;
  },
});

const switchInput = z.object({ podcastId: PodcastId, baseUpdatedAt: BaseUpdatedAt });
const switchExample = {
  input: { podcastId: exampleId(1), baseUpdatedAt: '2026-11-01T09:00:00.000Z' },
};

async function setEnabled(
  ctx: TransactionContext,
  { podcastId, baseUpdatedAt }: z.infer<typeof switchInput>,
  enabled: boolean
): Promise<Podcast> {
  const podcast = await updateEntity(
    ctx,
    ctx.podcasts,
    'podcast',
    podcastId,
    baseUpdatedAt,
    (current, updatedAt) => {
      const enabledAt = current.enabledAt ?? (enabled ? updatedAt : null);
      const next = { ...current, enabled, enabledAt, updatedAt };
      assertComplete(next);
      return next;
    }
  );
  await planPodcastCover(ctx, podcast);
  return podcast;
}

export const publishPodcast = defineUseCase({
  name: 'content.podcast.publish',
  kind: 'command',
  description:
    'Switch a podcast on: its page and feed open, and podcast apps can download and keep the audio of every public episode. Needs a category, and fixes the slug for good.',
  requires: 'content:publish',
  effect: 'publish',
  input: switchInput,
  output: Podcast,
  examples: [switchExample],
  handler: (ctx, input) => setEnabled(ctx, input, true),
});

export const unpublishPodcast = defineUseCase({
  name: 'content.podcast.unpublish',
  kind: 'command',
  description:
    'Switch a podcast off: its page, feed and files close at the next request. Its articles stay online, and what an app downloaded stays there.',
  requires: 'content:publish',
  effect: 'publish',
  input: switchInput,
  output: Podcast,
  examples: [switchExample],
  handler: (ctx, input) => setEnabled(ctx, input, false),
});

export const deletePodcast = defineUseCase({
  name: 'content.podcast.delete',
  kind: 'command',
  description:
    'Delete a podcast that no article names, the trash included. Refused with conflict while one does; one that is on needs content:publish.',
  requires: 'content:write',
  input: z.object({ podcastId: PodcastId }),
  output: z.object({ podcastId: PodcastId }),
  examples: [{ input: { podcastId: exampleId(1) } }],
  async handler(ctx, { podcastId }) {
    // The lock a save with a podcast takes (`referenceIssues`): whichever commits second sees the
    // other.
    await ctx.media.lock();
    const podcast = await ctx.podcasts.get(podcastId);
    if (!podcast) throw notFound('podcast');
    assertMayChange(ctx, podcast);
    if (await ctx.podcasts.named(podcastId))
      throw new UseCaseError('conflict', 'an article still belongs to this podcast', [
        { path: 'podcastId', message: 'content.podcast.in-use' },
      ]);
    await ctx.podcasts.remove(podcastId);
    await ctx.media.replaceUsages(`podcast:${podcastId}`, []);
    await planPodcastCover(ctx, podcast);
    return { podcastId };
  },
});

export const getPodcast = defineUseCase({
  name: 'content.podcast.get',
  kind: 'query',
  description:
    'Get a podcast and what its feed has in one locale: the state of the cover, whether there is a description, how many episodes it carries and how many recordings still wait for their audio.',
  requires: 'content:read',
  input: z.object({ podcastId: PodcastId, locale: Locale }),
  output: z.object({
    podcast: Podcast,
    feed: z.object({
      cover: z.enum(['ready', 'pending', 'missing', 'unavailable', 'too-small']),
      description: z.boolean(),
      episodes: z.number().int().nonnegative(),
      waiting: z.number().int().nonnegative(),
    }),
  }),
  examples: [{ input: { podcastId: exampleId(1), locale: 'nl' } }],
  async handler(ctx, { podcastId, locale }) {
    const podcast = await ctx.podcasts.get(podcastId);
    if (!podcast) throw notFound('podcast');
    const { episodes, waiting } = await podcastEpisodes(ctx, podcast, locale);
    return {
      podcast,
      feed: {
        cover: (await podcastCover(ctx, podcast)).state,
        description: !!podcast.description?.[locale],
        episodes: episodes.length,
        waiting,
      },
    };
  },
});

export const listPodcasts = defineUseCase({
  name: 'content.podcast.list',
  kind: 'query',
  description: 'List podcasts newest first, drafts included, a page at a time.',
  requires: 'content:read',
  input: z.object({
    after: z.string().guid().optional(),
    limit: z.number().int().min(1).max(MAX_PAGE_SIZE).optional(),
  }),
  output: z.object({ podcasts: z.array(Podcast), next: z.string().guid().nullable() }),
  examples: [{ input: {} }],
  async handler(ctx, { after, limit }) {
    const page = await ctx.podcasts.list(after ?? null, limit ?? DEFAULT_PAGE_SIZE);
    return { podcasts: page.rows, next: page.next };
  },
});
