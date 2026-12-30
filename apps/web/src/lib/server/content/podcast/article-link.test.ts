// The podcast of an article through its edit form: there and back, and what a form without
// JavaScript posts beside the choice. That a podcast exists and an episode has a recording is core's.
import { describe, expect, it } from 'vitest';
import type { ContentDocument } from '@mycel/core';
import { podcastFrom, podcastValues } from './article-link.js';

type Article = Extract<ContentDocument, { type: 'article' }>;
const podcastId = '01900000-0000-7000-8000-000000000001';
const article = (podcast?: Article['podcast']) => ({ podcast }) as Article;

describe('the podcast of an article in its form', () => {
  it('returns every link as it was stored', () => {
    for (const podcast of [
      undefined,
      { kind: 'news', podcastId },
      { kind: 'episode', podcastId },
      { kind: 'episode', podcastId, season: 2, number: 7 },
    ] as Article['podcast'][])
      expect(podcastFrom(undefined, podcastValues(article(podcast))).podcast).toEqual(podcast);
  });

  it('drops what does not belong to the choice, and keeps the link a form did not show', () => {
    const typed = { podcastId, podcastKind: 'news', podcastSeason: '2', podcastNumber: '7' };
    expect(podcastFrom(undefined, typed)).toEqual({ podcast: { kind: 'news', podcastId } });
    expect(podcastFrom({ kind: 'news', podcastId }, { ...typed, podcastId: '' })).toEqual({});
    expect(podcastFrom({ kind: 'news', podcastId }, {})).toEqual({
      podcast: { kind: 'news', podcastId },
    });
  });
});
