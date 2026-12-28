// The audio of a video against Postgres (0114): what the in-memory rows cannot prove. Two attempts
// at once leave one row and one file, the audio counts towards the storage of its own site only,
// the round finds what is owed (a restored video included), the constraints refuse half a record,
// and a purged video takes its row along. Skips without a database; in CI that is a failure.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import {
  AUDIO_PROFILE,
  deriveVideoAudio,
  EXAMPLE_PNG,
  Invoker,
  buildRegistry,
  planMissingAudio,
  systemPrincipal,
  useCases,
  videoAudioFile,
  videoSourceKey,
  type AudioExtractor,
  type Principal,
} from '@mycel/core';
import {
  FakeClock,
  FakeDns,
  FakeInputHasher,
  FakeSigner,
  MemoryBlobStore,
  memoryImageProcessor,
  memoryPlatform,
  runSuffix,
} from '@mycel/core/testing';
import { createDb, createUnitOfWork, uuidv7, uuidv7Ids } from '../index.js';
import { enterTenant } from '../infra/roles.js';
import { closeTenantWork, migrateSchema, requireDatabase, testTenant } from '../testing.js';

const { skip, operator: operatorUrl, app: appUrl } = requireDatabase('app');

describe.skipIf(skip)('the audio of a video over Postgres', () => {
  const operatorDb = createDb(operatorUrl);
  const appDb = createDb(appUrl);
  const run = runSuffix();
  const clock = new FakeClock(new Date());
  const blobs = new MemoryBlobStore(clock, async () => Uint8Array.of(1));
  const uow = createUnitOfWork(appDb, {
    clock,
    ids: uuidv7Ids,
    signer: new FakeSigner(),
    inputHasher: new FakeInputHasher(),
    dns: new FakeDns(),
    platform: memoryPlatform,
    media: { blobs, images: memoryImageProcessor },
  });
  let [a, b]: Principal[] = [];
  const posters = new Map<Principal, string>();

  async function video(site: Principal, { bound = true } = {}) {
    const id = uuidv7();
    await blobs.put(videoSourceKey(site.tenantId, id), Uint8Array.of(9), {
      contentType: 'video/mp4',
    });
    await uow.run(site, async (ctx) => {
      await ctx.videos.insert({
        id,
        posterId: posters.get(site)!,
        metadata: {
          title: { nl: 'Gesprek' },
          maker: 'Mycel',
          licence: { code: 'cc0' },
          watchUrl: null,
        },
        durationSeconds: 1,
        hasSource: true,
        sourceVersion: 1,
        publishedTracks: {},
        createdAt: clock.now(),
        trashedAt: null,
      });
      if (bound) await bind(site, id, ctx.videos);
    });
    return id;
  }
  const bind = (
    _site: Principal,
    videoId: string,
    videos: Parameters<Parameters<typeof uow.run>[1]>[0]['videos']
  ) =>
    videos.saveUpload({
      videoId,
      uploadKey: uuidv7(),
      libraryId: '1',
      providerId: null,
      mp4Height: 360,
      state: 'ready',
      storageBytes: 1,
      durationSeconds: 1,
    });
  const codec: AudioExtractor = {
    async extract(_source, store) {
      await store({ path: 'audio.mp3' });
      return {
        kind: 'done',
        audio: { bytes: 17_000, sha256: 'b'.repeat(64), durationMs: 1000 },
      };
    },
  };
  const derive = (site: Principal, videoId: string) =>
    deriveVideoAudio(
      { uow, principal: site, extractor: codec, signal: new AbortController().signal },
      { videoId, sourceVersion: 1, profile: AUDIO_PROFILE.id }
    );
  const rowsOf = (site: Principal, videoId: string) =>
    uow.run(site, (ctx) => ctx.videoAudio.of(videoId));
  const used = (site: Principal) => uow.run(site, (ctx) => ctx.usage.storageBytes());

  beforeAll(async () => {
    await migrateSchema(operatorUrl);
    const invoker = new Invoker(buildRegistry(), uow);
    const sites = [];
    for (const name of ['a', 'b']) {
      const tenant = await testTenant(operatorDb, `audio-${name}-${run}`);
      const site = systemPrincipal(tenant.id, 'audio-test');
      const poster = await invoker.run(useCases.uploadMedia, site, {
        filename: 'poster.png',
        contentType: 'image/png',
        bytes: EXAMPLE_PNG,
      });
      posters.set(site, poster.id);
      sites.push(site);
    }
    [a, b] = sites;
  });

  afterAll(async () => {
    await closeTenantWork(operatorDb, [a?.tenantId ?? '', b?.tenantId ?? '']);
    await operatorDb.destroy();
    await appDb.destroy();
  });

  it('keeps one row and one file of attempts at the same moment, counted for its own site', async () => {
    const id = await video(a!);
    const before = [await used(a!), await used(b!)];
    await Promise.all([derive(a!, id), derive(a!, id), derive(a!, id)]);
    const rows = await rowsOf(a!, id);
    expect(rows).toMatchObject([{ state: 'ready', bytes: 17_000, durationMs: 1000 }]);
    const files = [...blobs.blobs.keys()].filter((k) => k.includes(id) && videoAudioFile(k));
    expect(files.map(videoAudioFile)).toEqual([rows[0]!.fileId]);
    expect([await used(a!), await used(b!)]).toEqual([before[0]! + 17_000, before[1]]);
    expect(await rowsOf(b!, id)).toEqual([]);

    await uow.run(a!, (ctx) => ctx.videos.update(id, { trashedAt: clock.now() }));
    expect(await used(a!)).toBe(before[0]);
    expect(await rowsOf(a!, id)).toHaveLength(1);
  });

  it('finds a restored video once it is ready again, and makes its audio from the original', async () => {
    const id = await video(b!, { bound: false });
    const owed = () => uow.run(b!, (ctx) => ctx.videoAudio.owed(AUDIO_PROFILE.id));
    expect(await owed()).toEqual([]);
    await uow.run(b!, (ctx) => bind(b!, id, ctx.videos));
    expect(await owed()).toEqual([{ videoId: id, sourceVersion: 1, bytes: null }]);
    expect(await uow.run(b!, planMissingAudio)).toBe(1);
    await derive(b!, id);
    expect(await owed()).toEqual([]);
  });

  it('asks again after what did not fit, last, and never after a refusal', async () => {
    const [large, silent, fresh] = [await video(b!), await video(b!), await video(b!)];
    const settle = (videoId: string, state: 'over-limit' | 'no-audio', bytes: number | null) =>
      uow.run(b!, (ctx) =>
        ctx.videoAudio.save({
          videoId,
          sourceVersion: 1,
          profile: AUDIO_PROFILE.id,
          state,
          fileId: null,
          bytes,
          sha256: null,
          durationMs: null,
          updatedAt: clock.now(),
        })
      );
    await settle(large, 'over-limit', 500);
    await settle(silent, 'no-audio', null);
    expect(await uow.run(b!, (ctx) => ctx.videoAudio.owed(AUDIO_PROFILE.id))).toEqual([
      { videoId: fresh, sourceVersion: 1, bytes: null },
      { videoId: large, sourceVersion: 1, bytes: 500 },
    ]);
    // A refusal cannot carry a size, nor a ready record go without one.
    await expect(settle(silent, 'no-audio', 5)).rejects.toMatchObject({ code: '23514' });
  });

  it('goes with its video when that is purged', async () => {
    const id = await video(a!);
    await derive(a!, id);
    // No role may delete a video yet, so the grant exists for this transaction only.
    await operatorDb
      .transaction()
      .execute(async (trx) => {
        await sql`grant delete on managed_videos, managed_video_uploads to mycel_app`.execute(trx);
        await enterTenant(trx, a!.tenantId);
        await sql`delete from managed_video_uploads where video_id = ${id}`.execute(trx);
        await sql`delete from managed_videos where id = ${id}`.execute(trx);
        const { rows } = await sql`select 1 from managed_video_audio
                                   where video_id = ${id}`.execute(trx);
        expect(rows).toEqual([]);
        throw new Error('undo the grant');
      })
      .catch((e: Error) => expect(e.message).toBe('undo the grant'));
  });
});
