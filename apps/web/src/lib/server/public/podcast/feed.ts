// A podcast's feed, `/podcasts/<slug>/feed.xml` with the locale's prefix, from
// `content.podcast_feed.get`: RSS 2.0 with Apple's tags and the Podcast Namespace. The site's own
// article feeds stand apart and keep listing articles without a recording and teasers.
//
// Every address in it is on the site's own primary hostname (`siteUrls`), never the video
// provider's or the bucket's, and names the article and the locale, so two episodes of one
// recording have an address each. A podcast app asks again before it uses what it kept
// (`REVALIDATE`); the ETag is the hash of the body, which moves with every title, cover, track or
// recording the feed shows.
//
// A person is written with the role "author" only: without one a podcast app takes a person for the
// host. The recording's maker is a line of text without a role, so it stands in `itunes:author`,
// and only for an episode without authors.
//
// Rejected: more tags of the namespace than an editor filled in or the recording has (a value would
// be a guess), and an owner's address (directories spread it, and none needs it to read a feed).

import { createHash } from 'node:crypto';
import {
  anonymousPrincipal,
  contentPath,
  useCases,
  UseCaseError,
  type PodcastFeed,
  type PodcastFileName,
} from '@mycel/core';
import { localePrefix } from '../../../public/section-path.js';
import {
  podcastCoverPath,
  podcastFeedPath,
  podcastFilePath,
  podcastPath,
} from '../../../public/podcast-path.js';
import { REVALIDATE } from '../../http/http-cache.js';
import { refuse } from '../../http/refuse.js';
import { runtime } from '../../runtime.js';
import { siteTenant, siteUrls, type Site } from '../../site.js';
import { localeOf } from '../content-route.js';
import { xml } from '../text/feed.js';

/** What a supporter's own feed does differently (`personal.ts`, ADR 048). */
export interface Personal {
  /** The path of a file of an episode only this supporter's address opens, or null for a public one. */
  file: (itemId: string, name: PodcastFileName) => string | null;
}

interface Show {
  slug: string;
  locale: string;
  defaultLocale: string;
  siteName: string;
  absolute: (path: string) => string;
  personal?: Personal;
}

const tag = (name: string, text: string | number) => `<${name}>${xml(String(text))}</${name}>`;
const empty = (name: string, attributes: Record<string, string | number>) =>
  `<${name}${Object.entries(attributes)
    .map(([key, value]) => ` ${key}="${xml(String(value))}"`)
    .join('')}/>`;

function episodeXml(episode: PodcastFeed['episodes'][number], show: Show): string {
  const { locale, defaultLocale, absolute, personal } = show;
  const page = absolute(
    contentPath({ type: 'article', slug: episode.slug }, locale, defaultLocale)
  );
  const file = (name: PodcastFileName) =>
    absolute(personal?.file(episode.itemId, name) ?? podcastFilePath(episode.itemId, locale, name));
  const names = episode.authors.map((author) => author.name).join(', ');
  const people = episode.authors.map((author) => {
    const person = author.slug && `${localePrefix(locale, defaultLocale)}/people/${author.slug}`;
    const href = person ? ` href="${xml(absolute(person))}"` : '';
    return `<podcast:person role="author" group="writing"${href}>${xml(author.name)}</podcast:person>`;
  });
  return [
    '<item>',
    tag('title', episode.title),
    tag('link', page),
    `<guid isPermaLink="false">${xml(episode.guid)}</guid>`,
    tag('pubDate', new Date(episode.date).toUTCString()),
    episode.summary ? tag('description', episode.summary) : '',
    empty('enclosure', { url: file('episode.mp3'), length: episode.bytes, type: 'audio/mpeg' }),
    tag('itunes:duration', episode.seconds),
    names || episode.maker ? tag('itunes:author', names || episode.maker!) : '',
    ...people,
    episode.season ? tag('itunes:season', episode.season) : '',
    episode.number ? tag('itunes:episode', episode.number) : '',
    episode.transcript
      ? empty('podcast:transcript', {
          url: file('transcript.vtt'),
          type: 'text/vtt',
          language: locale,
          rel: 'captions',
        })
      : '',
    episode.chapters
      ? empty('podcast:chapters', {
          url: file('chapters.json'),
          type: 'application/json+chapters',
        })
      : '',
    '</item>',
  ].join('');
}

export function podcastXml(feed: PodcastFeed, show: Show): string {
  const { slug, locale, defaultLocale, absolute } = show;
  const home = absolute(podcastPath(slug, locale, defaultLocale));
  const cover = feed.cover && absolute(podcastCoverPath(slug, feed.cover));
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd" xmlns:podcast="https://podcastindex.org/namespace/1.0"><channel>',
    tag('title', feed.title),
    tag('link', home),
    tag('description', feed.description),
    tag('language', locale),
    // A personal feed does not spell out its own address, and asks directories to leave it out.
    show.personal
      ? tag('itunes:block', 'Yes')
      : empty('atom:link', {
          href: absolute(podcastFeedPath(slug, locale, defaultLocale)),
          rel: 'self',
          type: 'application/rss+xml',
        }),
    tag('itunes:author', feed.maker ?? show.siteName),
    tag('itunes:type', feed.format),
    empty('itunes:category', { text: feed.category }),
    tag('itunes:explicit', String(feed.explicit)),
    cover ? empty('itunes:image', { href: cover }) : '',
    feed.support
      ? `<podcast:funding url="${xml(feed.support.url)}">${xml(feed.support.label)}</podcast:funding>`
      : '',
    ...feed.episodes.map((episode) => episodeXml(episode, show)),
    '</channel></rss>',
  ].join('');
}

export async function podcastResponse(
  site: Site,
  prefix: string | undefined,
  slug: string
): Promise<Response> {
  const locale = localeOf(prefix, site.tenant);
  if (!locale) refuse(404);
  const reader = anonymousPrincipal(siteTenant(site), ['content:read']);
  let feed;
  try {
    feed = await runtime().invoker.run(useCases.getPodcastFeed, reader, { podcast: slug, locale });
  } catch (e) {
    if (e instanceof UseCaseError && e.code === 'not_found') refuse(404);
    throw e;
  }
  const { defaultLocale, name: siteName } = site.tenant;
  const absolute = await siteUrls(site);
  const body = podcastXml(feed, { slug, locale, defaultLocale, siteName, absolute });
  return new Response(body, {
    headers: {
      'content-type': 'application/rss+xml; charset=utf-8',
      'cache-control': REVALIDATE,
      'x-content-type-options': 'nosniff',
      etag: `"${createHash('sha256').update(body).digest('base64url')}"`,
    },
  });
}
