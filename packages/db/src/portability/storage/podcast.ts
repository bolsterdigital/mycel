// The storage catalog entries of podcasts and their uploaded episodes (migrations 0124 and 0125),
// spread into `STORAGE` in `../storage.ts`, which holds the rules of the catalog. Apart for the same
// reason as `video.ts`. The voices in the files are in `off-table.ts`.

import type { StorageEntry } from '../storage.js';

const TEXT = (field: string, useCase: string) =>
  ({
    field,
    subject: 'anyone',
    route: {
      kind: 'use-case',
      useCases: [useCase],
      does: 'the tenant edits or removes the text',
    },
  }) as const;

export const PODCAST_STORAGE = {
  podcasts: {
    category: 'content',
    owner: 'tenant',
    copies: ['title', 'description', 'maker', 'links', 'support'].map((field) =>
      TEXT(field, 'content.podcast.update')
    ),
    retention: { kind: 'kept', why: 'part of the site while the tenant exists' },
  },
  episode_audio: {
    category: 'media',
    owner: 'tenant',
    copies: [TEXT('filename', 'content.episode_audio.delete')],
    retention: {
      kind: 'term',
      term: 'while a version of an article names it, else a day (ORPHAN_AGE_MS)',
      by: 'media.orphans',
    },
  },
} as const satisfies Record<string, StorageEntry>;
