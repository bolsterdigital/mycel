// The podcast feed as text: every tag an app reads, hostile text escaped, and no tag for what an
// episode does not have. That a real parser reads it is the browser suite (`e2e/lib/podcast/podcast.ts`).
import { describe, expect, it } from 'vitest';
import { podcastFeedPath } from '../../../public/podcast-path.js';
import { podcastXml } from './feed.js';

const id = '01900000-0000-7000-8000-000000000001';
const episode = {
  itemId: id,
  slug: 'een',
  guid: `mycel:${id}:en`,
  title: '</title><script>alert(1)</script>',
  summary: 'Fish & chips',
  date: '2026-11-16T10:00:00.000Z',
  bytes: 12_064_000,
  seconds: 754,
  authors: [
    { name: 'Sam <b>', slug: 'sam' },
    { name: 'Robin', slug: null },
  ],
  maker: 'Studio',
  transcript: true,
  chapters: true,
  season: 2,
  number: 7,
};
const feed = {
  title: 'Show & co',
  description: 'About "it"',
  cover: 'a'.repeat(24),
  maker: null,
  format: 'serial' as const,
  category: 'Society & Culture' as const,
  explicit: false,
  support: { url: 'https://example.org/?a=1&b=2', label: 'Support' },
  episodes: [episode],
};
const show = {
  slug: 'show',
  locale: 'en',
  defaultLocale: 'nl',
  siteName: 'Otterdam',
  absolute: (path: string) => `https://site.example${path}`,
};

describe('the podcast feed', () => {
  it('names every file of an episode on the site itself, in the locale of the feed', () => {
    const body = podcastXml(feed, show);
    const files = `https://site.example/_podcast/${id}/en`;
    for (const part of [
      '<link>https://site.example/en/podcasts/show</link>',
      '<atom:link href="https://site.example/en/podcasts/show/feed.xml" rel="self" type="application/rss+xml"/>',
      '<language>en</language>',
      '<itunes:author>Otterdam</itunes:author>',
      '<itunes:type>serial</itunes:type>',
      '<itunes:season>2</itunes:season>',
      '<itunes:episode>7</itunes:episode>',
      '<itunes:category text="Society &amp; Culture"/>',
      '<itunes:explicit>false</itunes:explicit>',
      `<itunes:image href="https://site.example/_podcast/cover/show/${'a'.repeat(24)}.jpg"/>`,
      '<podcast:funding url="https://example.org/?a=1&amp;b=2">Support</podcast:funding>',
      '<link>https://site.example/en/articles/een</link>',
      `<guid isPermaLink="false">mycel:${id}:en</guid>`,
      '<pubDate>Mon, 16 Nov 2026 10:00:00 GMT</pubDate>',
      '<description>Fish &amp; chips</description>',
      `<enclosure url="${files}/episode.mp3" length="12064000" type="audio/mpeg"/>`,
      '<itunes:duration>754</itunes:duration>',
      '<itunes:author>Sam &lt;b&gt;, Robin</itunes:author>',
      '<podcast:person role="author" group="writing" href="https://site.example/en/people/sam">Sam &lt;b&gt;</podcast:person>',
      '<podcast:person role="author" group="writing">Robin</podcast:person>',
      `<podcast:transcript url="${files}/transcript.vtt" type="text/vtt" language="en" rel="captions"/>`,
      `<podcast:chapters url="${files}/chapters.json" type="application/json+chapters"/>`,
    ])
      expect(body).toContain(part);
    expect(body).not.toContain('<script>');
  });

  it('leaves out what is not there, and credits the maker without authors', () => {
    const { season: _season, number: _number, ...rest } = episode;
    const bare = { ...rest, authors: [], summary: null, transcript: false, chapters: false };
    const body = podcastXml(
      { ...feed, maker: 'De Oever', cover: null, support: null, episodes: [bare] },
      show
    );
    expect(body).toContain('<itunes:author>Studio</itunes:author>');
    expect(body).toContain('<itunes:author>De Oever</itunes:author>');
    for (const tag of ['image', 'season', 'episode', 'funding', 'person', 'transcript', 'chapters'])
      expect(body).not.toMatch(new RegExp(`<(itunes|podcast):${tag}`));
    expect(podcastFeedPath('show', 'nl', 'nl')).toBe('/podcasts/show/feed.xml');
  });
});
