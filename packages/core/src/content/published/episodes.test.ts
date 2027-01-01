// The previous and next episode under an episode (ADR 046 rule 5) in memory: the episodes of its
// podcast on either side by first publication in the read locale, only what is published there, a
// restricted neighbour as its teaser card, news and other podcasts left out, nothing under an
// article without a podcast or of a podcast that is off, and "Read more" never repeating them. The
// same `publishedCards` side query in Postgres is packages/db/src/read-more.test.ts; the rendered
// navigation is apps/web.

import { beforeEach, describe, expect, it } from 'vitest';
import { Invoker } from '../../invoke.js';
import { anonymousPrincipal, systemPrincipal } from '../../principal.js';
import { FakeClock, MemoryUnitOfWork, TENANT } from '../../testing/index.js';
import { buildRegistry, useCases } from '../../use-cases.js';
import { exampleId } from '../../util/ids.js';

const HOUR = 60 * 60 * 1000;

describe('previous and next episode (ADR 046 rule 5)', () => {
  let clock: FakeClock;
  let uow: MemoryUnitOfWork;
  let invoker: Invoker;
  const admin = systemPrincipal(TENANT, 'test');
  const visitor = anonymousPrincipal(TENANT, ['content:read']);

  beforeEach(() => {
    clock = new FakeClock();
    uow = new MemoryUnitOfWork({ clock });
    invoker = new Invoker(buildRegistry(), uow);
  });

  /** A podcast that is on; an episode of it needs a recording, so `episode` gives it a video. */
  async function podcast(slug: string) {
    const made = await invoker.run(useCases.createPodcast, admin, {
      slug,
      title: { nl: slug },
      category: 'News',
    });
    await invoker.run(useCases.publishPodcast, admin, {
      podcastId: made.id,
      baseUpdatedAt: made.updatedAt,
    });
    return made.id;
  }
  const of = (podcastId: string) => ({ podcast: { kind: 'episode', podcastId } });

  /** A video of 754 seconds in this tenant's library. */
  function video(n: number) {
    const id = exampleId(0xe100 + n);
    uow.store.for(TENANT).videos.set(id, {
      id,
      posterId: exampleId(0xe200 + n),
      metadata: { title: { nl: `Video ${n}` } } as never,
      durationSeconds: 754,
      hasSource: true,
      sourceVersion: 1,
      publishedTracks: {},
      createdAt: clock.now(),
      trashedAt: null,
    });
    return id;
  }

  /** An article published in `locales`, an hour after the one before unless `same` holds it. */
  async function episode(
    slug: string,
    over: Record<string, unknown> = {},
    locales = ['nl'],
    same = false
  ) {
    if (!same) clock.advance(HOUR);
    const { item, revision } = await invoker.run(useCases.createItem, admin, {
      slug,
      document: {
        type: 'article',
        defaultLocale: 'nl',
        locales: ['nl', 'en'],
        title: { nl: `NL ${slug}`, en: `EN ${slug}` },
        blocks: [{ type: 'video', version: 1, props: { videoId: video(1) } }],
        ...over,
      } as never,
    });
    for (const locale of locales)
      await invoker.run(useCases.publishItem, admin, {
        itemId: item.id,
        revisionId: revision.id,
        locale,
      });
    return item.id;
  }

  const read = (slug: string, locale = 'nl') =>
    invoker.run(useCases.getPublished, visitor, { type: 'article', slug, locale });
  const pair = async (slug: string, locale = 'nl') => {
    const { episodes } = await read(slug, locale);
    return episodes && [episodes.previous?.slug ?? null, episodes.next?.slug ?? null];
  };

  it('names the neighbours in the podcast by first publication in the locale', async () => {
    const [show, other] = [await podcast('show'), await podcast('ander')];
    await episode('een', of(show), ['nl', 'en']);
    await episode('engels', of(show), ['en']);
    await episode('elders', of(other));
    await episode('concept', of(show), []);
    await episode('twee', of(show));
    await episode('nieuws', { podcast: { kind: 'news', podcastId: show }, blocks: [] });
    await episode('drie', of(show), ['nl', 'en']);

    expect(await pair('een')).toEqual([null, 'twee']);
    expect(await pair('drie')).toEqual(['twee', null]);
    // In English the podcast holds three, so "engels" sits between the other two.
    expect(await pair('engels', 'en')).toEqual(['een', 'drie']);
    expect(await pair('drie', 'en')).toEqual(['engels', null]);
    const { episodes } = await read('drie');
    expect(episodes?.previous).toMatchObject({ title: 'NL twee', recording: { seconds: 754 } });
    // News about the show has no navigation, and neither has a recording without a podcast.
    expect((await read('nieuws')).episodes).toBeUndefined();
    await episode('los', { presentation: { profile: 'media' } });
    expect((await read('los')).episodes).toBeUndefined();
  });

  it('follows the podcast and not the section, and stops when the podcast is off', async () => {
    const show = await podcast('show');
    const { id: sectionId } = await invoker.run(useCases.createSection, admin, {
      slug: 'achtergrond',
      title: { nl: 'Achtergrond' },
    });
    await episode('een', of(show));
    await episode('artikel', { sectionIds: [sectionId], blocks: [] });
    await episode('twee', { ...of(show), sectionIds: [sectionId] });
    expect(await pair('twee')).toEqual(['een', null]);
    expect((await read('artikel')).episodes).toBeUndefined();

    const { podcast: shown } = await invoker.run(useCases.getPodcast, admin, {
      podcastId: show,
      locale: 'nl',
    });
    await invoker.run(useCases.unpublishPodcast, admin, {
      podcastId: show,
      baseUpdatedAt: shown.updatedAt,
    });
    expect((await read('twee')).episodes).toBeUndefined();
  });

  it('shows an empty pair alone, and a restricted neighbour as its teaser', async () => {
    const show = await podcast('show');
    await episode('alleen', of(show));
    expect((await read('alleen')).episodes).toEqual({ previous: null, next: null });
    await episode('leden', {
      ...of(show),
      lead: { nl: 'Voor leden.' },
      access: { level: 'members', teaser: 'lead' },
      blocks: [
        { type: 'video', version: 1, props: { videoId: video(2) } },
        { type: 'heading', version: 1, props: { text: { nl: 'SENTINEL-BODY' } } },
      ],
    });
    const { episodes } = await read('alleen');
    expect(episodes?.next).toMatchObject({ slug: 'leden', restricted: true, title: 'NL leden' });
    expect(JSON.stringify(episodes)).not.toContain('SENTINEL-BODY');
  });

  it('keeps one order through equal publication times, and Read more never repeats them', async () => {
    const show = await podcast('show');
    await episode('eerst', of(show));
    const ids = [
      await episode('a', of(show)),
      await episode('b', of(show), ['nl'], true),
      await episode('c', of(show), ['nl'], true),
    ];
    await episode('laatst', of(show));
    // Newest first, equal times by id ascending: the order of the podcast's page, which the pair
    // follows.
    const page = await invoker.run(useCases.getPublicPodcast, visitor, {
      slug: 'show',
      locale: 'nl',
    });
    const order = page.episodes.map((a) => a.slug);
    const idOf = (slug: string) => ids[['a', 'b', 'c'].indexOf(slug)];
    expect(order.slice(1, 4).map(idOf)).toEqual([...ids].sort());
    for (const [i, slug] of order.entries())
      expect(await pair(slug)).toEqual([order[i + 1] ?? null, order[i - 1] ?? null]);

    const middle = order[2]!;
    const { readMore } = await read(middle);
    expect(readMore?.map((e) => e.slug)).not.toContain(order[1]);
    expect(readMore?.map((e) => e.slug)).not.toContain(order[3]);
  });
});
