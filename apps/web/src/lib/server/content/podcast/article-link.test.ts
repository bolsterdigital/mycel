// The podcast of an article through its edit form: there and back, and what a form without
// JavaScript posts beside the choice. That a podcast exists and an episode has a recording is core's.
import { describe, expect, it } from 'vitest';
import type { ContentDocument } from '@mycel/core';
import { podcastFrom, podcastValues } from './article-link.js';

type Article = Extract<ContentDocument, { type: 'article' }>;
const podcastId = '01900000-0000-7000-8000-000000000001';
const audioId = '01900000-0000-7000-8000-000000000002';
const article = (podcast?: Article['podcast']) => ({ podcast }) as Article;

describe('the podcast of an article in its form', () => {
  it('returns every link as it was stored', () => {
    for (const podcast of [
      undefined,
      { kind: 'news', podcastId },
      { kind: 'episode', podcastId },
      { kind: 'episode', podcastId, season: 2, number: 7 },
      { kind: 'episode', podcastId, audioId },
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

  it('takes the file out when asked, and keeps the one a form knew nothing of', () => {
    const stored = { kind: 'episode', podcastId, audioId } as const;
    const typed = { podcastId, podcastKind: 'episode' };
    expect(podcastFrom(stored, typed)).toEqual({ podcast: stored });
    const without = { podcast: { kind: 'episode', podcastId } };
    const posted = { ...typed, podcastAudio: audioId };
    expect(podcastFrom(stored, { ...posted, podcastAudioRemove: 'on' })).toEqual(without);
    expect(podcastFrom(stored, { ...typed, podcastAudio: '' })).toEqual(without);
    expect(podcastFrom(stored, { ...posted, podcastKind: 'news' })).toEqual({
      podcast: { kind: 'news', podcastId },
    });
  });
});
