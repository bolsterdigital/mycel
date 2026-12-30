// A podcast (ADR 046) in memory: which articles are episodes, that an episode keeps its GUID, that
// its files answer by the same rule as the feed, and who may change or delete what. The HTTP
// half (HEAD, ranges, a kept ETag after a withdrawal) is apps/web `podcast/files.test.ts`; the
// table in Postgres and its archive are packages/db `portability`.

import { beforeEach, describe, expect, it } from 'vitest';
import { Invoker } from '../../invoke.js';
import type { VideoProvider } from '../../media/ports.js';
import { AUDIO_PROFILE } from '../../media/video-audio.js';
import { anonymousPrincipal, systemPrincipal, type Principal } from '../../principal.js';
import { FakeClock, MemoryBlobStore, MemoryUnitOfWork, TENANT } from '../../testing/index.js';
import { buildRegistry, useCases } from '../../use-cases.js';
import { exampleId } from '../../util/ids.js';
import { episodeEmbed, podcastCoverFile, podcastFile, type PodcastFileName } from './episodes.js';
import { planMissingPodcastCovers, renderPodcastCover } from './cover.js';

const HOUR = 60 * 60 * 1000;
const TRACK = 'WEBVTT\n\n00:00.000 --> 00:02.000\nLangs de rivier.\n';
const CHAPTERS = 'WEBVTT\n\n00:00.000 --> 00:03.000\nAan de oever\n';

/** A PNG header of this size: all the memory image processor reads. */
function png(width: number, height: number): string {
  const bytes = new Uint8Array(24);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  new DataView(bytes.buffer).setUint32(16, width);
  new DataView(bytes.buffer).setUint32(20, height);
  return btoa(String.fromCharCode(...bytes));
}

describe('a podcast', () => {
  let clock: FakeClock;
  let uow: MemoryUnitOfWork;
  let invoker: Invoker;
  let blobs: MemoryBlobStore;
  const admin = systemPrincipal(TENANT, 'test');
  const visitor = anonymousPrincipal(TENANT, ['content:read']);

  beforeEach(async () => {
    clock = new FakeClock();
    blobs = new MemoryBlobStore(clock);
    uow = new MemoryUnitOfWork({
      clock,
      blobs,
      videoProvider: { libraryId: 'lib' } as unknown as VideoProvider,
    });
    invoker = new Invoker(buildRegistry(), uow);
    await plays(true);
  });

  /** The site's own switch for its videos. */
  async function plays(enabled: boolean) {
    const { version, value } = await invoker.run(useCases.getIntegrationSettings, admin, {});
    await invoker.run(useCases.updateIntegrationSettings, admin, {
      baseVersion: version,
      settings: { ...value, 'bunny-stream': { enabled } },
    });
  }

  /** A ready recording with audio, a transcript and chapters in Dutch. */
  function video(n: number, { audio = true } = {}) {
    const id = exampleId(0xe100 + n);
    const store = uow.store.for(TENANT);
    store.videos.set(id, {
      id,
      posterId: exampleId(0xe200 + n),
      metadata: { title: { nl: `Video ${n}` }, maker: 'Studio Oever' } as never,
      durationSeconds: 754,
      hasSource: true,
      sourceVersion: 1,
      publishedTracks: { nl: TRACK },
      publishedChapters: { nl: CHAPTERS },
      createdAt: clock.now(),
      trashedAt: null,
    });
    store.videoUploads.set(id, {
      videoId: id,
      uploadKey: id,
      libraryId: 'lib',
      providerId: id,
      mp4Height: 720,
      state: 'ready',
      storageBytes: 1,
      durationSeconds: 754,
    });
    if (audio)
      store.videoAudio.push({
        videoId: id,
        sourceVersion: 1,
        profile: AUDIO_PROFILE.id,
        state: 'ready',
        fileId: exampleId(0xe300 + n),
        bytes: 12_064_000,
        sha256: 'a'.repeat(64),
        durationMs: 754_300,
        updatedAt: clock.now(),
      });
    return id;
  }

  const writer = { ...admin, capabilities: ['content:read', 'content:write'] } as Principal;

  const make = (slug: string, over: Record<string, unknown> = {}, by: Principal = writer) =>
    invoker.run(useCases.createPodcast, by, {
      slug,
      title: { nl: `Podcast ${slug}`, en: `Show ${slug}` },
      description: { nl: 'Gesprekken aan het water.' },
      category: 'News',
      support: { url: 'https://example.org/steun', label: { nl: 'Steun ons' } },
      ...over,
    });
  const read = async (podcastId: string) =>
    (await invoker.run(useCases.getPodcast, admin, { podcastId, locale: 'nl' })).podcast;

  async function podcast(podcastId: string, enabled = true, by: Principal = admin) {
    const { updatedAt: baseUpdatedAt } = await read(podcastId);
    const change = enabled ? useCases.publishPodcast : useCases.unpublishPodcast;
    return invoker.run(change, by, { podcastId, baseUpdatedAt });
  }

  const document = (slug: string, podcastId: string, videoId: string, over = {}) => ({
    type: 'article',
    defaultLocale: 'nl',
    locales: ['nl', 'en'],
    title: { nl: `NL ${slug}`, en: `EN ${slug}` },
    lead: { nl: `Over ${slug}.`, en: `About ${slug}.` },
    podcast: { kind: 'episode', podcastId },
    blocks: [{ type: 'video', version: 1, props: { videoId } }],
    ...over,
  });

  async function publish(itemId: string, revisionId: string, locales: string[]) {
    for (const locale of locales)
      await invoker.run(useCases.publishItem, admin, { itemId, revisionId, locale });
  }
  async function episode(
    slug: string,
    podcastId: string,
    videoId: string,
    over: Record<string, unknown> = {},
    locales = ['nl']
  ) {
    clock.advance(HOUR);
    const { item, revision } = await invoker.run(useCases.createItem, admin, {
      slug,
      document: document(slug, podcastId, videoId, over) as never,
    });
    await publish(item.id, revision.id, locales);
    return item.id;
  }
  /** Save and publish another version of an article. */
  async function change(itemId: string, next: Record<string, unknown>) {
    const { item } = await invoker.run(useCases.getItem, admin, { itemId });
    const { revision } = await invoker.run(useCases.updateItem, admin, {
      itemId,
      baseRevisionId: item.latestRevisionId,
      document: next as never,
    });
    await publish(itemId, revision.id, ['nl']);
  }

  const feed = (podcast: string, locale = 'nl', by: Principal = visitor) =>
    invoker.run(useCases.getPodcastFeed, by, { podcast, locale });
  const slugs = async (podcast: string, locale = 'nl') =>
    (await feed(podcast, locale)).episodes.map((e) => e.slug);
  const file = (
    itemId: string,
    name: PodcastFileName = 'episode.mp3',
    locale = 'nl',
    by: Principal = visitor
  ) => uow.run(by, (ctx) => podcastFile(ctx, { itemId, locale, file: name }));

  it('lists the public episodes of one podcast and locale, newest first, and nothing else', async () => {
    const [show, other] = [await make('show'), await make('ander')];
    await podcast(show.id);
    const one = await episode('een', show.id, video(1), {}, ['nl', 'en']);
    // The same recording in a second article is an episode of its own.
    const two = await episode('twee', show.id, video(1));
    const closed = {
      elders: await episode('elders', other.id, video(2)),
      concept: await episode('concept', show.id, video(2), {}, []),
      leden: await episode('leden', show.id, video(2), {
        access: { level: 'members', teaser: 'lead' },
      }),
      noindex: await episode('noindex', show.id, video(2), { seo: { noindex: true } }),
      canoniek: await episode('canoniek', show.id, video(2), {
        seo: { canonical: 'https://example.org/x' },
      }),
      nieuws: await episode('nieuws', show.id, video(2), {
        podcast: { kind: 'news', podcastId: show.id },
      }),
      wacht: await episode('wacht', show.id, video(3, { audio: false })),
    };

    const { episodes, ...head } = await feed('show');
    expect(head).toEqual({
      title: 'Podcast show',
      description: 'Gesprekken aan het water.',
      maker: null,
      cover: null,
      category: 'News',
      explicit: false,
      format: 'episodic',
      support: { url: 'https://example.org/steun', label: 'Steun ons' },
    });
    expect(episodes.map((e) => e.slug)).toEqual(['twee', 'een']);
    expect(episodes[1]).toEqual({
      itemId: one,
      slug: 'een',
      guid: `mycel:${one}:nl`,
      title: 'NL een',
      summary: 'Over een.',
      date: expect.any(String),
      bytes: 12_064_000,
      seconds: 754,
      authors: [],
      maker: 'Studio Oever',
      transcript: true,
      chapters: true,
    });
    const english = await feed('show', 'en');
    expect(english.title).toBe('Show show');
    // No track is published in English, and the GUID is the translation's own.
    expect(english.episodes).toMatchObject([
      { slug: 'een', guid: `mycel:${one}:en`, transcript: false, chapters: false },
    ]);

    // What the feed leaves out has no file either, and the other way around.
    for (const id of [one, two]) expect(await file(id)).toMatchObject({ kind: 'blob' });
    for (const [name, id] of Object.entries(closed)) expect(await file(id), name).toBeNull();
    expect(await file(two, 'episode.mp3', 'en')).toBeNull();
    const stranger = anonymousPrincipal('01900000-0000-7000-8000-00000000bbbb', ['content:read']);
    expect(await file(one, 'episode.mp3', 'nl', stranger)).toBeNull();
    await expect(feed('show', 'nl', stranger)).rejects.toMatchObject({ code: 'not_found' });

    const { feed: state } = await invoker.run(useCases.getPodcast, admin, {
      podcastId: show.id,
      locale: 'nl',
    });
    expect(state).toEqual({ cover: 'missing', description: true, episodes: 2, waiting: 1 });
  });

  it('fills the feed past episodes that may not be in it', async () => {
    const show = await make('show');
    await podcast(show.id);
    const first = await episode('eerste', show.id, video(1));
    for (let n = 0; n < 101; n++)
      await episode(`tekst-${n}`, show.id, video(1), { seo: { noindex: true } });
    expect((await feed('show')).episodes.map((e) => e.itemId)).toEqual([first]);
  });

  it('keeps the GUID and the address through a new slug, title and recording', async () => {
    const show = await make('show');
    await podcast(show.id);
    const id = await episode('oud', show.id, video(1));
    const before = (await feed('show')).episodes[0]!;
    await invoker.run(useCases.updateSlug, admin, { itemId: id, slug: 'nieuw' });
    await change(id, document('anders', show.id, video(2)));
    const after = (await feed('show')).episodes[0]!;
    expect(after).toMatchObject({ slug: 'nieuw', title: 'NL anders' });
    expect([after.guid, after.itemId, after.date]).toEqual([
      before.guid,
      before.itemId,
      before.date,
    ]);
  });

  it('closes the feed and every file with the podcast, the article, its link or the video', async () => {
    const [show, other] = [await make('show'), await make('ander')];
    await podcast(show.id);
    const id = await episode('een', show.id, video(1));
    const open = async () => {
      const files = await Promise.all(
        (['episode.mp3', 'transcript.vtt', 'chapters.json'] as const).map(
          async (name) => !!(await file(id, name))
        )
      );
      // The article's metadata names the audio exactly while the address answers.
      const page = await invoker
        .run(useCases.getPublished, visitor, { type: 'article', slug: 'een', locale: 'nl' })
        .catch(() => null);
      expect(page?.feedAudio).toEqual(files[0] ? { bytes: 12_064_000, seconds: 754 } : undefined);
      // So does the player for other sites, which says nothing at all about a closed episode.
      const embed = await uow.run(visitor, (ctx) =>
        episodeEmbed(ctx, { itemId: id, locale: 'nl' })
      );
      expect(embed).toEqual(
        files[0]
          ? {
              slug: 'een',
              title: 'NL een',
              seconds: 754,
              show: { slug: 'show', title: 'Podcast show', cover: null },
            }
          : null
      );
      return files;
    };
    const all = [true, true, true];
    const none = [false, false, false];
    expect(await open()).toEqual(all);

    await podcast(show.id, false);
    expect(await open()).toEqual(none);
    await expect(feed('show')).rejects.toMatchObject({ code: 'not_found' });
    await podcast(show.id);
    expect(await open()).toEqual(all);

    // Moved to a podcast that is off, turned into news, restricted, unindexed, and back.
    for (const over of [
      { podcast: { kind: 'episode', podcastId: other.id } },
      { podcast: { kind: 'news', podcastId: show.id } },
      { access: { level: 'members', teaser: 'lead' } },
      { seo: { noindex: true } },
    ]) {
      await change(id, document('een', show.id, video(1), over));
      expect(await open()).toEqual(none);
      expect(await slugs('show')).toEqual([]);
    }
    await change(id, document('een', show.id, video(1)));
    expect(await open()).toEqual(all);

    const store = uow.store.for(TENANT);
    const row = store.videos.get(video(1))!;
    store.videos.set(row.id, { ...row, trashedAt: clock.now() });
    expect(await open()).toEqual(none);
    // A new original has no audio until the worker made it.
    store.videos.set(row.id, { ...row, sourceVersion: 2 });
    expect(await open()).toEqual(none);
    store.videos.set(row.id, row);

    await invoker.run(useCases.unpublishItem, admin, { itemId: id, locale: 'nl' });
    expect(await open()).toEqual(none);
  });

  it('gives no transcript or chapters while the site plays no video, and still the audio', async () => {
    const show = await make('show');
    await podcast(show.id);
    const id = await episode('een', show.id, video(1));
    expect(await file(id, 'transcript.vtt')).toEqual({ kind: 'text', body: TRACK });
    expect(JSON.parse(((await file(id, 'chapters.json')) as { body: string }).body)).toEqual({
      version: '1.2.0',
      chapters: [{ startTime: 0, endTime: 3, title: 'Aan de oever' }],
    });
    await plays(false);
    expect(await file(id, 'transcript.vtt')).toBeNull();
    expect(await file(id, 'chapters.json')).toBeNull();
    expect(await file(id)).toMatchObject({ kind: 'blob' });
    expect((await feed('show')).episodes[0]).toMatchObject({ transcript: false, chapters: false });
  });

  it('is a draft of an editor until somebody who may publish switches it on', async () => {
    const draft = await make('show', { category: null });
    expect(draft).toMatchObject({ enabled: false, enabledAt: null });
    await expect(feed('show')).rejects.toMatchObject({ code: 'not_found' });
    const update = (by: Principal, over: Record<string, unknown> = {}, base = draft.updatedAt) =>
      invoker.run(useCases.updatePodcast, by, {
        podcastId: draft.id,
        baseUpdatedAt: base,
        title: { nl: 'Show' },
        ...over,
      } as never);

    await expect(podcast(draft.id, true, writer)).rejects.toMatchObject({ code: 'forbidden' });
    await expect(podcast(draft.id)).rejects.toMatchObject({
      issues: [{ message: 'content.podcast.category-required' }],
    });
    for (const [input, message] of [
      [
        { support: { url: 'http://example.org', label: { nl: 'x' } } },
        'content.podcast.support-url',
      ],
      [{ support: { url: 'https://example.org', label: {} } }, 'i18n.localized.empty'],
    ] as const)
      await expect(update(writer, input)).rejects.toMatchObject({ issues: [{ message }] });
    const saved = await update(writer, { slug: 'programma', category: 'News' });
    expect(saved.slug).toBe('programma');
    await expect(update(writer)).rejects.toMatchObject({ code: 'conflict' });

    // On: every change is a publication, and the address stays, also after switching off again.
    const live = await podcast(draft.id);
    expect(live.enabledAt).toBe(live.updatedAt);
    await expect(update(writer, { category: 'News' }, live.updatedAt)).rejects.toMatchObject({
      issues: [{ message: 'content.podcast.on-needs-publish' }],
    });
    await expect(
      update(admin, { category: 'News', slug: 'anders' }, live.updatedAt)
    ).rejects.toMatchObject({ issues: [{ message: 'content.podcast.slug-fixed' }] });
    await expect(update(admin, { category: null }, live.updatedAt)).rejects.toMatchObject({
      issues: [{ message: 'content.podcast.category-required' }],
    });
    await update(admin, { category: 'News', explicit: true }, live.updatedAt);
    expect((await feed('programma')).explicit).toBe(true);
    const off = await podcast(draft.id, false);
    await expect(
      update(writer, { category: 'News', slug: 'anders' }, off.updatedAt)
    ).rejects.toMatchObject({ issues: [{ message: 'content.podcast.slug-fixed' }] });
    await expect(make('programma')).rejects.toMatchObject({ code: 'conflict' });
  });

  it('can be deleted only while no article names it, the trash included', async () => {
    const show = await make('show');
    const save = (podcastLink: object) =>
      invoker.run(useCases.createItem, admin, {
        slug: 'een',
        document: document('een', show.id, video(1), { podcast: podcastLink }) as never,
      });
    await expect(save({ kind: 'news', podcastId: exampleId(0xffff) })).rejects.toMatchObject({
      issues: [{ message: 'content.reference.podcast-unknown' }],
    });
    const { item } = await save({ kind: 'news', podcastId: show.id });
    const remove = (by: Principal = writer) =>
      invoker.run(useCases.deletePodcast, by, { podcastId: show.id });
    const inUse = { code: 'conflict', issues: [{ message: 'content.podcast.in-use' }] };
    await expect(remove()).rejects.toMatchObject(inUse);
    await invoker.run(useCases.deleteItem, admin, { itemId: item.id });
    await expect(remove()).rejects.toMatchObject(inUse);
    await invoker.run(useCases.restoreItem, admin, { itemId: item.id });
    // An older revision that names it does not hold it.
    await invoker.run(useCases.updateItem, admin, {
      itemId: item.id,
      baseRevisionId: item.latestRevisionId,
      document: document('een', show.id, video(1), { podcast: undefined }) as never,
    });
    await podcast(show.id);
    await expect(remove()).rejects.toMatchObject({ code: 'forbidden' });
    await remove(admin);
    await expect(read(show.id)).rejects.toMatchObject({ code: 'not_found' });
  });

  it('refuses an episode without a recording and an edition in a podcast', async () => {
    const show = await make('show');
    const empty = { blocks: [] };
    const saved = await invoker.run(useCases.createItem, admin, {
      slug: 'leeg',
      document: document('leeg', show.id, video(1), empty) as never,
    });
    await expect(publish(saved.item.id, saved.revision.id, ['nl'])).rejects.toMatchObject({
      issues: [{ message: 'content.publish.episode-recording-required' }],
    });
    const news = await episode('nieuws', show.id, video(1), {
      ...empty,
      podcast: { kind: 'news', podcastId: show.id },
    });
    expect(news).toBeTruthy();
    await expect(
      invoker.run(useCases.createItem, admin, {
        slug: 'editie',
        document: document('editie', show.id, video(1), { profile: 'edition' }) as never,
      })
    ).rejects.toMatchObject({ issues: [{ message: 'content.podcast.on-edition' }] });
    for (const link of [
      { kind: 'news', podcastId: show.id, season: 1 },
      { kind: 'episode', podcastId: show.id, season: 0 },
    ])
      await expect(
        invoker.run(useCases.createItem, admin, {
          slug: 'fout',
          document: document('fout', show.id, video(1), { podcast: link }) as never,
        })
      ).rejects.toMatchObject({ code: 'invalid_input' });
  });

  it('shows its page with episodes, teasers and news while it is on', async () => {
    const show = await make('show', { maker: 'Studio Oever', format: 'serial' });
    const page = (over: object = {}, locale = 'nl') =>
      invoker.run(useCases.getPublicPodcast, visitor, { slug: 'show', locale, ...over });
    const names = async () =>
      (await invoker.run(useCases.listPublicPodcasts, visitor, { locale: 'en' })).podcasts;
    const shown = async (slug: string) =>
      (await invoker.run(useCases.getPublished, visitor, { type: 'article', slug, locale: 'nl' }))
        .podcast;
    // The profile an editor chose before does not matter: an episode is a recording.
    await episode('een', show.id, video(1), {
      presentation: { profile: 'post' },
      podcast: { kind: 'episode', podcastId: show.id, season: 2, number: 5 },
    });
    await expect(page()).rejects.toMatchObject({ code: 'not_found' });
    expect([await names(), await shown('een')]).toEqual([[], undefined]);

    await podcast(show.id);
    await episode('leden', show.id, video(1), { access: { level: 'members', teaser: 'lead' } });
    await episode('bericht', show.id, video(1), {
      blocks: [],
      podcast: { kind: 'news', podcastId: show.id },
    });
    const first = await page({ limit: 1 });
    expect(first.podcast).toMatchObject({ title: 'Podcast show', maker: 'Studio Oever' });
    expect(first.episodes).toMatchObject([{ slug: 'leden', restricted: true }]);
    expect(first.news.map((n) => n.slug)).toEqual(['bericht']);
    expect(first.nextOffset).toBe(1);
    const second = await page({ limit: 1, offset: 1 });
    expect(second).toMatchObject({
      episodes: [{ slug: 'een', season: 2, number: 5, recording: { seconds: 754 } }],
      news: [],
      nextOffset: null,
    });
    await expect(page({ offset: 9 })).rejects.toMatchObject({ code: 'not_found' });
    expect(await names()).toMatchObject([{ slug: 'show', title: 'Show show', description: null }]);
    // An episode is drawn with the show around it, so it carries where to follow and support it.
    expect(await shown('een')).toEqual({
      kind: 'episode',
      slug: 'show',
      title: 'Podcast show',
      season: 2,
      number: 5,
      links: [],
      support: { url: 'https://example.org/steun', label: 'Steun ons' },
    });
    expect(await shown('bericht')).toEqual({ kind: 'news', slug: 'show', title: 'Podcast show' });
    expect(await feed('show')).toMatchObject({
      maker: 'Studio Oever',
      format: 'serial',
      episodes: [{ slug: 'een', season: 2, number: 5 }],
    });
  });

  it('draws the square cover in a job and names it once it is there', async () => {
    const upload = (name: string, w: number, h: number) =>
      invoker.run(useCases.uploadMedia, admin, {
        filename: `${name}.png`,
        contentType: 'image/png',
        bytes: png(w, h),
      });
    const [small, large] = [await upload('klein', 3000, 1399), await upload('groot', 4000, 1400)];
    const show = await make('show', { imageId: small.id });
    await podcast(show.id);
    const cover = async () =>
      (await invoker.run(useCases.getPodcast, admin, { podcastId: show.id, locale: 'nl' })).feed
        .cover;
    const draw = () => uow.run(admin, (ctx) => renderPodcastCover(ctx, { podcastId: show.id }));
    const drawn = () => [...blobs.blobs.keys()].filter((key) => key.includes('podcast-covers'));
    expect(await cover()).toBe('too-small');
    await draw();
    expect(drawn()).toEqual([]);

    const current = await read(show.id);
    await invoker.run(useCases.updatePodcast, admin, {
      podcastId: show.id,
      baseUpdatedAt: current.updatedAt,
      title: current.title,
      category: current.category,
      imageId: large.id,
    });
    expect(await cover()).toBe('pending');
    expect((await feed('show')).cover).toBeNull();
    await draw();
    expect(await cover()).toBe('ready');
    const fingerprint = (await feed('show')).cover!;
    const served = (print: string) =>
      uow.run(visitor, (ctx) => podcastCoverFile(ctx, { podcast: 'show', fingerprint: print }));
    expect(await served(fingerprint)).toMatchObject({ kind: 'blob', key: drawn()[0] });
    expect(await served('0'.repeat(24))).toBeNull();
    const itemId = await episode('een', show.id, video(1));
    const embed = await uow.run(visitor, (ctx) => episodeEmbed(ctx, { itemId, locale: 'nl' }));
    expect(embed?.show.cover).toBe(fingerprint);

    // A moved focal point is another picture: the hourly round finds it and the old one goes.
    await invoker.run(useCases.updateMedia, admin, { id: large.id, focal: { x: 0, y: 0 } });
    expect(await served(fingerprint)).toBeNull();
    clock.advance(HOUR);
    await uow.run(admin, (ctx) => planMissingPodcastCovers(ctx));
    await draw();
    expect(drawn()).toHaveLength(1);
    expect(drawn()[0]).not.toContain(fingerprint);
    expect(await uow.run(admin, planMissingPodcastCovers)).toBe(0);

    // Off: the address closes at once and the job takes the file away.
    const print = (await feed('show')).cover!;
    await podcast(show.id, false);
    expect(await served(print)).toBeNull();
    await draw();
    expect(drawn()).toEqual([]);
  });
});
