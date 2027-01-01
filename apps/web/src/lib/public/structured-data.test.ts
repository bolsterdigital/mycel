// The data boundary is hostile text, not just a normal profile name.
import { expect, it } from 'vitest';
import type { PublishedItem } from '@mycel/core';
import {
  articleData,
  eventData,
  jsonLd,
  personData,
  videoData,
  zonedIso,
} from './structured-data.js';
import { personPath } from './person-path.js';

it('escapes closing script tags without changing the JSON value or publishing private fields', () => {
  const hostile = '</script><img src=x onerror=alert(1)>\u2028\u2029';
  const person = {
    id: '00000000-0000-4000-8000-000000000001',
    kind: 'person' as const,
    slug: 'sam',
    name: hostile,
    bio: 'Bio',
    role: null,
    organisation: null,
    publicEmail: null,
    phone: null,
    imageId: null,
    links: [],
    email: 'SECRET@private.test',
  };
  const value = personData(person, 'https://example.org/people/sam', null);
  const encoded = jsonLd(value);
  expect(encoded).not.toContain('<');
  expect(encoded).not.toContain('SECRET');
  expect(JSON.parse(encoded)).toEqual(value);
  expect(personPath('sam', 'nl', 'nl')).toBe('/people/sam');
  expect(personPath('sam', 'en', 'nl')).toBe('/en/people/sam');
});

it('describes an article as a NewsArticle with its access and section, and escapes its title', () => {
  const hostile = 'Bomen</script><script>alert(1)</script>';
  const item = {
    id: '00000000-0000-4000-8000-000000000002',
    type: 'article',
    slug: 'bomen',
    revisionId: '00000000-0000-4000-8000-000000000003',
    locale: 'nl',
    locales: ['nl'],
    title: hostile,
    blocks: [],
    publishedAt: '2026-11-01T10:00:00.000Z',
    updatedAt: '2026-11-02T10:00:00.000Z',
    access: 'public',
    section: { slug: 'stad', name: 'Stad' },
    sections: [{ slug: 'stad', name: 'Stad' }],
    authors: [
      { id: '00000000-0000-4000-8000-000000000004', slug: 'sam', name: 'Sam', pageEnabled: false },
    ],
  } as unknown as PublishedItem;
  const url = 'https://example.org/articles/bomen';
  const value = articleData(item, url, 'nl', 'nl', (p) => `https://example.org${p}`)!;
  expect(value).toMatchObject({
    '@type': 'NewsArticle',
    headline: hostile,
    isAccessibleForFree: true,
    articleSection: 'Stad',
    datePublished: '2026-11-01T10:00:00.000Z',
    dateModified: '2026-11-02T10:00:00.000Z',
    author: [{ '@type': 'Person', name: 'Sam' }],
  });
  const encoded = jsonLd(value);
  expect(encoded).not.toContain('</script>');
  expect(encoded).not.toContain('<');
  expect(JSON.parse(encoded)).toEqual(value);
  expect(value).not.toHaveProperty('hasPart');
  // A restricted article says so and names the reader gate as the part that is not free.
  expect(articleData({ ...item, access: 'members' }, url, 'nl', 'nl', (p) => p)).toMatchObject({
    isAccessibleForFree: false,
    hasPart: { '@type': 'WebPageElement', isAccessibleForFree: false, cssSelector: '.reader-gate' },
  });
  const two = [...item.sections!, { slug: 'groen', name: 'Groen' }];
  expect(articleData({ ...item, sections: two }, url, 'nl', 'nl', (p) => p)).toMatchObject({
    articleSection: ['Stad', 'Groen'],
  });
  expect(articleData({ ...item, type: 'page' }, url, 'nl', 'nl', (p) => p)).toBeNull();
  // Corrections the projection released are CorrectionComments; none (a teaser) adds nothing.
  expect(value).not.toHaveProperty('correction');
  const corrected = { ...item, corrections: [{ date: '2026-11-03', text: 'Jaartal hersteld.' }] };
  expect(articleData(corrected, url, 'nl', 'nl', (p) => p)).toMatchObject({
    correction: [
      { '@type': 'CorrectionComment', datePublished: '2026-11-03', text: 'Jaartal hersteld.' },
    ],
  });
});

it('describes an event page as an Event with the site’s offset, and nothing else as one', () => {
  expect(zonedIso('2026-12-05T20:00', 'Europe/Amsterdam')).toBe('2026-12-05T20:00:00+01:00');
  expect(zonedIso('2026-07-05T20:00', 'Europe/Amsterdam')).toBe('2026-07-05T20:00:00+02:00');
  expect(zonedIso('2026-12-05T20:00', 'America/New_York')).toBe('2026-12-05T20:00:00-05:00');
  const item = {
    type: 'page',
    title: 'Buurtavond</script>',
    lead: 'Praat mee.',
    event: {
      startsAt: '2026-12-05T20:00',
      endsAt: '2026-12-05T22:00',
      location: 'Buurthuis, Kerkstraat 1',
      onlineUrl: 'https://example.org/live',
      timeZone: 'Europe/Amsterdam',
    },
  } as unknown as PublishedItem;
  const value = eventData(item, 'https://example.org/buurtavond', 'nl');
  expect(value).toMatchObject({
    '@type': 'Event',
    url: 'https://example.org/buurtavond',
    startDate: '2026-12-05T20:00:00+01:00',
    endDate: '2026-12-05T22:00:00+01:00',
    eventAttendanceMode: 'https://schema.org/MixedEventAttendanceMode',
    location: [
      { '@type': 'Place', name: 'Buurthuis, Kerkstraat 1' },
      { '@type': 'VirtualLocation', url: 'https://example.org/live' },
    ],
  });
  expect(jsonLd(value)).not.toContain('<');
  const offline = { ...item, event: { ...item.event!, onlineUrl: null } } as PublishedItem;
  expect(eventData(offline, 'x', 'nl')).toMatchObject({
    eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
    location: { '@type': 'Place' },
  });
  expect(eventData({ ...item, event: undefined } as PublishedItem, 'x', 'nl')).toBeNull();
});

it('describes the watch page’s recording as a VideoObject with key moments, and no other (MY-306)', () => {
  const item = {
    type: 'article',
    title: 'Aflevering 3',
    lead: 'Over de rivier.',
    access: 'public',
    publishedAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-02T10:00:00.000Z',
    watchPage: {
      videoId: '00000000-0000-4000-8000-000000000010',
      blockId: 'top',
      uploadDate: '2026-12-01T10:00:00.000Z',
    },
  } as unknown as PublishedItem;
  const recording = {
    id: 'top',
    type: 'video',
    caption: null,
    title: 'Otters</script>',
    duration: 754,
    poster: { src: '/_media/poster/w960.webp' },
    maker: null,
    licence: null,
    watch: null,
    transcript: [],
    chapters: [
      { start: 0, end: 190.5, title: 'Aan de oever' },
      { start: 190.5, end: 754, title: 'In het water' },
    ],
    play: '/_video/nl/article/aflevering-3/top',
    origin: 'https://cdn.example',
  } as unknown as NonNullable<Parameters<typeof videoData>[1]>;
  const url = 'https://example.org/articles/aflevering-3';
  const absolute = (p: string) => `https://example.org${p}`;
  const video = videoData(item, recording, url, 'nl', absolute)!;
  expect(video).toEqual({
    '@type': 'VideoObject',
    name: 'Otters</script>',
    description: 'Over de rivier.',
    thumbnailUrl: 'https://example.org/_media/poster/w960.webp',
    uploadDate: '2026-12-01T10:00:00.000Z',
    duration: 'PT12M34S',
    inLanguage: 'nl',
    hasPart: [
      { '@type': 'Clip', name: 'Aan de oever', startOffset: 0, endOffset: 191, url: `${url}?t=0` },
      {
        '@type': 'Clip',
        name: 'In het water',
        startOffset: 190,
        endOffset: 754,
        url: `${url}?t=190`,
      },
    ],
  });
  // No stable file address while search delivery is off (ADR 039 amendment, point 6).
  expect(video).not.toHaveProperty('contentUrl');
  expect(video).not.toHaveProperty('embedUrl');
  // It hangs under the NewsArticle, and escapes like the rest.
  const article = articleData(item, url, 'nl', 'nl', absolute, video)!;
  expect(article.video).toBe(video);
  expect(jsonLd(article)).not.toContain('<');
  // Without chapters there are no clips.
  expect(videoData(item, { ...recording, chapters: [] }, url, 'nl', absolute)).not.toHaveProperty(
    'hasPart'
  );
  // Not the selected watch page (core leaves `watchPage` out, also for a restricted article), a
  // recording that is not the one on top, or one a visitor cannot play: no VideoObject.
  const { watchPage: _, ...placed } = item;
  expect(videoData(placed as PublishedItem, recording, url, 'nl', absolute)).toBeNull();
  expect(videoData(item, { ...recording, id: 'other' }, url, 'nl', absolute)).toBeNull();
  expect(videoData(item, { ...recording, play: null }, url, 'nl', absolute)).toBeNull();
  expect(videoData(item, undefined, url, 'nl', absolute)).toBeNull();
  expect(articleData(placed as PublishedItem, url, 'nl', 'nl', absolute)).not.toHaveProperty(
    'video'
  );
});
