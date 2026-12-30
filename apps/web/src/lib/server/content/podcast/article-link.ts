// The podcast of an article in its edit form (ADR 046 rule 2): the podcast, whether the article is an
// episode or news, and the optional season, number and own MP3 of an episode. Without JavaScript all its
// controls post, so what does not belong to the choice is dropped here: a number typed before the
// editor chose news says nothing about news.
// Rejected: letting core refuse those leftovers, over a field the form no longer shows.
import type { ContentDocument, ContentDocumentInput } from '@mycel/core';

type Values = Record<string, string | string[]>;
type Article = Extract<ContentDocument, { type: 'article' }>;
type Link = Extract<ContentDocumentInput, { type: 'article' }>['podcast'];

export function podcastValues({ podcast }: Article): Record<string, string> {
  const at = podcast?.kind === 'episode' ? podcast : undefined;
  return {
    podcastId: podcast?.podcastId ?? '',
    podcastKind: podcast?.kind ?? 'episode',
    podcastSeason: String(at?.season ?? ''),
    podcastNumber: String(at?.number ?? ''),
    podcastAudio: at?.audioId ?? '',
    podcastAudioRemove: '',
  };
}

/** The posted link; a form without the controls keeps the stored one. */
export function podcastFrom(stored: Link, v: Values): { podcast?: Link } {
  if (!('podcastId' in v)) return stored ? { podcast: stored } : {};
  const read = (key: string) => (typeof v[key] === 'string' ? v[key].trim() : '');
  const podcastId = read('podcastId');
  if (!podcastId) return {};
  if (read('podcastKind') === 'news') return { podcast: { kind: 'news', podcastId } };
  const [season, number] = [read('podcastSeason'), read('podcastNumber')];
  const kept = stored?.kind === 'episode' ? stored.audioId : undefined;
  const audioId = 'podcastAudio' in v ? read('podcastAudio') : kept;
  return {
    podcast: {
      kind: 'episode',
      podcastId,
      ...(season ? { season: Number(season) } : {}),
      ...(number ? { number: Number(number) } : {}),
      ...(audioId && !read('podcastAudioRemove') ? { audioId } : {}),
    },
  };
}
