// A `podcast` block as the page shows it: the podcast's name, cover and text, and its newest
// episode with its number, date and length. The core says what is newest and whether it has sound
// of its own (`featuredPodcast`); this makes the addresses and words. The play action is a path
// and never the address of the file (ADR 046 rule 7). Apart from `resolve.ts`, which stands at its
// size ceiling. Rejected: the card of a list (`overview`), whose picture is the article's own and
// not the podcast's cover.
import { contentPath, type Block, type FeaturedPodcast } from '@mycel/core';
import { fill, ui } from '../../i18n/index.js';
import { PODCAST_FOLLOW_ID, episodePlayPath, podcastPath } from '../public/podcast-path.js';
import type { RenderBlock, RenderImage, RenderPodcast } from './model.js';
import { overviewWhen } from './overview-when.js';
import { durationMinutes, isoDuration } from './recording.js';

interface PodcastDeps {
  cover: RenderImage | null;
  locale: string;
  defaultLocale: string;
  timeZone: string;
  /** In the admin preview nothing plays, and a podcast that is off says so. */
  preview: boolean;
}

/** "season 2, ep. 5" for the facts line, either alone, or null; the episode's page writes it out. */
function shortPosition(
  { season, number }: { season?: number; number?: number },
  locale: string
): string | null {
  const t = ui(locale);
  if (season && number) return fill(t('block.podcast.seasonNumber'), { season, number });
  if (season) return fill(t('block.podcast.season'), { season });
  return number ? fill(t('block.podcast.number'), { number }) : null;
}

function renderEpisode(
  episode: NonNullable<FeaturedPodcast['episode']>,
  { locale, defaultLocale, timeZone, preview }: PodcastDeps
): NonNullable<RenderPodcast['episode']> {
  const { card, seconds } = episode;
  return {
    title: card.title,
    href: contentPath(card, locale, defaultLocale),
    position: shortPosition(episode, locale),
    date: overviewWhen({ event: null, date: card.date }, locale, timeZone).date,
    duration: seconds
      ? {
          iso: isoDuration(seconds),
          label: fill(ui(locale)('block.meta.duration'), { minutes: durationMinutes(seconds) }),
        }
      : null,
    restricted: card.restricted,
    play: episode.playable && !preview ? episodePlayPath(card.id, locale) : null,
  };
}

export function renderPodcast(
  block: Extract<Block, { type: 'podcast' }>,
  podcast: FeaturedPodcast | null,
  deps: PodcastDeps
): Extract<RenderBlock, { type: 'podcast' }> {
  const { width, showDescription } = block.props;
  const base = { id: block.id, type: 'podcast', width } as const;
  if (!podcast) return { ...base, podcast: null, ...(deps.preview ? { diagnosis: 'off' } : {}) };
  const href = podcastPath(podcast.slug, deps.locale, deps.defaultLocale);
  return {
    ...base,
    podcast: {
      title: podcast.title,
      href,
      follow: `${href}#${PODCAST_FOLLOW_ID}`,
      description: showDescription ? podcast.description : null,
      cover: deps.cover,
      episode: podcast.episode && renderEpisode(podcast.episode, deps),
    },
  };
}
