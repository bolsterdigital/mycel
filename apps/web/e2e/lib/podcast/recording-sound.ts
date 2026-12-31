// The sound of the shared recording, as the worker leaves it (this suite runs no codec): one MP3
// of five seconds, as long as the fixture's picture, and its row. The same bytes for every test,
// because two specs may write the row at the same time and each reads it back.
import { createHash, randomUUID } from 'node:crypto';
import { blobStoreFor, loadConfig } from '@mycel/api/compose';
import { AUDIO_PROFILE, EXAMPLE_IDS, systemPrincipal, videoAudioKey } from '@mycel/core';
import { silentMp3 } from '@mycel/core/testing';
import { tenantId, withInvoker } from '../invoker';

const SOUND = silentMp3(191);

/** Stores it and returns its size. */
export async function seedRecordingSound(): Promise<number> {
  const tenant = await tenantId();
  const videoId = EXAMPLE_IDS.video;
  const fileId = randomUUID();
  await blobStoreFor(loadConfig()).put(videoAudioKey(tenant, videoId, fileId), SOUND, {
    contentType: 'audio/mpeg',
  });
  await withInvoker((_invoker, uow) =>
    uow.run(systemPrincipal(tenant, 'e2e'), async (ctx) => {
      const video = (await ctx.videos.get(videoId))!;
      await ctx.videoAudio.save({
        videoId,
        sourceVersion: video.sourceVersion,
        profile: AUDIO_PROFILE.id,
        state: 'ready',
        fileId,
        bytes: SOUND.length,
        sha256: createHash('sha256').update(SOUND).digest('hex'),
        durationMs: 5_000,
        updatedAt: new Date(),
      });
    })
  );
  return SOUND.length;
}
