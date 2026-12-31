// The audio of a retained video (ADR 040 rule 2): one MP3 per version of the original and encoding
// profile, made by the worker and kept private in the site's blob store. This module decides when
// audio is owed, which attempt wins and what a refusal means; the codec is an adapter behind
// `AudioExtractor`, because the recording is a file somebody uploaded and is decoded out of reach
// of everything else.
//
// An attempt writes its own blob under an id of its own and only then, under the media lock, reads
// the video, the quota and the other attempts again. The first to commit is the audio; every other
// attempt removes the file it wrote. Whatever a crash leaves has no row, and the daily media sweep
// takes it. Rejected: one fixed key per video (a second attempt would overwrite the file somebody
// is listening to), and the extraction inside the transaction (minutes under the media lock, which
// every upload of the site waits for).

import { limitOf } from '../entitlements/guards.js';
import type { JobOutcome } from '../jobs/ports.js';
import { jobKey, type JobPayload } from '../jobs/types.js';
import type { TransactionContext, UnitOfWork } from '../ports.js';
import type { Principal } from '../principal.js';
import { errorFields } from '../util/log.js';
import type { AudioExtractor, VideoAudio } from './ports.js';
import { videoPrefix, videoSourceKey, type VideoRecord } from './video-model.js';

/**
 * How the audio is encoded. A constant bit rate lets a player find any moment by its byte, and
 * 128 kbit/s in stereo is what podcast directories advise. Another encoding takes another `id`:
 * the hourly round then makes every rendition again and the old one goes when the new one is there.
 */
export const AUDIO_PROFILE = {
  id: 'mp3-128-1',
  bitsPerSecond: 128_000,
  sampleRate: 44_100,
  channels: 2,
} as const;

/** How many renditions the hourly round plans per site, so an archive never fills the queue. */
export const AUDIO_ROUND = 5;

/** Why a recording has no audio, as the site's administrators read it on the status page. */
const REFUSED = {
  'over-limit': 'the audio of this recording does not fit in the storage of this site',
  'no-audio': 'this recording has no sound, so there is no audio to make from it',
  failed: 'the sound of this recording cannot be read',
} as const;

const audioPrefix = (tenantId: string, videoId: string) =>
  `${videoPrefix(tenantId)}${videoId}/audio/`;

export const videoAudioKey = (tenantId: string, videoId: string, fileId: string) =>
  `${audioPrefix(tenantId, videoId)}${fileId}.mp3`;

/** The id in a rendition's key, or null for any other key (the retained original). */
export const videoAudioFile = (key: string): string | null =>
  /^tenants\/[^/]+\/video\/[^/]+\/audio\/([^/]+)\.mp3$/.exec(key)?.[1] ?? null;

/** The rendition of the video's current original, or null while there is none. */
export async function readyAudio(
  ctx: TransactionContext,
  video: Pick<VideoRecord, 'id' | 'sourceVersion'>
): Promise<VideoAudio | null> {
  const ready = (await ctx.videoAudio.of(video.id)).filter(
    (audio) => audio.state === 'ready' && audio.sourceVersion === video.sourceVersion
  );
  return ready.find((audio) => audio.profile === AUDIO_PROFILE.id) ?? ready[0] ?? null;
}

/** How long a grant to listen lasts: twice the sound, an hour at least and a day at most (ADR 040). */
export const grantSeconds = (durationMs: number) =>
  Math.min(Math.max(Math.ceil((2 * durationMs) / 1000), 3600), 24 * 3600);

const enqueue = (ctx: TransactionContext, videoId: string, sourceVersion: number) =>
  ctx.jobs.enqueue({
    type: 'video.audio',
    key: jobKey('video.audio', `${videoId}:${sourceVersion}:${AUDIO_PROFILE.id}`),
    runAt: ctx.clock.now(),
    payload: { videoId, sourceVersion, profile: AUDIO_PROFILE.id },
  });

/** Plan the audio of a video that just became ready, unless this original was dealt with. */
export async function planAudio(ctx: TransactionContext, video: VideoRecord): Promise<void> {
  const settled = (await ctx.videoAudio.of(video.id)).some(
    (audio) => audio.sourceVersion === video.sourceVersion && audio.profile === AUDIO_PROFILE.id
  );
  if (!settled) await enqueue(ctx, video.id, video.sourceVersion);
}

const roomLeft = async (ctx: TransactionContext) =>
  limitOf(ctx.principal, 'media.storage_max_bytes') - (await ctx.usage.storageBytes());

/**
 * The hourly round for one site: ready videos without audio (from before this existed, or restored
 * from an archive) and those that did not fit and now do. A refusal is not tried again. A video
 * whose job is still open, exhausted ones included, does not count towards the round, so work that
 * waits for an administrator never holds up the rest. Returns how many it planned.
 */
export async function planMissingAudio(ctx: TransactionContext): Promise<number> {
  const room = await roomLeft(ctx);
  let planned = 0;
  for (const owed of await ctx.videoAudio.owed(AUDIO_PROFILE.id)) {
    if (planned === AUDIO_ROUND) break;
    if (owed.bytes !== null && owed.bytes > room) continue;
    if (await enqueue(ctx, owed.videoId, owed.sourceVersion)) planned++;
  }
  return planned;
}

/** The video if this job is still about it: live, ready and with the original it was planned for. */
async function derivable(ctx: TransactionContext, job: JobPayload<'video.audio'>) {
  const video = await ctx.videos.get(job.videoId);
  if (!video || video.trashedAt || !video.hasSource) return null;
  if (video.sourceVersion !== job.sourceVersion || job.profile !== AUDIO_PROFILE.id) return null;
  if ((await ctx.videos.upload(job.videoId))?.state !== 'ready') return null;
  const others = await ctx.videoAudio.of(job.videoId);
  const done = others.some(
    (audio) =>
      audio.state === 'ready' &&
      audio.sourceVersion === job.sourceVersion &&
      audio.profile === job.profile
  );
  // What this rendition replaces makes room for it.
  const replaced = others.reduce((sum, a) => sum + (a.state === 'ready' ? (a.bytes ?? 0) : 0), 0);
  return done ? null : { video, room: (await roomLeft(ctx)) + replaced };
}

export interface AudioJobDeps {
  uow: UnitOfWork;
  principal: Principal;
  extractor: AudioExtractor;
  /** Aborted when this run no longer owns its job. */
  signal: AbortSignal;
}

/**
 * The `video.audio` job. What cannot succeed by trying again is recorded and handed to the
 * administrators (`JobOutcome.refused`); anything else throws and the worker retries it.
 */
export async function deriveVideoAudio(
  { uow, principal, extractor, signal }: AudioJobDeps,
  job: JobPayload<'video.audio'>
): Promise<JobOutcome> {
  const { videoId, sourceVersion, profile } = job;
  const { tenantId } = principal;

  /** Record a refusal, unless the video moved on or another attempt made the audio meanwhile. */
  const refuse = (state: keyof typeof REFUSED, bytes: number | null = null) =>
    uow.run(principal, async (ctx): Promise<JobOutcome> => {
      await ctx.media.lock();
      if (!(await derivable(ctx, job))) return {};
      await ctx.videoAudio.save({
        videoId,
        sourceVersion,
        profile,
        state,
        fileId: null,
        bytes,
        sha256: null,
        durationMs: null,
        updatedAt: ctx.clock.now(),
      });
      return { refused: REFUSED[state] };
    });

  const start = await uow.run(principal, async (ctx) => {
    const target = await derivable(ctx, job);
    if (!target) return null;
    // The size follows from the length, so a recording that cannot fit is not decoded first.
    const expected = Math.ceil(
      ((target.video.durationSeconds ?? 0) * AUDIO_PROFILE.bitsPerSecond) / 8
    );
    return {
      blobs: ctx.blobs,
      log: ctx.log,
      fileId: ctx.ids.next(),
      tooLarge: expected > target.room ? expected : null,
    };
  });
  if (!start) return {};
  if (start.tooLarge !== null) return refuse('over-limit', start.tooLarge);

  const { blobs, fileId, log } = start;
  const source = videoSourceKey(tenantId, videoId);
  const head = await blobs.head(source);
  const bytes = head && (await blobs.getStream(source));
  if (!bytes) throw new Error('the retained original of this video is not in the blob store');

  const key = videoAudioKey(tenantId, videoId, fileId);
  const removeQuietly = async (keys: string[]) => {
    try {
      if (keys.length) await blobs.delete(keys);
    } catch (e) {
      log.warn('video audio: a file stays for the sweep', {
        files: keys.length,
        ...errorFields(e),
      });
    }
  };

  // Whether a row may name the file: from the commit on, also when its answer never arrived.
  let named = false;
  try {
    const result = await extractor.extract({ bytes, size: head.size, signal }, async (file) => {
      await blobs.putFile(key, file.path, { contentType: 'audio/mpeg' });
    });
    if (result.kind === 'refused') return await refuse(result.reason);
    const { audio } = result;
    signal.throwIfAborted();

    named = true;
    const outcome = await uow.run(principal, async (ctx) => {
      await ctx.media.lock();
      const target = await derivable(ctx, job);
      if (!target) return 'superseded' as const;
      if (audio.bytes > target.room) return 'over-limit' as const;
      await ctx.videoAudio.save({
        videoId,
        sourceVersion,
        profile,
        state: 'ready',
        fileId,
        ...audio,
        updatedAt: ctx.clock.now(),
      });
      return ctx.videoAudio.removeOthers(videoId, { sourceVersion, profile });
    });
    if (typeof outcome === 'string') {
      named = false;
      return outcome === 'superseded' ? {} : await refuse('over-limit', audio.bytes);
    }
    await removeQuietly(outcome.map((old) => videoAudioKey(tenantId, videoId, old)));
    return {};
  } finally {
    if (!named) await removeQuietly([key]);
  }
}

/**
 * The keys of renditions no row names, older than `cutoff`: an attempt that died, and what a video
 * that is gone left. A younger file may belong to an attempt that has not committed. The retained
 * original is never among them.
 */
export async function orphanedAudio(ctx: TransactionContext, cutoff: number): Promise<string[]> {
  const known = new Set(await ctx.videoAudio.fileIds());
  const stale: string[] = [];
  for await (const { key, modifiedAt } of ctx.blobs.list(videoPrefix(ctx.principal.tenantId))) {
    const file = videoAudioFile(key);
    if (file && !known.has(file) && modifiedAt.getTime() < cutoff) stale.push(key);
  }
  return stale;
}
