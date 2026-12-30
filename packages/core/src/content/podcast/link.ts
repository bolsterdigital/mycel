// How an article belongs to a podcast (ADR 046 rule 2): part of its document, so it travels through
// revisions, the merge and export like the section. The editor says whether it is an episode or
// news about the show; only an episode carries a season and a number, and an episode without a
// recording is refused at publication (`readinessIssues`).
//
// Rejected: deriving the kind from the recording (an episode whose file was forgotten would appear
// as news without a word) and a row beside the article (an unpublished choice would show at once).
import { z } from 'zod';
import { Uuid } from '../../util/ids.js';
import type { ContentDocument } from '../model.js';

const position = z.number().int().min(1);

export const PodcastLink = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('episode'),
    podcastId: Uuid,
    season: position.max(999).optional(),
    number: position.max(99_999).optional(),
    /** Its own MP3 (`episode-audio.ts`), which goes before the audio of its video. */
    audioId: Uuid.optional(),
  }),
  z.strictObject({ kind: z.literal('news'), podcastId: Uuid }),
]);
export type PodcastLink = z.infer<typeof PodcastLink>;
export type PodcastLinkKind = PodcastLink['kind'];

/** The season and number an episode's editor filled in, only those. */
export function episodePosition(doc: ContentDocument): { season?: number; number?: number } {
  if (doc.type !== 'article' || doc.podcast?.kind !== 'episode') return {};
  const { season, number } = doc.podcast;
  return { ...(season ? { season } : {}), ...(number ? { number } : {}) };
}
