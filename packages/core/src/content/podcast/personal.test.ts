// The personal feed of a supporter (ADR 048) in memory: which readers get an address and what stands
// behind it, that a file's key opens one episode and never the feed, and that both close at the next
// request after the access ends, the address is renewed or ended, the person is erased or the
// podcast goes off. Every test asks the kept keys again, because an app does. The HTTP half (HEAD,
// ranges, a kept ETag) is apps/web `podcast/personal.test.ts`; the table is packages/db
// `personal-feeds.test.ts`.
import { beforeEach, describe, expect, it } from 'vitest';
import { Invoker } from '../../invoke.js';
import {
  anonymousPrincipal,
  readerPrincipal,
  systemPrincipal,
  type Principal,
} from '../../principal.js';
import { SupporterEvent } from '../../supporters/events.js';
import { ingest } from '../../supporters/service.js';
import {
  FakeClock,
  MemoryBlobStore,
  MemoryUnitOfWork,
  silentMp3,
  TENANT,
} from '../../testing/index.js';
import { buildRegistry, useCases } from '../../use-cases.js';
import { bytesToBase64 } from '../../util/bytes.js';
import { personalPodcast, personalPodcastFile } from './personal.js';

const OTHER = '01900000-0000-7000-8000-00000000bbbb';
const HOUR = 60 * 60 * 1000;

describe('the personal feed of a supporter', () => {
  let clock: FakeClock;
  let uow: MemoryUnitOfWork;
  let invoker: Invoker;
  let podcastId: string;
  let gold: string;
  let silver: string;
  const admin = systemPrincipal(TENANT, 'test');
  const visitor = anonymousPrincipal(TENANT, ['content:read']);

  async function podcast(slug: string) {
    const made = await invoker.run(useCases.createPodcast, admin, {
      slug,
      title: { nl: `Show ${slug}` },
      category: 'News',
    });
    await invoker.run(useCases.publishPodcast, admin, {
      podcastId: made.id,
      baseUpdatedAt: made.updatedAt,
    });
    return made.id;
  }
  const tier = async (slug: string) =>
    (await invoker.run(useCases.createAccessTier, admin, { slug, name: { nl: slug } })).id;

  beforeEach(async () => {
    clock = new FakeClock();
    uow = new MemoryUnitOfWork({ clock, blobs: new MemoryBlobStore(clock) });
    invoker = new Invoker(buildRegistry(), uow);
    podcastId = await podcast('show');
    [gold, silver] = [await tier('goud'), await tier('zilver')];
  });

  const forTier = (id: string) => ({ level: 'tier', tierIds: [id], teaser: 'lead' });
  const MEMBERS = { level: 'members', teaser: 'lead' };

  async function document(slug: string, over: object, audioId?: string) {
    const file = silentMp3(100);
    let id = audioId;
    if (!id) {
      ({ id } = await invoker.run(useCases.createEpisodeAudio, admin, {
        filename: `${slug}.mp3`,
        bytes: file.length,
      }));
      await invoker.run(useCases.uploadEpisodeAudio, admin, {
        id,
        index: 0,
        bytes: bytesToBase64(file),
      });
    }
    return {
      type: 'article',
      defaultLocale: 'nl',
      locales: ['nl'],
      title: { nl: `Aflevering ${slug}` },
      lead: { nl: `Over ${slug}.` },
      podcast: { kind: 'episode', podcastId, audioId: id },
      blocks: [],
      ...over,
    } as never;
  }
  async function episode(slug: string, access?: object, over: object = {}) {
    clock.advance(1000);
    const { item, revision } = await invoker.run(useCases.createItem, admin, {
      slug,
      document: await document(slug, { ...(access ? { access } : {}), ...over }),
    });
    await invoker.run(useCases.publishItem, admin, {
      itemId: item.id,
      revisionId: revision.id,
      locale: 'nl',
    });
    return item.id;
  }
  async function republish(itemId: string, slug: string, over: object) {
    const { item } = await invoker.run(useCases.getItem, admin, { itemId });
    const { revision } = await invoker.run(useCases.updateItem, admin, {
      itemId,
      baseRevisionId: item.latestRevisionId,
      document: await document(slug, over),
    });
    await invoker.run(useCases.publishItem, admin, {
      itemId,
      revisionId: revision.id,
      locale: 'nl',
    });
  }

  /** A supporter with an open session on the site. */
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
    const sessionId = uow.ids.next();
    await uow.run(admin, (ctx) =>
      ctx.readerSessions.insert({
        id: sessionId,
        supporterId,
        createdAt: clock.now(),
        expiresAt: new Date(clock.now().getTime() + 12 * HOUR),
        revokedAt: null,
      })
    );
    return { supporterId, email, as: readerPrincipal(TENANT, sessionId) };
  }
  const grant = (supporterId: string, tierId: string, until?: string) =>
    invoker.run(useCases.createAccessGrant, admin, {
      supporterId,
      tierId,
      kind: 'comp',
      reason: 'Test.',
      ...(until ? { until } : {}),
    });

  const make = async (as: Principal, slug = 'show') =>
    (await invoker.run(useCases.createReaderPodcastFeed, as, { podcast: slug, locale: 'nl' })).key!;
  const list = async (as: Principal) =>
    (await invoker.run(useCases.listReaderPodcastFeeds, as, { locale: 'nl' })).feeds;
  const open = (key: string, by: Principal = visitor) =>
    uow.run(by, (ctx) => personalPodcast(ctx, key));
  const slugs = async (key: string) => (await open(key))?.feed.episodes.map((e) => e.slug) ?? null;
  const hears = async (key: string, by: Principal = visitor) =>
    !!(await uow.run(by, (ctx) => personalPodcastFile(ctx, key, 'episode.mp3')));

  it('lists public and exclusive episodes the supporter may hear, with a key for the exclusive', async () => {
    const free = await episode('open');
    const mine = await episode('goud', forTier(gold));
    await episode('zilver', forTier(silver));
    const all = await episode('leden', MEMBERS);
    await episode('stil', forTier(gold), { seo: { noindex: true } });
    const sam = await reader('sam@example.org');
    await grant(sam.supporterId, gold);

    expect(await list(sam.as)).toEqual([
      { podcast: 'show', title: 'Show show', key: null, exclusive: true },
    ]);
    const key = await make(sam.as);
    expect(await list(sam.as)).toEqual([
      { podcast: 'show', title: 'Show show', key, exclusive: true },
    ]);
    // With a grant the feed also stands in a locale without one, and says so.
    const inEnglish = await invoker.run(useCases.listReaderPodcastFeeds, sam.as, { locale: 'en' });
    expect(inEnglish.feeds).toMatchObject([{ podcast: 'show', exclusive: false }]);
    const found = (await open(key))!;
    expect(found).toMatchObject({ slug: 'show', locale: 'nl' });
    expect(found.feed.episodes.map((e) => e.slug)).toEqual(['leden', 'goud', 'open']);
    // The GUID is the public feed's, so an episode that changes sides is not a new one.
    expect(found.feed.episodes[2]!.guid).toBe(`mycel:${free}:nl`);
    expect([...found.fileKeys.keys()].sort()).toEqual([mine, all].sort());
    expect(await hears(found.fileKeys.get(mine)!)).toBe(true);

    // The public feed and the article know nothing of it.
    const shown = await invoker.run(useCases.getPodcastFeed, visitor, {
      podcast: 'show',
      locale: 'nl',
    });
    expect(shown.episodes.map((e) => e.slug)).toEqual(['open']);
  });

  it('keeps the two kinds of key apart, and each to its own site', async () => {
    const itemId = await episode('goud', forTier(gold));
    const sam = await reader('sam@example.org');
    await grant(sam.supporterId, gold);
    const key = await make(sam.as);
    const file = (await open(key))!.fileKeys.get(itemId)!;
    expect(file).not.toContain(key);
    expect(await open(file)).toBeNull();
    expect(await hears(key)).toBe(false);
    for (const bad of ['', 'x', `${key}x`, key.slice(1), 'x'.repeat(600)]) {
      expect(await open(bad)).toBeNull();
      expect(await hears(bad)).toBe(false);
    }
    const elsewhere = anonymousPrincipal(OTHER, ['content:read']);
    expect(await open(key, elsewhere)).toBeNull();
    expect(await hears(file, elsewhere)).toBe(false);
  });

  it('closes feed and files when the grant ends, and opens them again with the support', async () => {
    const itemId = await episode('goud', forTier(gold));
    await episode('open');
    const sam = await reader('sam@example.org');
    await grant(sam.supporterId, gold, new Date(clock.now().getTime() + HOUR).toISOString());
    const key = await make(sam.as);
    const file = (await open(key))!.fileKeys.get(itemId)!;
    clock.advance(HOUR - 1);
    expect([await slugs(key), await hears(file)]).toEqual([['open', 'goud'], true]);
    clock.advance(1);
    expect([await slugs(key), await hears(file)]).toEqual([null, false]);
    expect(await list(sam.as)).toEqual([]);
    await expect(make(sam.as)).rejects.toMatchObject({ code: 'not_found' });

    await grant(sam.supporterId, gold);
    expect([await slugs(key), await hears(file)]).toEqual([['open', 'goud'], true]);
    clock.advance(1000);
    await invoker.run(useCases.revokeAccessGrant, admin, {
      supporterId: sam.supporterId,
      tierId: gold,
      reason: 'Test.',
    });
    expect([await slugs(key), await hears(file)]).toEqual([null, false]);
  });

  it('leaves an episode out that moves to another tier, and stands when the last one goes public', async () => {
    const itemId = await episode('goud', forTier(gold));
    const sam = await reader('sam@example.org');
    await grant(sam.supporterId, gold);
    const key = await make(sam.as);
    const file = (await open(key))!.fileKeys.get(itemId)!;
    await republish(itemId, 'goud', { access: forTier(silver) });
    expect([await slugs(key), await hears(file)]).toEqual([[], false]);
    await republish(itemId, 'goud', {});
    expect((await open(key))!.fileKeys.size).toBe(0);
    // The app may still have the key it was given before; the episode is everybody's now.
    expect([await slugs(key), await hears(file)]).toEqual([['goud'], true]);
    await invoker.run(useCases.unpublishItem, admin, { itemId, locale: 'nl' });
    expect([await slugs(key), await hears(file)]).toEqual([[], false]);
  });

  it('ends the old address and its files when the reader renews or ends it', async () => {
    const itemId = await episode('goud', forTier(gold));
    const [sam, kim] = [await reader('sam@example.org'), await reader('kim@example.org')];
    for (const { supporterId } of [sam, kim]) await grant(supporterId, gold);
    const [first, other] = [await make(sam.as), await make(kim.as)];
    const file = (await open(first))!.fileKeys.get(itemId)!;
    const second = await make(sam.as);
    expect(second).not.toBe(first);
    expect([await slugs(first), await hears(file)]).toEqual([null, false]);
    expect(await slugs(second)).toEqual(['goud']);

    const end = () => invoker.run(useCases.deleteReaderPodcastFeed, sam.as, { podcast: 'show' });
    expect(await end()).toEqual({ status: 'ended' });
    expect(await end()).toEqual({ status: 'none' });
    expect(await slugs(second)).toBeNull();
    // Nobody else's address moved.
    expect(await slugs(other)).toEqual(['goud']);
  });

  it('ends with an erasure from the moment it is registered', async () => {
    const itemId = await episode('goud', forTier(gold));
    const sam = await reader('sam@example.org');
    await grant(sam.supporterId, gold);
    const key = await make(sam.as);
    const file = (await open(key))!.fileKeys.get(itemId)!;
    await uow.run(admin, (ctx) => ctx.erasures.register(sam.supporterId, sam.email));
    expect([await slugs(key), await hears(file)]).toEqual([null, false]);
  });

  it('stays closed while the podcast is off, and opens no episode of another podcast', async () => {
    const itemId = await episode('goud', forTier(gold));
    const sam = await reader('sam@example.org');
    await grant(sam.supporterId, gold);
    const key = await make(sam.as);
    const file = (await open(key))!.fileKeys.get(itemId)!;

    const elsewhere = await podcast('ander');
    const audio = uow.store.for(TENANT).episodeAudio.keys().next().value!;
    await republish(itemId, 'goud', {
      access: forTier(gold),
      podcast: { kind: 'episode', podcastId: elsewhere, audioId: audio },
    });
    expect([await slugs(key), await hears(file)]).toEqual([[], false]);
    await republish(itemId, 'goud', { access: forTier(gold) });
    expect(await hears(file)).toBe(true);

    const { podcast: shown } = await invoker.run(useCases.getPodcast, admin, {
      podcastId,
      locale: 'nl',
    });
    await invoker.run(useCases.unpublishPodcast, admin, {
      podcastId,
      baseUpdatedAt: shown.updatedAt,
    });
    expect([await slugs(key), await hears(file)]).toEqual([null, false]);
  });

  it('gives a reader without a tier a feed for the members episodes only', async () => {
    const goud = await episode('goud', forTier(gold));
    const kim = await reader('kim@example.org');
    expect(await list(kim.as)).toEqual([]);
    await expect(make(kim.as)).rejects.toMatchObject({ code: 'not_found' });
    const leden = await episode('leden', MEMBERS);
    const key = await make(kim.as);
    const found = (await open(key))!;
    expect(found.feed.episodes.map((e) => e.slug)).toEqual(['leden']);
    expect([found.fileKeys.has(leden), found.fileKeys.has(goud)]).toEqual([true, false]);
  });

  it('is for the signed-in reader alone', async () => {
    await episode('leden', MEMBERS);
    const { as } = await reader('sam@example.org');
    await make(as);
    for (const who of [visitor, admin])
      for (const run of [
        () => invoker.run(useCases.listReaderPodcastFeeds, who, { locale: 'nl' }),
        () => invoker.run(useCases.createReaderPodcastFeed, who, { podcast: 'show', locale: 'nl' }),
        () => invoker.run(useCases.deleteReaderPodcastFeed, who, { podcast: 'show' }),
      ])
        await expect(run()).rejects.toMatchObject({ code: 'forbidden' });
    await invoker.run(useCases.signoutReader, as, {});
    await expect(list(as)).rejects.toMatchObject({ code: 'not_found' });
  });
});
