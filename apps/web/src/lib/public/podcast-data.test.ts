// What a podcast tells search and share previews (ADR 046, amendment): the show, the episode under
// its article, and the feed's file only where core says the feed names it.
import { describe, expect, it } from 'vitest';
import type { PublishedItem } from '@mycel/core';
import { episodeData, podcastData, sharedAudio, sharedPlayer } from './podcast-data.js';
import { articleData, jsonLd } from './structured-data.js';

const place = {
  locale: 'en',
  defaultLocale: 'nl',
  absolute: (path: string) => `https://example.org${path}`,
};
const canonical = 'https://example.org/en/articles/otters';
const id = '00000000-0000-4000-8000-000000000002';
const item = {
  id,
  type: 'article',
  title: 'Otters</script>',
  lead: 'About the river.',
  access: 'public',
  publishedAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-02T10:00:00.000Z',
  podcast: { kind: 'episode', slug: 'under-water', title: 'Under water', season: 2, number: 4 },
  episodeAudio: { seconds: 754 },
  feedAudio: { bytes: 12_064_000, seconds: 754 },
} as unknown as PublishedItem;
const file = `https://example.org/_podcast/${id}/en/episode.mp3`;

describe('an episode', () => {
  it('is the main entity of its article, with its show and the audio of the feed', () => {
    const episode = episodeData(item, canonical, place);
    expect(episode).toEqual({
      '@type': 'PodcastEpisode',
      url: canonical,
      name: 'Otters</script>',
      description: 'About the river.',
      datePublished: '2026-12-01T10:00:00.000Z',
      inLanguage: 'en',
      isAccessibleForFree: true,
      episodeNumber: 4,
      partOfSeason: { '@type': 'PodcastSeason', seasonNumber: 2 },
      partOfSeries: {
        '@type': 'PodcastSeries',
        name: 'Under water',
        url: 'https://example.org/en/podcasts/under-water',
        webFeed: 'https://example.org/en/podcasts/under-water/feed.xml',
      },
      associatedMedia: {
        '@type': 'AudioObject',
        contentUrl: file,
        encodingFormat: 'audio/mpeg',
        contentSize: '12064000',
        duration: 'PT12M34S',
      },
    });
    const article = articleData(item, canonical, 'en', 'nl', place.absolute, null, episode)!;
    expect(article).toMatchObject({ '@type': 'NewsArticle', mainEntity: episode });
    expect(jsonLd(article)).not.toContain('<');
    expect(sharedAudio(item, place)).toEqual({ src: file, type: 'audio/mpeg' });
    expect(sharedPlayer(item, place)).toEqual({
      src: `https://example.org/_podcast/${id}/en/embed`,
      type: 'text/html',
      width: 640,
      height: 360,
    });
  });

  it('names no file when the feed names none, also while the article itself plays', () => {
    const { feedAudio: _, ...rest } = item;
    const silent = rest as PublishedItem;
    expect(sharedAudio(silent, place)).toBeNull();
    expect(sharedPlayer(silent, place)).toBeNull();
    expect(JSON.stringify(episodeData(silent, canonical, place))).not.toContain('_podcast');
    expect(episodeData({ ...silent, access: 'members' }, canonical, place)).toMatchObject({
      isAccessibleForFree: false,
      partOfSeries: { name: 'Under water' },
    });
  });

  it('is nothing for news about a podcast or an article without one', () => {
    const news = { kind: 'news' as const, slug: 'under-water', title: 'Under water' };
    expect(episodeData({ ...item, podcast: news }, canonical, place)).toBeNull();
    expect(episodeData({ ...item, podcast: undefined }, canonical, place)).toBeNull();
  });
});

it('describes a podcast with its feed and where to follow it, and only what is filled in', () => {
  const show = { slug: 'onder-water', title: 'Onder water', description: null, maker: null };
  const nl = { ...place, locale: 'nl' };
  const bare = {
    '@context': 'https://schema.org',
    '@type': 'PodcastSeries',
    name: 'Onder water',
    url: 'https://example.org/podcasts/onder-water',
    webFeed: 'https://example.org/podcasts/onder-water/feed.xml',
    inLanguage: 'nl',
    publisher: { '@type': 'Organization', name: 'Otterdam', url: 'https://example.org/' },
  };
  expect(podcastData({ ...show, links: [] }, 'Otterdam', null, nl)).toEqual(bare);
  const links = [{ url: 'https://podcasts.example/onder-water' }];
  const cover = 'https://example.org/media/cover.webp';
  expect(
    podcastData(
      { ...show, description: 'Aan de rivier.', maker: 'Sam', links },
      'Otterdam',
      cover,
      nl
    )
  ).toEqual({
    ...bare,
    description: 'Aan de rivier.',
    image: cover,
    creditText: 'Sam',
    sameAs: ['https://podcasts.example/onder-water'],
  });
});
