// What a `podcast` block shows, in memory: the newest published episode in the asked locale and
// nothing else of the podcast's articles, that a new one takes its place without a save of the
// page, what an episode for members gives away, and that a podcast that is off gives nothing.
// Also the reference itself: a save refuses a podcast that is not there and a delete one that a
// page shows. How it renders is apps/web `blocks.conformance.test.ts`.
import { beforeEach, describe, expect, it } from 'vitest';
import { Invoker } from '../../invoke.js';
import { anonymousPrincipal, systemPrincipal } from '../../principal.js';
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
import { featuredPodcast } from './featured.js';
import type { Podcast } from './model.js';

describe('a featured podcast', () => {
  let clock: FakeClock;
  let uow: MemoryUnitOfWork;
  let invoker: Invoker;
  let podcast: Podcast;
  const admin = systemPrincipal(TENANT, 'test');
  const visitor = anonymousPrincipal(TENANT, ['content:read']);

  beforeEach(async () => {
    clock = new FakeClock();
    uow = new MemoryUnitOfWork({ clock, blobs: new MemoryBlobStore(clock) });
    invoker = new Invoker(buildRegistry(), uow);
    const made = await invoker.run(useCases.createPodcast, admin, {
      slug: 'show',
      title: { nl: 'Langs de rivier' },
      description: { nl: 'Elke twee weken.' },
      category: 'News',
    });
    podcast = await invoker.run(useCases.publishPodcast, admin, {
      podcastId: made.id,
      baseUpdatedAt: made.updatedAt,
    });
  });

  const shown = (locale = 'nl', id = podcast.id) =>
    uow.run(visitor, (ctx) => featuredPodcast(ctx, id, locale));

  async function sound() {
    const file = silentMp3(1000);
    const { id } = await invoker.run(useCases.createEpisodeAudio, admin, {
      filename: 'aflevering.mp3',
      bytes: file.length,
    });
    const bytes = bytesToBase64(file);
    await invoker.run(useCases.uploadEpisodeAudio, admin, { id, index: 0, bytes });
    return id;
  }

  /** An article of the podcast, published in Dutch an hour after the one before it. */
  async function article(title: string, link: object = {}, extra: object = {}) {
    clock.advance(3_600_000);
    const { item, revision } = await invoker.run(useCases.createItem, admin, {
      slug: title.toLowerCase().replaceAll(' ', '-'),
      document: {
        type: 'article',
        defaultLocale: 'nl',
        locales: ['nl', 'en'],
        title: { nl: title, en: title },
        lead: { nl: 'Kort erover.', en: 'Briefly.' },
        podcast: { kind: 'episode', podcastId: podcast.id, ...link },
        blocks: [],
        ...extra,
      } as never,
    });
    await invoker.run(useCases.publishItem, admin, {
      itemId: item.id,
      revisionId: revision.id,
      locale: 'nl',
    });
    return item.id;
  }
  const page = (podcastId: string) =>
    invoker.run(useCases.createItem, admin, {
      slug: 'voorpagina',
      document: {
        type: 'page',
        defaultLocale: 'nl',
        locales: ['nl'],
        title: { nl: 'Voorpagina' },
        blocks: [{ type: 'podcast', version: 1, props: { podcastId } }],
      },
    });

  it('shows the newest episode, and the next one as soon as it is published', async () => {
    expect(await shown()).toMatchObject({
      slug: 'show',
      title: 'Langs de rivier',
      description: 'Elke twee weken.',
      episode: null,
    });
    const first = await article('Een', { season: 1, number: 1, audioId: await sound() });
    expect((await shown())!.episode).toMatchObject({
      card: { id: first, title: 'Een', restricted: false },
      season: 1,
      number: 1,
      seconds: 26,
      playable: true,
    });
    const second = await article('Twee', { number: 2, audioId: await sound() });
    expect((await shown())!.episode).toMatchObject({ card: { id: second }, number: 2 });
    // News about the show is no episode.
    await article('Nieuws', { kind: 'news' });
    expect((await shown())!.episode!.card.id).toBe(second);
    // Withdrawn, the one before it is the newest again.
    await invoker.run(useCases.unpublishItem, admin, { itemId: second, locale: 'nl' });
    expect((await shown())!.episode!.card.id).toBe(first);
  });

  it('follows the locale: an episode not published in it is not there', async () => {
    await article('Een', { audioId: await sound() });
    const english = (await shown('en'))!;
    expect(english).toMatchObject({ title: 'Langs de rivier', description: null, episode: null });
  });

  it('names an episode for members and gives away neither its sound nor its length', async () => {
    await article('Openbaar', { audioId: await sound() });
    const members = await article(
      'Voor leden',
      { number: 3, audioId: await sound() },
      { access: { level: 'members' } }
    );
    const { episode } = (await shown())!;
    expect(episode).toMatchObject({
      card: { id: members, restricted: true },
      number: 3,
      seconds: null,
      playable: false,
    });
  });

  it('shows nothing of a podcast that is off or unknown', async () => {
    await article('Een', { audioId: await sound() });
    await invoker.run(useCases.unpublishPodcast, admin, {
      podcastId: podcast.id,
      baseUpdatedAt: podcast.updatedAt,
    });
    expect(await shown()).toBeNull();
    expect(await shown('nl', exampleId(0xdead))).toBeNull();
  });

  it('is a checked reference: an unknown podcast is refused, and a shown one stays', async () => {
    const unknown = exampleId(0xdead);
    await expect(page(unknown)).rejects.toMatchObject({
      code: 'invalid_input',
      issues: [{ message: 'content.reference.podcast-unknown', params: { id: unknown } }],
    });
    await page(podcast.id);
    await expect(
      invoker.run(useCases.deletePodcast, admin, {
        podcastId: podcast.id,
        baseUpdatedAt: podcast.updatedAt,
      } as never)
    ).rejects.toMatchObject({ code: expect.stringMatching(/conflict|invalid_input/) });
  });
});
