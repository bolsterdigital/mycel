// Whether the podcast and the MP3 an article names are there, for every save, publication and restore
// (`referenceIssues`). Apart from `link.ts`, which is shape and reads nothing.
import type { Issue } from '../../errors.js';
import type { TransactionContext } from '../../ports.js';
import type { PodcastLink } from './link.js';
import '../ports.js';

export async function podcastLinkIssues(
  ctx: TransactionContext,
  link: PodcastLink
): Promise<Issue[]> {
  // `content.podcast.delete` and the sweep that removes a file nothing names take this lock too, so
  // an article never names what just went.
  await ctx.media.lock();
  const issues: Issue[] = [];
  if (!(await ctx.podcasts.get(link.podcastId)))
    issues.push({ path: 'podcast', message: 'content.reference.podcast-unknown' });
  const audioId = link.kind === 'episode' ? link.audioId : undefined;
  if (audioId && ((await ctx.episodeAudio.get(audioId))?.durationMs ?? null) === null)
    issues.push({
      path: 'podcast.audioId',
      message: 'content.reference.episode-audio-unknown',
      params: { id: audioId },
    });
  return issues;
}
