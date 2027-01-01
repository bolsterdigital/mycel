// The addresses of a site's podcasts (ADR 046 rule 6): one page with all of them, a page per podcast
// and its feed under it. The locale stands in front, as in every public address.
import type { PodcastFileName } from '@mycel/core';
import { localePrefix } from './section-path.js';

export const podcastsPath = (locale: string, defaultLocale: string): string =>
  `${localePrefix(locale, defaultLocale)}/podcasts`;

export const podcastPath = (slug: string, locale: string, defaultLocale: string): string =>
  `${podcastsPath(locale, defaultLocale)}/${slug}`;

export const podcastFeedPath = (slug: string, locale: string, defaultLocale: string): string =>
  `${podcastPath(slug, locale, defaultLocale)}/feed.xml`;

/**
 * The address of a file of an episode, as the feed names it. The route answers it by the feed's
 * own check, whoever asks.
 */
export const podcastFilePath = (itemId: string, locale: string, file: PodcastFileName): string =>
  `/_podcast/${itemId}/${locale}/${file}`;

/**
 * A supporter's own feed, or a file of a restricted episode in it, behind its key (ADR 048). The key
 * is a secret: the address belongs in the supporter's app and in nothing others can read.
 */
export const personalPodcastPath = (key: string, file: 'feed.xml' | PodcastFileName): string =>
  `/_podcast/personal/${key}/${file}`;

/** The small player of an episode that other sites may frame. */
export const episodeEmbedPath = (itemId: string, locale: string): string =>
  `/_podcast/${itemId}/${locale}/embed`;

/** The podcast's square cover by its fingerprint. */
export const podcastCoverPath = (slug: string, fingerprint: string): string =>
  `/_podcast/cover/${slug}/${fingerprint}.jpg`;

/** The part of a podcast's page that says where to follow it, for a link that lands there. */
export const PODCAST_FOLLOW_ID = 'follow-podcast';

/** The play action of an episode's own MP3: a same-site POST that answers with a grant. */
export const episodePlayPath = (itemId: string, locale: string): string =>
  `/_podcast/${itemId}/${locale}/play`;
