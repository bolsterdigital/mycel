// Listening to a recording on its page (ADR 040, amendment) and playing one that is not public
// (ADR 039, amendment 2026-12-31), in memory. The play grant carries the recording's own sound; the
// test ADR 040 asks of every grant: grant, withdraw, then the kept address refuses. An unrelated
// edit does not cut a listener off, a new original does, and an episode with an MP3 of its own
// offers that instead. A restricted placement plays for a reader with access, in their session
// alone. The bytes and headers are the browser suite's.
import { beforeEach, describe, expect, it } from 'vitest';
import {
  anonymousPrincipal,
  buildRegistry,
  grantVideo,
  ingest,
  Invoker,
  readerPrincipal,
  readVideoAudio,
  readVideoTrack,
  SupporterEvent,
  systemPrincipal,
  useCases,
  videoAudioKey,
  type Principal,
  type VideoProvider,
} from '../index.js';
import {
  FakeClock,
  MemoryBlobStore,
  MemoryUnitOfWork,
  silentMp3,
  TENANT,
} from '../testing/index.js';
import { exampleId } from '../util/ids.js';
import { bytesToBase64 } from '../util/bytes.js';
import { AUDIO_PROFILE } from './video-audio.js';

const HOUR = 3600;
const VIDEO = exampleId(0xe101);
const TRACK = 'WEBVTT\n\n00:00.000 --> 00:02.000\nRivier\n';

describe('the sound of a recording on its page', () => {
  let clock: FakeClock;
  let uow: MemoryUnitOfWork;
  let invoker: Invoker;
  const admin = systemPrincipal(TENANT, 'test');
  const visitor = anonymousPrincipal(TENANT, ['content:read', 'media:read']);
  const target = { type: 'article' as const, slug: 'gesprek', locale: 'nl', block: 'film' };

  const sound = (sourceVersion: number, durationMs = 754_300) =>
    ({
      videoId: VIDEO,
      sourceVersion,
      profile: AUDIO_PROFILE.id,
      state: 'ready',
      fileId: exampleId(0xe300 + sourceVersion),
      bytes: 12_064_000,
      sha256: String(sourceVersion).repeat(64),
      durationMs,
      updatedAt: clock.now(),
    }) as const;

  beforeEach(async () => {
    clock = new FakeClock();
    uow = new MemoryUnitOfWork({
      clock,
      blobs: new MemoryBlobStore(clock),
      videoProvider: {
        libraryId: 'lib',
        playbackOrigin: 'https://tenant.b-cdn.net',
        signPlayback: () => ({ hls: 'https://tenant.b-cdn.net/a.m3u8', mp4: 'https://x/a.mp4' }),
      } as unknown as VideoProvider,
    });
    invoker = new Invoker(buildRegistry(), uow);
    await plays(true);
    const store = uow.store.for(TENANT);
    store.videos.set(VIDEO, {
      id: VIDEO,
      posterId: exampleId(0xe201),
      metadata: { title: { nl: 'Gesprek' }, maker: 'Studio Oever' } as never,
      durationSeconds: 754,
      hasSource: true,
      sourceVersion: 1,
      publishedTracks: { nl: TRACK },
      publishedChapters: {},
      createdAt: clock.now(),
      trashedAt: null,
    });
    store.videoUploads.set(VIDEO, {
      videoId: VIDEO,
      uploadKey: VIDEO,
      libraryId: 'lib',
      providerId: VIDEO,
      mp4Height: 720,
      state: 'ready',
      storageBytes: 1,
      durationSeconds: 754,
    });
    store.videoAudio.push(sound(1));
  });

  async function plays(enabled: boolean) {
    const { version, value } = await invoker.run(useCases.getIntegrationSettings, admin, {});
    await invoker.run(useCases.updateIntegrationSettings, admin, {
      baseVersion: version,
      settings: { ...value, 'bunny-stream': { enabled } },
    });
  }

  const article = (over: object = {}) =>
    ({
      type: 'article',
      defaultLocale: 'nl',
      locales: ['nl'],
      title: { nl: 'Gesprek' },
      presentation: { profile: 'media' },
      blocks: [{ id: 'film', type: 'video', version: 1, props: { videoId: VIDEO } }],
      ...over,
    }) as never;
  async function publish(document = article()) {
    const { item, revision } = await invoker.run(useCases.createItem, admin, {
      slug: target.slug,
      document,
    });
    await invoker.run(useCases.publishItem, admin, {
      itemId: item.id,
      revisionId: revision.id,
      locale: 'nl',
    });
    return item.id;
  }
  async function republish(itemId: string, document: never) {
    const { item } = await invoker.run(useCases.getItem, admin, { itemId });
    const { revision } = await invoker.run(useCases.updateItem, admin, {
      itemId,
      baseRevisionId: item.latestRevisionId,
      document,
    });
    await invoker.run(useCases.publishItem, admin, {
      itemId,
      revisionId: revision.id,
      locale: 'nl',
    });
  }

  type Signed = { expires: number; signature: string };
  const grant = (by: Principal = visitor) => uow.run(by, (ctx) => grantVideo(ctx, target));
  const listen = (audio: Signed, by: Principal = visitor, over: Partial<typeof target> = {}) =>
    uow.run(by, (ctx) =>
      readVideoAudio(ctx, { ...target, ...over }, audio.expires, audio.signature)
    );

  it('comes with the grant of the video, for twice its length and an hour at least', async () => {
    await publish();
    const g = (await grant())!;
    expect(g.audio).toMatchObject({ seconds: 754 });
    expect(g.audio!.expires - g.issued).toBe(HOUR);
    expect(await listen(g.audio!)).toEqual({
      kind: 'blob',
      key: videoAudioKey(TENANT, VIDEO, exampleId(0xe301)),
      version: '1'.repeat(64),
    });
    // The signature is for this placement and this end, and is not that of the captions.
    expect(await listen(g.audio!, visitor, { block: 'ander' })).toBeNull();
    expect(await listen({ ...g.audio!, expires: g.audio!.expires + 1 })).toBeNull();
    expect(await listen(g.track!)).toBeNull();
    clock.advance(HOUR * 1000);
    expect(await listen(g.audio!)).toBeNull();
    uow.store.for(TENANT).videoAudio = [sound(1, 3 * HOUR * 1000)];
    const long = (await grant())!;
    expect(long.audio!.expires - long.issued).toBe(6 * HOUR);
  });

  it('plays on after an unrelated edit, and stops after a new original', async () => {
    const itemId = await publish();
    const { audio } = (await grant())!;
    await republish(itemId, article({ title: { nl: 'Een andere kop' } }));
    expect(await listen(audio!)).not.toBeNull();
    const store = uow.store.for(TENANT);
    store.videos.get(VIDEO)!.sourceVersion = 2;
    expect(await listen(audio!)).toBeNull();
    expect((await grant())!.audio).toBeNull();
    store.videoAudio.push(sound(2));
    expect(await listen(audio!)).toBeNull();
    expect(await listen((await grant())!.audio!)).toMatchObject({ version: '2'.repeat(64) });
  });

  it('closes when the article is withdrawn or restricted, or the site plays no video', async () => {
    const itemId = await publish();
    const { audio } = (await grant())!;
    await plays(false);
    expect(await listen(audio!)).toBeNull();
    await plays(true);
    expect(await listen(audio!)).not.toBeNull();
    await republish(itemId, article({ access: { level: 'members', teaser: { blocks: 1 } } }));
    expect(await listen(audio!)).toBeNull();
    expect(await grant()).toBeNull();
    await republish(itemId, article());
    await invoker.run(useCases.unpublishItem, admin, { itemId, locale: 'nl' });
    expect(await listen(audio!)).toBeNull();
  });

  it('gives way to the MP3 an episode has of its own', async () => {
    const show = await invoker.run(useCases.createPodcast, admin, {
      slug: 'show',
      title: { nl: 'Show' },
      category: 'News',
    });
    const itemId = await publish(article({ podcast: { kind: 'episode', podcastId: show.id } }));
    const { audio } = (await grant())!;
    expect(audio).not.toBeNull();
    const file = silentMp3(100);
    const { id: audioId } = await invoker.run(useCases.createEpisodeAudio, admin, {
      filename: 'eigen.mp3',
      bytes: file.length,
    });
    await invoker.run(useCases.uploadEpisodeAudio, admin, {
      id: audioId,
      index: 0,
      bytes: bytesToBase64(file),
    });
    await republish(itemId, article({ podcast: { kind: 'episode', podcastId: show.id, audioId } }));
    expect((await grant())!.audio).toBeNull();
    expect(await listen(audio!)).toBeNull();
  });

  describe('of an article for members', () => {
    async function reader(email: string) {
      await uow.run(admin, (ctx) =>
        ingest(
          ctx,
          SupporterEvent.parse({
            schema: 'wings.supporter-event.v1',
            id: `seen-${email}`,
            type: 'newsletter.subscribed',
            email,
            occurred_at: clock.now().toISOString(),
            source: 'test',
            source_site: 'urn:mycel:test',
            source_ref: email,
            props: { list: 'news' },
          })
        )
      );
      const { id: supporterId } = await invoker.run(useCases.getSupporter, admin, { email });
      const id = uow.ids.next();
      const row = {
        id,
        supporterId,
        createdAt: clock.now(),
        expiresAt: new Date(clock.now().getTime() + 12 * HOUR * 1000),
        revokedAt: null,
      };
      await uow.run(admin, (ctx) => ctx.readerSessions.insert(row));
      return { id, as: readerPrincipal(TENANT, id) };
    }
    const track = (sig: Signed, by: Principal) =>
      uow.run(by, (ctx) => readVideoTrack(ctx, target, sig.expires, sig.signature));

    it('plays and sounds for a reader with access, in their session alone', async () => {
      await publish(article({ access: { level: 'members', teaser: { blocks: 1 } } }));
      const [sam, kim] = [await reader('sam@example.org'), await reader('kim@example.org')];
      // The teaser shows the recording's block; it still grants a visitor nothing.
      expect(await grant()).toBeNull();
      expect(await grant(admin)).toBeNull();
      const g = (await grant(sam.as))!;
      expect(g.hls).toContain('.m3u8');
      expect(await listen(g.audio!, sam.as)).not.toBeNull();
      expect(await track(g.track!, sam.as)).toBe(TRACK);
      for (const other of [visitor, kim.as]) {
        expect(await listen(g.audio!, other)).toBeNull();
        expect(await track(g.track!, other)).toBeNull();
      }
      const session = uow.store.for(TENANT).readerSessions.get(sam.id)!;
      session.revokedAt = clock.now();
      expect(await grant(sam.as)).toBeNull();
      expect(await listen(g.audio!, sam.as)).toBeNull();
      expect(await track(g.track!, sam.as)).toBeNull();
    });

    it('opens nothing with a grant from when it was public', async () => {
      const itemId = await publish();
      const open = (await grant())!;
      const sam = await reader('sam@example.org');
      await republish(itemId, article({ access: { level: 'members', teaser: { blocks: 1 } } }));
      expect(await listen(open.audio!, sam.as)).toBeNull();
      expect(await listen((await grant(sam.as))!.audio!, sam.as)).not.toBeNull();
    });
  });
});
