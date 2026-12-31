// The locale of a reader's own podcast address (ADR 048 rule 5): a supporter with a grant, a site in
// Dutch and English, a podcast with exclusive episodes in Dutch alone and a browser that asks for
// English. With a grant the feed stands in every locale, so the page has to keep to the one with
// something to hear, or "show" gives another address than the one made and a renewal opens an empty
// feed. The forms themselves are the browser test (`e2e/lib/podcast/personal-feed.ts`).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  Invoker,
  SupporterEvent,
  buildRegistry,
  bytesToBase64,
  ingest,
  personalPodcast,
  readerPrincipal,
  systemPrincipal,
  useCases,
  type Principal,
} from '@mycel/core';
import { FakeClock, MemoryBlobStore, MemoryUnitOfWork, silentMp3 } from '@mycel/core/testing';
import type { Site } from '../../site.js';
import { endReaderFeed, readerFeeds, showReaderFeed } from './reader-feeds.js';

const TENANT = '01900000-0000-7000-8000-00000000aaaa';
const HOUR = 60 * 60 * 1000;

let invoker: Invoker;
vi.mock('../../runtime.js', () => ({ runtime: () => ({ invoker }) }));
vi.mock('../../site.js', () => ({
  siteUrls: async () => (path: string) => `https://site.example${path}`,
}));

describe('the locale of a personal podcast address', () => {
  const site = { tenant: { id: TENANT, locales: ['nl', 'en'], defaultLocale: 'nl' } } as Site;
  const admin = systemPrincipal(TENANT, 'test');
  let clock: FakeClock;
  let uow: MemoryUnitOfWork;
  let podcastId: string;
  let tierId: string;
  let reader: Principal;

  const document = (audioId: string, locale: string, access?: object) =>
    ({
      type: 'article',
      defaultLocale: locale,
      locales: [locale],
      title: { [locale]: 'Een nacht op de oever' },
      lead: { [locale]: 'Otters.' },
      podcast: { kind: 'episode', podcastId, audioId },
      blocks: [],
      ...(access ? { access } : {}),
    }) as never;

  async function episode(slug: string, locale: string, access?: object) {
    const sound = silentMp3(100);
    const { id: audioId } = await invoker.run(useCases.createEpisodeAudio, admin, {
      filename: `${slug}.mp3`,
      bytes: sound.length,
    });
    await invoker.run(useCases.uploadEpisodeAudio, admin, {
      id: audioId,
      index: 0,
      bytes: bytesToBase64(sound),
    });
    const { item, revision } = await invoker.run(useCases.createItem, admin, {
      slug,
      document: document(audioId, locale, access),
    });
    const itemId = item.id;
    await invoker.run(useCases.publishItem, admin, { itemId, revisionId: revision.id, locale });
    return async () => {
      const { revision: open } = await invoker.run(useCases.updateItem, admin, {
        itemId,
        baseRevisionId: revision.id,
        document: document(audioId, locale),
      });
      await invoker.run(useCases.publishItem, admin, { itemId, revisionId: open.id, locale });
    };
  }

  beforeEach(async () => {
    clock = new FakeClock();
    uow = new MemoryUnitOfWork({ clock, blobs: new MemoryBlobStore(clock) });
    invoker = new Invoker(buildRegistry(), uow);
    const show = await invoker.run(useCases.createPodcast, admin, {
      slug: 'show',
      title: { nl: 'Show' },
      category: 'News',
    });
    podcastId = show.id;
    await invoker.run(useCases.publishPodcast, admin, {
      podcastId,
      baseUpdatedAt: show.updatedAt,
    });
    ({ id: tierId } = await invoker.run(useCases.createAccessTier, admin, {
      slug: 'steun',
      name: { nl: 'Steun' },
    }));
    const email = 'sam@example.org';
    await uow.run(admin, (ctx) =>
      ingest(
        ctx,
        SupporterEvent.parse({
          schema: 'wings.supporter-event.v1',
          id: 'seen-sam',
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
    clock.advance(1000);
    await invoker.run(useCases.createAccessGrant, admin, {
      supporterId,
      tierId,
      kind: 'comp',
      reason: 'Test.',
    });
    const sessionId = uow.ids.next();
    await uow.run(admin, (ctx) =>
      ctx.readerSessions.insert({
        id: sessionId,
        supporterId,
        createdAt: clock.now(),
        expiresAt: new Date(clock.now().getTime() + HOUR),
        revokedAt: null,
      })
    );
    reader = readerPrincipal(TENANT, sessionId);
  });

  const exclusive = (level: 'tier' | 'members') =>
    level === 'tier' ? { level, tierIds: [tierId], teaser: 'lead' } : { level, teaser: 'lead' };
  /** What a page in this locale offers, and what its buttons then post. */
  const offer = async (locale: string) => (await readerFeeds(site, reader, locale))[0]!;
  const show = async (locale: string, renew?: string) =>
    (await showReaderFeed(site, reader, { podcast: 'show', locale, ...(renew && { renew }) }))!;
  const heard = (address: string) =>
    uow.run(admin, async (ctx) =>
      (await personalPodcast(ctx, address.split('/').at(-2)!))?.feed.episodes.map((e) => e.slug)
    );

  it.each(['tier', 'members'] as const)(
    'keeps the address of the locale with an episode for %s, made, shown and renewed',
    async (level) => {
      await episode('oever', 'nl', exclusive(level));
      const before = await offer('en');
      expect(before).toMatchObject({ locale: 'nl', mark: null });
      const made = await show(before.locale);
      const after = await offer('en');
      expect(after.locale).toBe('nl');
      expect(await show(after.locale)).toEqual({ ...made, outcome: 'shown' });
      // A form of a page in English, whatever it posts, ends up at the same address.
      expect((await show('en')).address).toBe(made.address);
      const renewed = await show('en', after.mark!);
      expect(renewed.outcome).toBe('renewed');
      expect(await heard(renewed.address)).toEqual(['oever']);
      expect(await heard(made.address)).toBeUndefined();
    }
  );

  it('takes the locale of the page when both have an exclusive episode', async () => {
    await episode('oever', 'nl', exclusive('tier'));
    await episode('bank', 'en', exclusive('tier'));
    await show('nl');
    expect((await offer('en')).locale).toBe('en');
    expect((await offer('nl')).locale).toBe('nl');
  });

  it('still offers a feed that only stands, so the reader can end it', async () => {
    const makePublic = await episode('oever', 'nl', exclusive('tier'));
    await show('nl');
    await makePublic();
    expect((await offer('nl')).mark).not.toBeNull();
    await endReaderFeed(reader, 'show');
    expect(await readerFeeds(site, reader, 'nl')).toEqual([]);
  });
});
