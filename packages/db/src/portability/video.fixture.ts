import { expect } from 'vitest';
import type { ExportManifest } from './export.js';
import {
  videoAudioKey,
  videoSourceKey,
  type BlobStore,
  type Principal,
  type UnitOfWork,
} from '@mycel/core';
import { uuidv7 } from '../infra/ids.js';

export async function seedVideo(
  uow: UnitOfWork,
  principal: Principal,
  blobs: BlobStore,
  posterId: string
) {
  const id = uuidv7();
  await blobs.put(videoSourceKey(principal.tenantId, id), Uint8Array.of(1, 2, 3), {
    contentType: 'application/octet-stream',
  });
  const fileId = uuidv7();
  await blobs.put(videoAudioKey(principal.tenantId, id, fileId), Uint8Array.of(4, 5), {
    contentType: 'audio/mpeg',
  });
  await uow.run(principal, async ({ media, videos, videoAudio, traffic }) => {
    await videos.insert({
      id,
      posterId,
      durationSeconds: 10,
      hasSource: true,
      sourceVersion: 1,
      createdAt: new Date(),
      trashedAt: null,
      publishedTracks: { nl: 'WEBVTT\n\n00:00.000 --> 00:02.000\nLangs de rivier\n' },
      metadata: {
        title: { nl: 'Video export' },
        maker: 'Mycel',
        licence: { code: 'cc0' },
        watchUrl: null,
      },
    });
    await media.replaceUsages(`video:${id}`, [{ mediaId: posterId, blockId: 'poster' }]);
    await videos.saveUpload({
      videoId: id,
      uploadKey: uuidv7(),
      libraryId: '123456',
      providerId: uuidv7(),
      mp4Height: 360,
      storageBytes: 1000,
      durationSeconds: 10,
      state: 'ready',
    });
    await videoAudio.save({
      videoId: id,
      sourceVersion: 1,
      profile: 'mp3-128-1',
      state: 'ready',
      fileId,
      bytes: 2,
      sha256: '0'.repeat(64),
      durationMs: 10_000,
      updatedAt: new Date(),
    });
    await traffic.add('2026-12-01', 'audio', 2);
  });
}

export function expectVideoArchive(manifest: ExportManifest) {
  expect(manifest.tables).not.toHaveProperty('managed_video_uploads');
  // The audio is made again from the original that travels.
  expect(manifest.tables).not.toHaveProperty('managed_video_audio');
  expect(Object.keys(manifest.media).filter((key) => key.includes('/audio/'))).toEqual([]);
  expect(manifest.tables.managed_videos?.rows).toBe(1);
  expect(
    Object.keys(manifest.media).some((key) => key.endsWith('/original') && key.includes('/video/'))
  ).toBe(true);
}
