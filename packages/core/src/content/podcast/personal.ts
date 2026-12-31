// The personal feed of a supporter (ADR 048): every episode of a podcast that this supporter may
// hear, public and restricted, at an address of their own. A podcast app has no sign-in, so the
// address is the credential. It holds a signed name of a row (`podcast_feeds`) and the row names the
// supporter and the podcast; the grants are read from the live projection at every request. So the
// feed and every file of it close in the request after the support ends, the address is renewed or
// the person is erased.
//
// A file has a key of its own, signed over the row, the article and the locale: an app shares the
// address of a sound, and that must not hand over the feed. A public episode keeps its public
// address. The two keys start with another word, so neither passes for the other.
//
// These are functions and not use cases, like a session: whoever holds the address is the one it
// names. Making and ending an address is the signed-in reader's (`readers/podcast-feeds.ts`).
//
// Rejected: a random token kept as a hash (the reader's page could show the address only once) and
// an expiry (it would end in the app's library while the support stands, ADR 040).
import { isUuid } from '../../util/ids.js';
import type { Signer, TransactionContext } from '../../ports.js';
import { grantStands, readerOf, type ReaderAccess } from '../access/model.js';
import {
  podcastEpisodes,
  podcastFile,
  type PodcastFile,
  type PodcastFileName,
} from './episodes.js';
import { readFeed, type PodcastFeed } from './feed.js';
import type { Podcast } from './model.js';
import '../../readers/ports.js';
import '../../supporters/ports.js';

/** One supporter's address for one podcast. */
export interface PersonalFeed {
  id: string;
  supporterId: string;
  podcastId: string;
  createdAt: Date;
}

/** Longer than any key made here; what is longer is not looked at. */
const MAX_KEY = 512;

/** The key in the address of a personal feed in one locale. The same row gives the same key. */
export const feedKey = (signer: Signer, feedId: string, locale: string): Promise<string> =>
  signer.sign(`podcast-feed:${feedId}:${locale}`);

const fileKey = (signer: Signer, feedId: string, itemId: string, locale: string) =>
  signer.sign(`podcast-file:${feedId}:${itemId}:${locale}`);

/** The parts a key was signed over, or null for another kind of key or a forged one. */
async function partsOf(
  ctx: TransactionContext,
  key: string,
  kind: string
): Promise<string[] | null> {
  if (key.length > MAX_KEY) return null;
  const [named, ...parts] = ((await ctx.signer.verify(key)) ?? '').split(':');
  return named === kind ? parts : null;
}

/** The feed a key names with its supporter as they are now, or null once either is gone. */
async function holder(
  ctx: TransactionContext,
  feedId: string | undefined
): Promise<{ feed: PersonalFeed; reader: ReaderAccess } | null> {
  const feed = isUuid(feedId ?? '') ? await ctx.personalFeeds.get(feedId!) : null;
  const reader = feed && readerOf(await ctx.supporters.getProjectionById(feed.supporterId));
  // A registered erasure ends the feed at once, before the worker has applied it.
  if (!feed || !reader || (await ctx.erasures.get(feed.supporterId))) return null;
  return { feed, reader };
}

/** Whether the podcast has a restricted episode in this locale that the reader may hear now. */
export async function hasExclusive(
  ctx: TransactionContext,
  podcast: Podcast,
  locale: string,
  reader: ReaderAccess
): Promise<boolean> {
  const { episodes } = await podcastEpisodes(ctx, podcast, locale, {
    limit: 1,
    reader,
    levels: ['members', 'tier'],
  });
  return episodes.length > 0;
}

/**
 * Whether a personal feed stands (ADR 048 rule 5): while the reader has a grant on any tier, or the
 * podcast has an episode for members, which every reader may hear.
 */
export async function feedStands(
  ctx: TransactionContext,
  podcast: Podcast,
  locale: string,
  reader: ReaderAccess
): Promise<boolean> {
  const now = ctx.clock.now();
  if (reader.grants.some((grant) => grantStands(grant, now))) return true;
  const forMembers = { limit: 1, reader, levels: ['members' as const] };
  return (await podcastEpisodes(ctx, podcast, locale, forMembers)).episodes.length > 0;
}

export interface PersonalPodcast {
  slug: string;
  locale: string;
  feed: PodcastFeed;
  /** The key of the files of each restricted episode, by article; a public one has none. */
  fileKeys: Map<string, string>;
}

/** The feed behind a key as its supporter may hear it now, or null: one answer for every reason. */
export async function personalPodcast(
  ctx: TransactionContext,
  key: string
): Promise<PersonalPodcast | null> {
  const [feedId, locale] = (await partsOf(ctx, key, 'podcast-feed')) ?? [];
  const held = locale ? await holder(ctx, feedId) : null;
  const podcast = held && (await ctx.podcasts.get(held.feed.podcastId));
  if (!held || !locale || !podcast?.enabled) return null;
  if (!(await feedStands(ctx, podcast, locale, held.reader))) return null;
  const read = await readFeed(ctx, podcast, locale, held.reader);
  if (!read) return null;
  const fileKeys = new Map<string, string>();
  for (const itemId of read.restricted)
    fileKeys.set(itemId, await fileKey(ctx.signer, held.feed.id, itemId, locale));
  return { slug: podcast.slug, locale, feed: read.feed, fileKeys };
}

/** A file of an episode behind its key, or null unless the supporter may hear that episode now. */
export async function personalPodcastFile(
  ctx: TransactionContext,
  key: string,
  file: PodcastFileName
): Promise<PodcastFile | null> {
  const [feedId, itemId, locale] = (await partsOf(ctx, key, 'podcast-file')) ?? [];
  const held = itemId && locale ? await holder(ctx, feedId) : null;
  if (!held || !itemId || !locale) return null;
  const { reader, feed } = held;
  return podcastFile(ctx, { itemId, locale, file }, { reader, podcastId: feed.podcastId });
}
