// The storage catalog entries of retained videos (migrations 0089 and 0114), spread into
// `STORAGE` in `../storage.ts`, which holds the rules of the catalog. Apart for the same reason as
// `navigation.ts`: that file stays under its size ceiling, and the suites read the merged catalog.

import type { StorageEntry } from '../storage.js';

const KEPT = { kind: 'kept', why: 'part of the site while the tenant exists' } as const;

/** Text the tenant wrote about a video; deleting the video is how it goes. */
const TEXT = (field: string) =>
  ({
    field,
    subject: 'anyone',
    route: {
      kind: 'use-case',
      useCases: ['media.video.delete'],
      does: 'the tenant edits or removes the text',
    },
  }) as const;

export const VIDEO_STORAGE = {
  managed_videos: {
    category: 'media',
    owner: 'tenant',
    copies: [
      TEXT('metadata'),
      TEXT('draft_tracks'),
      TEXT('transcript_lexemes'),
      TEXT('published_tracks'),
      TEXT('draft_chapters'),
      TEXT('published_chapters'),
    ],
    retention: KEPT,
  },
  managed_video_audio: { category: 'media', owner: 'tenant', copies: [], retention: KEPT },
  media_traffic: { category: 'media', owner: 'tenant', copies: [], retention: KEPT },
  managed_video_uploads: { category: 'media', owner: 'tenant', copies: [], retention: KEPT },
} as const satisfies Record<string, StorageEntry>;
