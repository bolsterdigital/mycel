// A reader's own feed addresses for the podcasts of the site (ADR 048 rules 1, 3 and 11): which they
// can have, making or renewing one, and ending one. The supporter is the one of the session, as in
// `account.ts`; no input names one, and only the `reader` actor gets here, so nobody in the team can
// read somebody's address. What the feed holds is `content/podcast/personal.ts`.
//
// `create` also renews: the old address ends in the same transaction. It answers with the key that
// goes into the address; the site owns its paths. Rejected: a separate command to renew, which
// would do the same and leave a front to find out which of the two it needs.

import { z } from 'zod';
import { readerOf } from '../content/access/model.js';
import { Slug } from '../content/model.js';
import { feedKey, feedStands, hasExclusive } from '../content/podcast/personal.js';
import { notFound } from '../errors.js';
import { Locale, pickAny } from '../i18n/locale.js';
import { lockedLiveSupporter } from '../mailing/unsubscribe.js';
import type { TransactionContext } from '../ports.js';
import { defineUseCase } from '../registry.js';
import type { SupporterProjection } from '../supporters/model.js';
import { MAX_PAGE_SIZE } from '../util/page-size.js';
import { noSession, ownSession } from './account.js';

const ReaderPodcastFeed = z.object({
  podcast: Slug,
  title: z.string(),
  /** What the address of the feed holds; null while the reader has none. A secret of theirs. */
  key: z.string().nullable(),
});

const OfferedPodcastFeed = ReaderPodcastFeed.extend({
  /** Whether this locale has an exclusive episode for them; a feed can also stand without one. */
  exclusive: z.boolean(),
});

/** The podcasts that are on, all of them: a site has a handful. */
async function podcastsOn(ctx: TransactionContext) {
  const found = [];
  for (let after: string | null = null; ;) {
    const page = await ctx.podcasts.list(after, MAX_PAGE_SIZE);
    found.push(...page.rows.filter((podcast) => podcast.enabled));
    if (!page.next) return found;
    after = page.next;
  }
}

/** The podcasts this supporter can have a feed of: with an episode for them, or a feed that stands. */
async function offered(ctx: TransactionContext, supporter: SupporterProjection, locale: string) {
  const reader = readerOf(supporter);
  if (!reader) return [];
  const feeds = new Map(
    (await ctx.personalFeeds.ofSupporter(supporter.id)).map((f) => [f.podcastId, f])
  );
  const found = [];
  for (const podcast of await podcastsOn(ctx)) {
    const feed = feeds.get(podcast.id) ?? null;
    const exclusive = await hasExclusive(ctx, podcast, locale, reader);
    if (exclusive || (feed && (await feedStands(ctx, podcast, locale, reader))))
      found.push({ podcast, feed, exclusive });
  }
  return found;
}

const example = { note: 'Runs as the reader of a standing session; anyone else is refused.' };

export const listReaderPodcastFeeds = defineUseCase({
  name: 'reader.podcast_feed.list',
  kind: 'query',
  description:
    'List the podcasts of this site that the signed-in reader can follow in a podcast app with the episodes for supporters, each with the key of their personal feed address when they made one, and whether this locale has such an episode for them. Only for the reader of the session; nobody else, also not an admin, reads it.',
  requires: 'content:read',
  actors: ['reader'],
  input: z.strictObject({ locale: Locale }),
  output: z.object({ feeds: z.array(OfferedPodcastFeed) }),
  examples: [{ input: { locale: 'en' }, ...example }],
  async handler(ctx, { locale }) {
    const session = await ownSession(ctx);
    const supporter = await ctx.supporters.getProjectionById(session.supporterId);
    if (!supporter) throw noSession();
    const feeds = [];
    for (const { podcast, feed, exclusive } of await offered(ctx, supporter, locale))
      feeds.push({
        podcast: podcast.slug,
        title: pickAny(podcast.title, locale) ?? podcast.slug,
        key: feed && (await feedKey(ctx.signer, feed.id, locale)),
        exclusive,
      });
    return { feeds };
  },
});

export const createReaderPodcastFeed = defineUseCase({
  name: 'reader.podcast_feed.create',
  kind: 'command',
  description:
    'Make a personal feed address of a podcast for the signed-in reader, with the episodes for supporters they may hear, or renew it: an address they already had stops working at once, with every file it named. Not found when the podcast has nothing for them.',
  requires: 'content:read',
  actors: ['reader'],
  // One row per reader and podcast, whatever they press.
  consumes: null,
  input: z.strictObject({ podcast: Slug, locale: Locale }),
  output: ReaderPodcastFeed,
  examples: [{ input: { podcast: 'under-water', locale: 'en' }, ...example }],
  async handler(ctx, { podcast: slug, locale }) {
    const session = await ownSession(ctx);
    // The lock an erasure and a second press take too, so one address is left.
    const supporter = await lockedLiveSupporter(ctx, session.supporterId);
    if (!supporter) throw noSession();
    const found = (await offered(ctx, supporter, locale)).find((o) => o.podcast.slug === slug);
    if (!found) throw notFound('podcast for this reader', 'that slug');
    const { podcast } = found;
    const id = ctx.ids.next();
    await ctx.personalFeeds.replace({
      id,
      supporterId: supporter.id,
      podcastId: podcast.id,
      createdAt: ctx.clock.now(),
    });
    return {
      podcast: slug,
      title: pickAny(podcast.title, locale) ?? slug,
      key: await feedKey(ctx.signer, id, locale),
    };
  },
});

export const deleteReaderPodcastFeed = defineUseCase({
  name: 'reader.podcast_feed.delete',
  kind: 'command',
  description:
    'End the personal feed address the signed-in reader has for a podcast, with every file it named. Having none is an outcome, not an error.',
  requires: 'content:read',
  actors: ['reader'],
  input: z.strictObject({ podcast: Slug }),
  output: z.object({ status: z.enum(['ended', 'none']) }),
  examples: [{ input: { podcast: 'under-water' }, ...example }],
  async handler(ctx, { podcast: slug }) {
    const session = await ownSession(ctx);
    const podcast = await ctx.podcasts.findBySlug(slug);
    const ended = podcast && (await ctx.personalFeeds.remove(session.supporterId, podcast.id));
    return { status: ended ? 'ended' : 'none' } as const;
  },
});
