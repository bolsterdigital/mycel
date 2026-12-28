// The previous and next episode under a Video/audio article (MY-306 step 1 PR 3) in memory: the
// section's articles on either side by first publication in the read locale, only what is
// published there, a restricted neighbour as its teaser card, nothing under a Post or an article
// without a section, and "Read more" never repeating them. The same `publishedCards` side query in
// Postgres is packages/db/src/read-more.test.ts; the rendered navigation is apps/web.

import { beforeEach, describe, expect, it } from 'vitest';
import { Invoker } from '../../invoke.js';
import { anonymousPrincipal, systemPrincipal } from '../../principal.js';
import { FakeClock, MemoryUnitOfWork, TENANT } from '../../testing/index.js';
import { buildRegistry, useCases } from '../../use-cases.js';
import { exampleId } from '../../util/ids.js';

const HOUR = 60 * 60 * 1000;

describe('previous and next episode (MY-306)', () => {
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

  const section = async (slug: string) =>
    (await invoker.run(useCases.createSection, admin, { slug, title: { nl: slug } })).id;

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
        presentation: { profile: 'media' },
        blocks: [],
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

  it('names the neighbours in the section by first publication in the locale', async () => {
    const [show, other] = [await section('show'), await section('ander')];
    await episode('een', { sectionId: show }, ['nl', 'en']);
    await episode('engels', { sectionId: show }, ['en']);
    await episode('elders', { sectionId: other });
    await episode('concept', { sectionId: show }, []);
    await episode('twee', {
      sectionId: show,
      blocks: [{ type: 'video', version: 1, props: { videoId: video(1) } }],
    });
    await episode('drie', { sectionId: show }, ['nl', 'en']);
    await episode('post', { sectionId: show, presentation: { profile: 'post' } });

    expect(await pair('een')).toEqual([null, 'twee']);
    expect(await pair('drie')).toEqual(['twee', 'post']);
    // In English the section holds three, so "engels" sits between the other two.
    expect(await pair('engels', 'en')).toEqual(['een', 'drie']);
    expect(await pair('drie', 'en')).toEqual(['engels', null]);
    const { episodes } = await read('drie');
    expect(episodes?.previous).toMatchObject({ title: 'NL twee', recording: { seconds: 754 } });
    expect(episodes?.next).toMatchObject({ title: 'NL post', restricted: false });
    expect(episodes?.next?.recording).toBeUndefined();
    // A Post in the section has no navigation, and neither has a Video/audio article without one.
    expect((await read('post')).episodes).toBeUndefined();
    await episode('los', {});
    expect((await read('los')).episodes).toBeUndefined();
  });

  it('shows an empty pair alone, and a restricted neighbour as its teaser', async () => {
    const show = await section('show');
    await episode('alleen', { sectionId: show });
    expect((await read('alleen')).episodes).toEqual({ previous: null, next: null });
    await episode('leden', {
      sectionId: show,
      lead: { nl: 'Voor leden.' },
      access: { level: 'members', teaser: 'lead' },
      blocks: [{ type: 'heading', version: 1, props: { text: { nl: 'SENTINEL-BODY' } } }],
    });
    const { episodes } = await read('alleen');
    expect(episodes?.next).toMatchObject({ slug: 'leden', restricted: true, title: 'NL leden' });
    expect(JSON.stringify(episodes)).not.toContain('SENTINEL-BODY');
  });

  it('keeps one order through equal publication times, and Read more never repeats them', async () => {
    const show = await section('show');
    await episode('eerst', { sectionId: show });
    const ids = [
      await episode('a', { sectionId: show }),
      await episode('b', { sectionId: show }, ['nl'], true),
      await episode('c', { sectionId: show }, ['nl'], true),
    ];
    await episode('laatst', { sectionId: show });
    // Newest first, equal times by id ascending: the archive's order, which the pair follows.
    const archive = await invoker.run(useCases.getPublicSection, visitor, {
      slug: 'show',
      locale: 'nl',
    });
    const order = archive.articles.map((a) => a.slug);
    const idOf = (slug: string) => ids[['a', 'b', 'c'].indexOf(slug)];
    expect(order.slice(1, 4).map(idOf)).toEqual([...ids].sort());
    for (const [i, slug] of order.entries())
      expect(await pair(slug)).toEqual([order[i + 1] ?? null, order[i - 1] ?? null]);

    const middle = order[2]!;
    const { readMore } = await read(middle);
    expect(readMore?.map((e) => e.slug)).not.toContain(order[1]);
    expect(readMore?.map((e) => e.slug)).not.toContain(order[3]);
    expect(readMore?.map((e) => e.slug)).toEqual(
      order.filter((s, i) => i !== 1 && i !== 2 && i !== 3).slice(0, 3)
    );
  });
});
