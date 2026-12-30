import { describe, expect, it } from 'vitest';
import { exampleId } from '@mycel/core';
import { renderEpisodes } from './episodes.js';

const entry = (n: number, over: object = {}) => ({
  id: exampleId(0xe100 + n),
  type: 'article' as const,
  slug: `aflevering-${n}`,
  revisionId: exampleId(0xe200 + n),
  date: '2026-11-19T10:00:00.000Z',
  title: `Aflevering ${n}`,
  summary: null,
  imageId: null,
  event: null,
  pinned: false,
  restricted: false,
  ...over,
});
const podcast = { kind: 'news' as const, slug: 'de-revolte', title: 'De Revolte' };

describe('previous and next episode (ADR 046 rule 5)', () => {
  it('shows nothing without a pair or without a podcast that is on', () => {
    expect(renderEpisodes({ podcast }, 'nl', 'nl')).toBeNull();
    expect(renderEpisodes({ episodes: { previous: entry(1), next: null } }, 'nl', 'nl')).toBeNull();
  });

  it('names each side, its address, recording and access, and links the archive', () => {
    const episodes = renderEpisodes(
      {
        episodes: {
          previous: entry(1, { recording: { seconds: 754 } }),
          next: entry(2, { restricted: true }),
        },
        podcast,
      },
      'en',
      'nl'
    );
    expect(episodes).toEqual({
      label: 'Episodes',
      previous: {
        kind: 'Previous episode',
        href: '/en/articles/aflevering-1',
        title: 'Aflevering 1',
        recording: {
          label: 'Video',
          duration: { iso: 'PT12M34S', label: '13 min' },
        },
        restricted: null,
        revisionId: exampleId(0xe201),
      },
      next: expect.objectContaining({
        kind: 'Next episode',
        href: '/en/articles/aflevering-2',
        recording: null,
        restricted: 'Members only',
      }),
      all: { href: '/en/podcasts/de-revolte', label: 'All episodes of De Revolte' },
    });
    // Without either neighbour the archive link stays, in the default locale without a prefix.
    expect(
      renderEpisodes({ episodes: { previous: null, next: null }, podcast }, 'nl', 'nl')
    ).toMatchObject({
      previous: null,
      next: null,
      all: { href: '/podcasts/de-revolte', label: 'Alle afleveringen van De Revolte' },
    });
  });
});
