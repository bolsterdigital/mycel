// The rules around the audio of a video (ADR 040 rule 2) with a codec that only pretends: when it
// is planned, which attempt wins, what a refusal means and what the sweep takes. The real codec
// and its sandbox are proven in the image (scripts/audio-proof.mjs), the rows in packages/db.

import { describe, expect, it } from 'vitest';
import {
  AUDIO_PROFILE,
  deriveVideoAudio,
  ORPHAN_AGE_MS,
  planMissingAudio,
  readyAudio,
  sweepMediaOrphans,
  systemPrincipal,
  videoAudioFile,
  videoAudioKey,
  videoSourceKey,
  type AudioExtractor,
  type Principal,
  type UnitOfWork,
} from '../index.js';
import {
  FakeClock,
  MemoryBlobStore,
  MemoryUnitOfWork,
  principal,
  TENANT,
} from '../testing/index.js';

const SHA = 'a'.repeat(64);
const mp3 = Uint8Array.of(0xff, 0xfb, 1, 2);
const id = (n: number) => `0a000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

async function site(videos = 1) {
  const clock = new FakeClock();
  const blobs = new MemoryBlobStore(clock, async () => mp3);
  const uow = new MemoryUnitOfWork({ clock, blobs });
  const admin = systemPrincipal(TENANT, 'audio-test');
  for (let n = 1; n <= videos; n++) {
    await blobs.put(videoSourceKey(TENANT, id(n)), Uint8Array.of(n), { contentType: 'video/mp4' });
    await uow.run(admin, async (ctx) => {
      await ctx.videos.insert({
        id: id(n),
        posterId: id(99),
        metadata: { title: {}, maker: 'Mycel', licence: { code: 'cc0' }, watchUrl: null },
        durationSeconds: 10,
        hasSource: true,
        sourceVersion: 1,
        publishedTracks: {},
        createdAt: new Date(clock.now().getTime() + n),
        trashedAt: null,
      });
      await ctx.videos.saveUpload({
        videoId: id(n),
        uploadKey: id(100 + n),
        libraryId: '1',
        providerId: null,
        mp4Height: 360,
        state: 'ready',
        storageBytes: 1,
        durationSeconds: 10,
      });
    });
  }
  const job = (n = 1, sourceVersion = 1) => ({
    videoId: id(n),
    sourceVersion,
    profile: AUDIO_PROFILE.id,
  });
  const run = (
    extractor: AudioExtractor,
    { as = admin, payload = job(), signal = new AbortController().signal } = {}
  ) => deriveVideoAudio({ uow, principal: as, extractor, signal }, payload);
  const audioKeys = () => [...blobs.blobs.keys()].filter((key) => videoAudioFile(key));
  const rows = () => uow.store.for(TENANT).videoAudio;
  const video = (n = 1) => uow.store.for(TENANT).videos.get(id(n))!;
  return { clock, blobs, uow, admin, job, run, audioKeys, rows, video };
}

/** A codec that answers `bytes` of audio; `during` runs after the file was stored. */
const codec = (
  bytes = 160_000,
  during: () => Promise<unknown> = async () => {}
): AudioExtractor => ({
  async extract(_source, store) {
    await store({ path: 'audio.mp3' });
    await during();
    return { kind: 'done', audio: { bytes, sha256: SHA, durationMs: 10_000 } };
  },
});
const refusing = (reason: 'no-audio' | 'failed'): AudioExtractor => ({
  extract: async () => ({ kind: 'refused', reason }),
});
const limited = (max: number): Principal =>
  principal({ entitlements: { 'media.storage_max_bytes': max } });

describe('the audio of a video', () => {
  it('is one private file with its facts on record, and a repeated job makes no second', async () => {
    const { uow, admin, run, audioKeys, rows, video } = await site();
    expect(await run(codec())).toEqual({});
    const audio = await uow.run(admin, (ctx) => readyAudio(ctx, video()));
    expect(audio).toMatchObject({
      sourceVersion: 1,
      profile: AUDIO_PROFILE.id,
      bytes: 160_000,
      sha256: SHA,
      durationMs: 10_000,
    });
    expect(audioKeys()).toEqual([videoAudioKey(TENANT, id(1), audio!.fileId!)]);
    expect(await uow.run(admin, (ctx) => ctx.usage.storageBytes())).toBe(160_000);

    await run({ extract: () => Promise.reject(new Error('decoded again')) });
    expect(rows()).toHaveLength(1);
  });

  it('keeps the attempt that committed first and removes the file of the other', async () => {
    const { run, audioKeys, rows } = await site();
    await run(codec(160_000, () => run(codec(150_000))));
    expect(rows()).toMatchObject([{ state: 'ready', bytes: 150_000 }]);
    expect(audioKeys()).toEqual([videoAudioKey(TENANT, id(1), rows()[0]!.fileId!)]);
  });

  it('leaves nothing when the lease was lost, the codec broke or the video went away', async () => {
    const { run, audioKeys, rows, video } = await site();
    const lost = new AbortController();
    const leaving = codec(1, async () => lost.abort(new Error('another run owns this job now')));
    await expect(run(leaving, { signal: lost.signal })).rejects.toThrow('another run');
    const broken = codec(1, () => Promise.reject(new Error('disk full')));
    await expect(run(broken)).rejects.toThrow('disk full');
    const trashing = codec(1, async () => {
      const store = video();
      store.trashedAt = new Date();
    });
    expect(await run(trashing)).toEqual({});
    expect([audioKeys(), rows()]).toEqual([[], []]);
  });

  it('leaves the file to the sweep when the answer to its commit never came', async () => {
    const { uow, admin, job, audioKeys, rows } = await site();
    let runs = 0;
    const cut: UnitOfWork = {
      async run(as, work) {
        const answer = await uow.run(as, work);
        if (++runs === 2) throw new Error('connection lost');
        return answer;
      },
    };
    const signal = new AbortController().signal;
    const deps = { uow: cut, principal: admin, extractor: codec(), signal };
    await expect(deriveVideoAudio(deps, job())).rejects.toThrow('connection lost');
    expect(audioKeys().map(videoAudioFile)).toEqual([rows()[0]!.fileId]);
  });

  it('is made anew for another original, and only then lets the old one go', async () => {
    const { run, job, audioKeys, rows, video, uow, admin } = await site();
    await run(codec());
    video().sourceVersion = 2;
    expect(await uow.run(admin, (ctx) => readyAudio(ctx, video()))).toBeNull();
    // The job of the old original has nothing left to do.
    expect(await run(refusing('failed'))).toEqual({});
    await run(codec(170_000), { payload: job(1, 2) });
    expect(rows()).toMatchObject([{ sourceVersion: 2, state: 'ready' }]);
    expect(audioKeys()).toHaveLength(1);
  });

  it('hands a recording without sound to the administrators once, without a ready record', async () => {
    const { run, rows, uow, admin, audioKeys } = await site();
    expect(await run(refusing('no-audio'))).toEqual({ refused: expect.stringMatching(/no sound/) });
    expect(rows()).toMatchObject([{ state: 'no-audio', fileId: null }]);
    expect(audioKeys()).toEqual([]);
    expect(await uow.run(admin, planMissingAudio)).toBe(0);
  });

  it('stays within the storage of the site, before decoding and with the real size', async () => {
    const { run, rows, uow, audioKeys } = await site();
    const never: AudioExtractor = { extract: () => Promise.reject(new Error('decoded')) };
    const refused = { refused: expect.stringMatching(/does not fit/) };
    expect(await run(never, { as: limited(100_000) })).toEqual(refused);
    // Ten seconds should take 160,000 bytes; this file turns out larger than what is left.
    expect(await run(codec(200_000), { as: limited(180_000) })).toEqual(refused);
    expect(rows()).toMatchObject([{ state: 'over-limit', bytes: 200_000 }]);
    expect(audioKeys()).toEqual([]);

    expect(await uow.run(limited(199_999), planMissingAudio)).toBe(0);
    expect(await uow.run(limited(200_000), planMissingAudio)).toBe(1);
    await run(codec(200_000), { as: limited(200_000) });
    expect(rows()).toMatchObject([{ state: 'ready' }]);
  });

  it('catches up a few videos per round, past those whose job waits for somebody', async () => {
    const { uow, admin, video } = await site(12);
    video(12).trashedAt = new Date();
    const round = () => uow.run(admin, planMissingAudio);
    // Eleven are owed. The jobs of the first round stay open, and do not hold up the next.
    expect([await round(), await round(), await round(), await round()]).toEqual([5, 5, 1, 0]);
    expect(uow.store.jobs[0]).toMatchObject({
      type: 'video.audio',
      key: `video.audio:${id(1)}:1:${AUDIO_PROFILE.id}`,
    });
  });

  it('loses the files no video names to the sweep after a day, never the original', async () => {
    const { run, uow, admin, clock, blobs, rows, audioKeys } = await site();
    await run(codec());
    const kept = audioKeys();
    await blobs.put(videoAudioKey(TENANT, id(1), id(7)), mp3, { contentType: 'audio/mpeg' });
    expect(await sweepMediaOrphans(uow, admin)).toEqual([]);
    clock.advance(ORPHAN_AGE_MS + 1);
    expect(await sweepMediaOrphans(uow, admin)).toEqual([videoAudioKey(TENANT, id(1), id(7))]);
    expect(audioKeys()).toEqual(kept);
    // A purged video takes its row along (0114); its file follows.
    rows().length = 0;
    expect(await sweepMediaOrphans(uow, admin)).toEqual(kept);
    expect([...blobs.blobs.keys()]).toEqual([videoSourceKey(TENANT, id(1))]);
  });
});
