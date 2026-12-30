// An episode's own MP3 (ADR 046 rules 3, 4 and 7) in memory: the parts of an upload, what it takes
// of the storage, that it goes before the audio of the video, and that it is heard and kept
// exactly as long as an article says. The rows, locks and archive are packages/db; the HTTP half is
// apps/web `podcast/files.test.ts`.
import { beforeEach, describe, expect, it } from 'vitest';
import { Invoker } from '../../invoke.js';
import { sweepMediaOrphans } from '../../media/service.js';
import { anonymousPrincipal, systemPrincipal, type Principal } from '../../principal.js';
import {
  FakeClock,
  MemoryBlobStore,
  MemoryUnitOfWork,
  silentMp3,
  TENANT,
} from '../../testing/index.js';
import { buildRegistry, useCases } from '../../use-cases.js';
import { bytesToBase64 } from '../../util/bytes.js';
import { exampleId } from '../../util/ids.js';
import { episodeAudioBlob, EPISODE_AUDIO_PART_BYTES } from './episode-audio.js';
import { podcastFile } from './episodes.js';

const DAY = 24 * 60 * 60 * 1000;

describe("an episode's own MP3", () => {
  let clock: FakeClock;
  let uow: MemoryUnitOfWork;
  let invoker: Invoker;
  let blobs: MemoryBlobStore;
  const admin = systemPrincipal(TENANT, 'test');
  const writer = { ...admin, capabilities: ['content:read', 'content:write'] } as Principal;

  beforeEach(() => {
    clock = new FakeClock();
    blobs = new MemoryBlobStore(clock);
    uow = new MemoryUnitOfWork({ clock, blobs });
    invoker = new Invoker(buildRegistry(), uow);
  });

  const start = (bytes: number, by: Principal = writer) =>
    invoker.run(useCases.createEpisodeAudio, by, { filename: 'aflevering.mp3', bytes });
  const part = (id: string, index: number, bytes: Uint8Array, by: Principal = writer) =>
    invoker.run(useCases.uploadEpisodeAudio, by, { id, index, bytes: bytesToBase64(bytes) });
  async function upload(file = silentMp3(100)) {
    const { id, parts } = await start(file.length);
    for (let i = 0; i < parts; i++)
      await part(
        id,
        i,
        file.subarray(i * EPISODE_AUDIO_PART_BYTES).slice(0, EPISODE_AUDIO_PART_BYTES)
      );
    return id;
  }
  const used = () => uow.run(admin, (ctx) => ctx.usage.storageBytes());
  const keys = () => [...blobs.blobs.keys()].filter((key) => key.includes('/episode-audio/'));

  async function show() {
    const { id: podcastId, updatedAt } = await invoker.run(useCases.createPodcast, admin, {
      slug: 'show',
      title: { nl: 'Show' },
      category: 'News',
    });
    await invoker.run(useCases.publishPodcast, admin, { podcastId, baseUpdatedAt: updatedAt });
    return podcastId;
  }
  const article = (podcast: object, blocks: object[] = []) =>
    ({
      type: 'article',
      defaultLocale: 'nl',
      locales: ['nl'],
      title: { nl: 'Aflevering' },
      podcast,
      blocks,
    }) as never;
  async function publish(document: never) {
    const { item, revision } = await invoker.run(useCases.createItem, admin, { document });
    const at = { itemId: item.id, revisionId: revision.id, locale: 'nl' };
    await invoker.run(useCases.publishItem, admin, at);
    return at;
  }
  const feed = async () =>
    (await invoker.run(useCases.getPodcastFeed, admin, { podcast: 'show', locale: 'nl' })).episodes;
  const heard = (itemId: string, file: 'episode.mp3' | 'transcript.vtt' = 'episode.mp3') =>
    uow.run(anonymousPrincipal(TENANT, ['content:read']), (ctx) =>
      podcastFile(ctx, { itemId, locale: 'nl', file })
    );

  it('arrives in parts, in order, and is measured with the last one', async () => {
    const file = silentMp3(20_500);
    const { id, ...begun } = await start(file.length);
    expect(begun).toMatchObject({ parts: 2, received: 0, state: 'uploading', seconds: null });
    const [first, last] = [
      file.slice(0, EPISODE_AUDIO_PART_BYTES),
      file.slice(EPISODE_AUDIO_PART_BYTES),
    ];
    await expect(part(id, 1, last)).rejects.toMatchObject({
      code: 'conflict',
      issues: [{ message: 'content.episode-audio.part-order', params: { next: '0' } }],
    });
    await expect(part(id, 0, last)).rejects.toMatchObject({
      issues: [{ message: 'content.episode-audio.part-size' }],
    });
    expect(await part(id, 0, first)).toMatchObject({ received: 1, state: 'uploading' });
    // The answer was lost: the same part again, and never another in its place.
    expect(await part(id, 0, first)).toMatchObject({ received: 1 });
    await expect(
      part(
        id,
        0,
        first.map((b) => b ^ 1)
      )
    ).rejects.toMatchObject({
      code: 'conflict',
      issues: [{ message: 'content.episode-audio.part-differs' }],
    });
    const done = await part(id, 1, last);
    expect(done).toMatchObject({ received: 2, state: 'ready', seconds: 536 });
    expect(await part(id, 1, last)).toEqual(done);
    expect(await invoker.run(useCases.getEpisodeAudio, writer, { id })).toEqual(done);
    await expect(part(id, 2, last)).rejects.toMatchObject({ code: 'conflict' });
  });

  it('refuses what is not an MP3, at its first byte or at its last', async () => {
    const text = new TextEncoder().encode('ID3 is how this text begins, and that is all it has.');
    const other = await start(5);
    await expect(part(other.id, 0, text.slice(4, 9))).rejects.toMatchObject({
      issues: [{ message: 'content.episode-audio.not-mp3' }],
    });
    const named = await start(text.length);
    await expect(part(named.id, 0, text)).rejects.toMatchObject({
      issues: [{ message: 'content.episode-audio.not-mp3' }],
    });
    expect(keys()).toEqual([]);
    await expect(start(512 * 1024 * 1024 + 1)).rejects.toMatchObject({
      issues: [{ message: 'content.episode-audio.too-large' }],
    });
  });

  it('takes its size from the storage at the start and gives it back when it goes', async () => {
    const small = {
      ...writer,
      entitlements: { ...writer.entitlements, 'media.storage_max_bytes': 1000 },
    } as Principal;
    const { id } = await start(900, small);
    expect(await used()).toBe(900);
    await expect(start(101, small)).rejects.toMatchObject({ code: 'limit_exceeded' });
    await invoker.run(useCases.deleteEpisodeAudio, small, { id });
    expect(await used()).toBe(0);
    const reader = { ...writer, capabilities: ['content:read', 'media:write'] } as Principal;
    await expect(start(1, reader)).rejects.toMatchObject({ code: 'forbidden' });
  });

  it('makes an episode without a video, and only once it is ready', async () => {
    const podcastId = await show();
    const { id: unfinished } = await start(1000);
    for (const audioId of [unfinished, exampleId(0xabc)])
      await expect(publish(article({ kind: 'episode', podcastId, audioId }))).rejects.toMatchObject(
        {
          issues: [{ path: 'podcast.audioId', message: 'content.reference.episode-audio-unknown' }],
        }
      );
    await expect(publish(article({ kind: 'episode', podcastId }))).rejects.toMatchObject({
      issues: [{ message: 'content.publish.episode-recording-required' }],
    });
    const audioId = await upload();
    const { itemId } = await publish(article({ kind: 'episode', podcastId, audioId }));
    expect(await feed()).toMatchObject([
      { itemId, bytes: 41_700, seconds: 3, maker: null, transcript: false, chapters: false },
    ]);
    expect(await heard(itemId)).toMatchObject({ kind: 'parts', file: { id: audioId } });
    expect(await heard(itemId, 'transcript.vtt')).toBeNull();
  });

  it('is silent with the article, and the old file with its replacement', async () => {
    const podcastId = await show();
    const [one, two] = [await upload(), await upload(silentMp3(200))];
    const at = await publish(article({ kind: 'episode', podcastId, audioId: one }));
    const before = await heard(at.itemId);
    const { revision } = await invoker.run(useCases.updateItem, admin, {
      itemId: at.itemId,
      baseRevisionId: at.revisionId,
      document: article({ kind: 'episode', podcastId, audioId: two }),
    });
    // A draft changes nothing for a listener.
    expect(await heard(at.itemId)).toEqual(before);
    await invoker.run(useCases.publishItem, admin, { ...at, revisionId: revision.id });
    expect(await heard(at.itemId)).toMatchObject({ file: { id: two } });
    expect(await feed()).toMatchObject([{ guid: `mycel:${at.itemId}:nl`, bytes: 83_400 }]);
    await invoker.run(useCases.unpublishItem, admin, { itemId: at.itemId, locale: 'nl' });
    expect(await heard(at.itemId)).toBeNull();
  });

  it('goes before the audio of its video, and waits rather than fall back to it', async () => {
    const podcastId = await show();
    const store = uow.store.for(TENANT);
    const videoId = exampleId(0xe100);
    store.videos.set(videoId, {
      id: videoId,
      metadata: { title: { nl: 'Video' }, maker: 'Studio' } as never,
      durationSeconds: 60,
      hasSource: true,
      sourceVersion: 1,
      publishedTracks: {},
      trashedAt: null,
    } as never);
    store.videoAudio.push({
      videoId,
      sourceVersion: 1,
      profile: 'mp3-128-1',
      state: 'ready',
      fileId: exampleId(0xe300),
      bytes: 960_000,
      sha256: 'a'.repeat(64),
      durationMs: 60_000,
      updatedAt: clock.now(),
    });
    const audioId = await upload();
    const video = { type: 'video', version: 1, props: { videoId } };
    const { itemId } = await publish(article({ kind: 'episode', podcastId, audioId }, [video]));
    expect(await feed()).toMatchObject([{ bytes: 41_700, maker: null }]);
    const row = store.episodeAudio.get(audioId)!;
    store.episodeAudio.delete(audioId);
    expect(await feed()).toEqual([]);
    expect(await heard(itemId)).toBeNull();
    const { feed: state } = await invoker.run(useCases.getPodcast, admin, {
      podcastId,
      locale: 'nl',
    });
    expect(state).toMatchObject({ episodes: 0, waiting: 1 });
    store.episodeAudio.set(audioId, row);
    expect(await feed()).toHaveLength(1);
  });

  it('is kept while any version names it, and otherwise a day', async () => {
    const podcastId = await show();
    const [kept, loose] = [await upload(), await upload(silentMp3(50))];
    const { id: unfinished } = await start(EPISODE_AUDIO_PART_BYTES + 417);
    const file = silentMp3(Math.ceil(EPISODE_AUDIO_PART_BYTES / 417) + 1);
    await part(unfinished, 0, file.slice(0, EPISODE_AUDIO_PART_BYTES));
    const { item, revision } = await invoker.run(useCases.createItem, admin, {
      document: article({ kind: 'episode', podcastId, audioId: kept }),
    });
    // Only an older version names it now; restoring that one needs the file.
    await invoker.run(useCases.updateItem, admin, {
      itemId: item.id,
      baseRevisionId: revision.id,
      document: article({ kind: 'news', podcastId }),
    });
    await expect(
      invoker.run(useCases.deleteEpisodeAudio, admin, { id: kept })
    ).rejects.toMatchObject({ issues: [{ message: 'content.episode-audio.in-use' }] });
    clock.advance(DAY - 1);
    expect(await sweepMediaOrphans(uow, admin)).toEqual([]);
    clock.advance(DAY);
    const swept = await sweepMediaOrphans(uow, admin);
    expect(swept.map((key) => key.split('/')[3]).sort()).toEqual([loose, unfinished].sort());
    expect(keys().map((key) => key.split('/')[3])).toEqual([kept]);
    expect(await used()).toBe(41_700);
  });

  it('reads as one file, whole and in ranges across its parts', async () => {
    const stored = new MemoryBlobStore(clock);
    const whole = Uint8Array.from({ length: 25 }, (_, i) => i);
    const file = { id: exampleId(1), bytes: 25, partBytes: 10 };
    for (const [i, at] of [0, 10, 20].entries())
      await stored.put(
        `tenants/${TENANT}/episode-audio/${file.id}/000${i}`,
        whole.slice(at, at + 10),
        { contentType: 'audio/mpeg' }
      );
    const source = episodeAudioBlob(stored, TENANT, file);
    expect(await source.head('')).toEqual({ size: 25, contentType: 'audio/mpeg' });
    const read = async (range?: { start: number; end: number }) => {
      const out: number[] = [];
      for await (const chunk of (await source.getStream('', range))!) out.push(...chunk);
      return out;
    };
    expect(await read()).toEqual([...whole]);
    for (let start = 0; start < 25; start++)
      for (let end = start; end < 27; end++)
        expect(await read({ start, end })).toEqual([...whole.slice(start, end + 1)]);
    await stored.delete([`tenants/${TENANT}/episode-audio/${file.id}/0002`]);
    expect(await source.head('')).toBeNull();
  });
});
