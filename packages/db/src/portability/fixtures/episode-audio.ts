// An episode with an uploaded file, and an upload that stopped halfway, for the round-trip archive.
// The suite compares the rows; what only this knows is that the bytes travel, because nothing can
// make an uploaded recording again.
import { expect } from 'vitest';
import {
  EPISODE_AUDIO_PART_BYTES,
  episodeAudioKeys,
  useCases,
  type BlobStore,
  type ExportManifest,
  type Invoker,
  type Principal,
} from '@mycel/core';

/** A hundred silent frames, 2.6 seconds; the shared `silentMp3` is for test files only. */
const SOUND = new Uint8Array(41_700).map((_, i) => [0xff, 0xfb, 0x90][i % 417] ?? 0);

export async function seedEpisode(invoker: Invoker, admin: Principal, podcastId: string) {
  const { id } = await invoker.run(useCases.createEpisodeAudio, admin, {
    filename: 'aflevering-1.mp3',
    bytes: SOUND.length,
  });
  const part = { id, index: 0, bytes: Buffer.from(SOUND).toString('base64') };
  expect(await invoker.run(useCases.uploadEpisodeAudio, admin, part)).toMatchObject({
    state: 'ready',
    seconds: 3,
  });
  await invoker.run(useCases.createEpisodeAudio, admin, {
    filename: 'halverwege.mp3',
    bytes: EPISODE_AUDIO_PART_BYTES * 2,
  });
  await invoker.run(useCases.createItem, admin, {
    slug: 'aflevering-met-eigen-mp3',
    document: {
      type: 'article',
      defaultLocale: 'nl',
      locales: ['nl'],
      title: { nl: 'Aflevering met een eigen mp3' },
      podcast: { kind: 'episode', podcastId, number: 1, audioId: id },
      blocks: [],
    },
  });
}

/** Every file of the archive is in the store it was imported into, the episode's byte for byte. */
export async function expectFilesCarried(manifest: ExportManifest, imported: BlobStore) {
  for (const [key, entry] of Object.entries(manifest.media))
    expect((await imported.get(key))?.byteLength).toBe(entry.bytes);
  expect(manifest.tables.episode_audio?.rows).toBe(2);
  const keys = Object.keys(manifest.media).filter((key) => key.includes('/episode-audio/'));
  expect(keys).toHaveLength(1);
  const id = keys[0]!.split('/')[3]!;
  expect(keys).toEqual(
    episodeAudioKeys(manifest.tenant.id, { id, bytes: 41_700, partBytes: EPISODE_AUDIO_PART_BYTES })
  );
  expect(Buffer.from((await imported.get(keys[0]!))!)).toEqual(Buffer.from(SOUND));
}
