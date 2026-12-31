// A podcast and its episodes as schema.org describes them, so a search engine knows a show from a
// page with a list, and an episode from an article (ADR 046, amendment of 2026-12-30). The episode
// hangs under the page's `NewsArticle` as its `mainEntity`: the page stays an article, about one
// episode. The file it names is the feed's, only while the feed names it (`feedAudio`, decided in
// core); a restricted episode names its show and no file.
//
// Rejected: an episode instead of the article (the page would lose its authors, corrections and the
// part that is not free), the address a visitor's play action gets (it is a grant, and expires), and
// a type for the maker, which is a line of text: it stands as `creditText`.
import type { PublishedItem } from '@mycel/core';
import { isoDuration } from '../blocks/recording.js';
import { episodeEmbedPath, podcastFeedPath, podcastFilePath, podcastPath } from './podcast-path.js';

interface Place {
  locale: string;
  defaultLocale: string;
  /** The absolute address of a path of the site. */
  absolute: (path: string) => string;
}

const FEED_AUDIO_TYPE = 'audio/mpeg';

function series(show: { slug: string; title: string }, place: Place) {
  const { locale, defaultLocale, absolute } = place;
  return {
    '@type': 'PodcastSeries',
    name: show.title,
    url: absolute(podcastPath(show.slug, locale, defaultLocale)),
    webFeed: absolute(podcastFeedPath(show.slug, locale, defaultLocale)),
  };
}

/** The audio of an episode that others may fetch, for `og:audio`; null when the feed names none. */
export function sharedAudio(
  item: Pick<PublishedItem, 'id' | 'feedAudio'>,
  { locale, absolute }: Pick<Place, 'locale' | 'absolute'>
): { src: string; type: string } | null {
  if (!item.feedAudio) return null;
  return { src: absolute(podcastFilePath(item.id, locale, 'episode.mp3')), type: FEED_AUDIO_TYPE };
}

/** The size a platform gives the player in its share preview; the player fits any width. */
const EMBED = { type: 'text/html', width: 640, height: 360 };

/** The player other sites may frame, for `og:video` and X; null when the feed names no audio. */
export function sharedPlayer(
  item: Pick<PublishedItem, 'id' | 'feedAudio'>,
  { locale, absolute }: Pick<Place, 'locale' | 'absolute'>
): { src: string; type: string; width: number; height: number } | null {
  return item.feedAudio ? { src: absolute(episodeEmbedPath(item.id, locale)), ...EMBED } : null;
}

/** An episode of a podcast that is on, as `PodcastEpisode`; null for every other item. */
export function episodeData(item: PublishedItem, canonical: string, place: Place) {
  const show = item.podcast;
  if (show?.kind !== 'episode') return null;
  const audio = sharedAudio(item, place);
  return {
    '@type': 'PodcastEpisode',
    url: canonical,
    name: item.title,
    ...(item.lead ? { description: item.lead } : {}),
    datePublished: item.publishedAt,
    inLanguage: place.locale,
    isAccessibleForFree: item.access === 'public',
    ...(show.number === undefined ? {} : { episodeNumber: show.number }),
    ...(show.season === undefined
      ? {}
      : { partOfSeason: { '@type': 'PodcastSeason', seasonNumber: show.season } }),
    partOfSeries: series(show, place),
    ...(audio && item.feedAudio
      ? {
          associatedMedia: {
            '@type': 'AudioObject',
            contentUrl: audio.src,
            encodingFormat: audio.type,
            contentSize: String(item.feedAudio.bytes),
            duration: isoDuration(item.feedAudio.seconds),
          },
        }
      : {}),
  };
}

/** The page of a podcast as `PodcastSeries`. */
export function podcastData(
  show: {
    slug: string;
    title: string;
    description: string | null;
    maker: string | null;
    links: readonly { url: string }[];
  },
  siteName: string,
  image: string | null,
  place: Place
) {
  return {
    '@context': 'https://schema.org',
    ...series(show, place),
    ...(show.description ? { description: show.description } : {}),
    ...(image ? { image } : {}),
    inLanguage: place.locale,
    publisher: { '@type': 'Organization', name: siteName, url: place.absolute('/') },
    ...(show.maker ? { creditText: show.maker } : {}),
    ...(show.links.length ? { sameAs: show.links.map((link) => link.url) } : {}),
  };
}
