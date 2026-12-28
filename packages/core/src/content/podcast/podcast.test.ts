// The podcast of a section (ADR 040) in memory: which articles are episodes, that an episode keeps
// its GUID, that its files answer by the same rule as the feed, and who may switch it on. The HTTP
// half (HEAD, ranges, a kept ETag after a withdrawal) is apps/web `podcast/files.test.ts`; the
// column in Postgres and its archive are packages/db `portability`.

import { beforeEach, describe, expect, it } from 'vitest';
import { Invoker } from '../../invoke.js';
import type { VideoProvider } from '../../media/ports.js';
import { AUDIO_PROFILE } from '../../media/video-audio.js';
import { anonymousPrincipal, systemPrincipal, type Principal } from '../../principal.js';
import { FakeClock, MemoryBlobStore, MemoryUnitOfWork, TENANT } from '../../testing/index.js';
import { buildRegistry, useCases } from '../../use-cases.js';
import { exampleId } from '../../util/ids.js';
import { podcastCoverFile, podcastFile, type PodcastFileName } from './episodes.js';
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

describe('the podcast of a section', () => {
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

  const makeSection = (slug: string, over: Record<string, unknown> = {}) =>
    invoker.run(useCases.createSection, admin, {
      slug,
      title: { nl: `Rubriek ${slug}`, en: `Section ${slug}` },
      description: { nl: 'Gesprekken aan het water.' },
      ...over,
    });

  async function podcast(sectionId: string, enabled = true, by: Principal = admin) {
    const { updatedAt } = await invoker.run(useCases.getSection, admin, { sectionId });
    return invoker.run(useCases.updatePodcast, by, {
      sectionId,
      baseUpdatedAt: updatedAt,
      podcast: {
        enabled,
        category: 'News',
        support: { url: 'https://example.org/steun', label: { nl: 'Steun ons' } },
      },
    });
  }

  const document = (slug: string, sectionId: string, videoId: string, over = {}) => ({
    type: 'article',
    defaultLocale: 'nl',
    locales: ['nl', 'en'],
    title: { nl: `NL ${slug}`, en: `EN ${slug}` },
    lead: { nl: `Over ${slug}.`, en: `About ${slug}.` },
    presentation: { profile: 'media' },
    sectionId,
    blocks: [{ type: 'video', version: 1, props: { videoId } }],
    ...over,
  });

  async function publish(itemId: string, revisionId: string, locales: string[]) {
    for (const locale of locales)
      await invoker.run(useCases.publishItem, admin, { itemId, revisionId, locale });
  }
  async function episode(
    slug: string,
    sectionId: string,
    videoId: string,
    over: Record<string, unknown> = {},
    locales = ['nl']
  ) {
    clock.advance(HOUR);
    const { item, revision } = await invoker.run(useCases.createItem, admin, {
      slug,
      document: document(slug, sectionId, videoId, over) as never,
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

  const feed = (section: string, locale = 'nl', by: Principal = visitor) =>
    invoker.run(useCases.getPodcastFeed, by, { section, locale });
  const slugs = async (section: string, locale = 'nl') =>
    (await feed(section, locale)).episodes.map((e) => e.slug);
  const file = (
    itemId: string,
    name: PodcastFileName = 'episode.mp3',
    locale = 'nl',
    by: Principal = visitor
  ) => uow.run(by, (ctx) => podcastFile(ctx, { itemId, locale, file: name }));

  it('lists the public episodes of one section and locale, newest first, and nothing else', async () => {
    const [show, other] = [await makeSection('show'), await makeSection('ander')];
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
      post: await episode('post', show.id, video(2), { presentation: { profile: 'post' } }),
      wacht: await episode('wacht', show.id, video(3, { audio: false })),
    };

    const { episodes, ...head } = await feed('show');
    expect(head).toEqual({
      title: 'Rubriek show',
      description: 'Gesprekken aan het water.',
      cover: null,
      category: 'News',
      explicit: false,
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
    expect(english.title).toBe('Section show');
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
      sectionId: show.id,
      locale: 'nl',
    });
    expect(state).toEqual({ cover: 'missing', description: true, episodes: 2, waiting: 1 });
  });

  it('fills the feed past articles that are no episode', async () => {
    const show = await makeSection('show');
    await podcast(show.id);
    const first = await episode('eerste', show.id, video(1));
    for (let n = 0; n < 101; n++)
      await episode(`tekst-${n}`, show.id, video(1), { presentation: { profile: 'post' } });
    expect((await feed('show')).episodes.map((e) => e.itemId)).toEqual([first]);
  });

  it('keeps the GUID and the address through a new slug, title and recording', async () => {
    const show = await makeSection('show');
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

  it('closes the feed and every file with the podcast, the article, the section or the video', async () => {
    const [show, other] = [await makeSection('show'), await makeSection('ander')];
    await podcast(show.id);
    const id = await episode('een', show.id, video(1));
    const open = async () =>
      Promise.all(
        (['episode.mp3', 'transcript.vtt', 'chapters.json'] as const).map(
          async (name) => !!(await file(id, name))
        )
      );
    const all = [true, true, true];
    const none = [false, false, false];
    expect(await open()).toEqual(all);

    await podcast(show.id, false);
    expect(await open()).toEqual(none);
    await expect(feed('show')).rejects.toMatchObject({ code: 'not_found' });
    await podcast(show.id);
    expect(await open()).toEqual(all);

    // Moved to a section without a podcast, restricted, and back.
    for (const over of [
      { sectionId: other.id },
      { access: { level: 'members', teaser: 'lead' } },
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
    const show = await makeSection('show');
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

  it('is a publication decision on the version that was read, apart from the section form', async () => {
    const show = await makeSection('show');
    const writer = { ...admin, capabilities: ['content:read', 'content:write'] } as Principal;
    await expect(podcast(show.id, true, writer)).rejects.toMatchObject({
      code: 'forbidden',
    });
    const update = (input: Record<string, unknown>, baseUpdatedAt = show.updatedAt) =>
      invoker.run(useCases.updatePodcast, admin, {
        sectionId: show.id,
        baseUpdatedAt,
        podcast: { enabled: true, category: 'News', ...input },
      } as never);
    for (const [input, message] of [
      [{ category: null }, 'content.podcast.category-required'],
      [
        { support: { url: 'http://example.org', label: { nl: 'x' } } },
        'content.podcast.support-url',
      ],
      [{ support: { url: 'https://example.org', label: {} } }, 'i18n.localized.empty'],
    ] as const)
      await expect(update(input)).rejects.toMatchObject({ issues: [{ message }] });
    const saved = await update({ explicit: true });
    await expect(update({})).rejects.toMatchObject({ code: 'conflict' });

    // Saving the section's own form, which knows nothing of the podcast, leaves it on.
    const section = await invoker.run(useCases.updateSection, writer, {
      sectionId: show.id,
      baseUpdatedAt: saved.updatedAt,
      title: { nl: 'Andere titel' },
    });
    expect(section.podcast).toEqual(saved.podcast);
    expect((await feed('show')).explicit).toBe(true);
  });

  it('draws the square cover in a job and names it once it is there', async () => {
    const upload = (name: string, w: number, h: number) =>
      invoker.run(useCases.uploadMedia, admin, {
        filename: `${name}.png`,
        contentType: 'image/png',
        bytes: png(w, h),
      });
    const [small, large] = [await upload('klein', 3000, 1399), await upload('groot', 4000, 1400)];
    const show = await makeSection('show', { imageId: small.id });
    await podcast(show.id);
    const cover = async () =>
      (await invoker.run(useCases.getPodcast, admin, { sectionId: show.id, locale: 'nl' })).feed
        .cover;
    const draw = () => uow.run(admin, (ctx) => renderPodcastCover(ctx, { sectionId: show.id }));
    const drawn = () => [...blobs.blobs.keys()].filter((key) => key.includes('podcast-covers'));
    expect(await cover()).toBe('too-small');
    await draw();
    expect(drawn()).toEqual([]);

    const current = await invoker.run(useCases.getSection, admin, { sectionId: show.id });
    await invoker.run(useCases.updateSection, admin, {
      sectionId: show.id,
      baseUpdatedAt: current.updatedAt,
      title: current.title,
      imageId: large.id,
    });
    expect(await cover()).toBe('pending');
    expect((await feed('show')).cover).toBeNull();
    await draw();
    expect(await cover()).toBe('ready');
    const fingerprint = (await feed('show')).cover!;
    const served = (print: string) =>
      uow.run(visitor, (ctx) => podcastCoverFile(ctx, { section: 'show', fingerprint: print }));
    expect(await served(fingerprint)).toMatchObject({ kind: 'blob', key: drawn()[0] });
    expect(await served('0'.repeat(24))).toBeNull();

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
