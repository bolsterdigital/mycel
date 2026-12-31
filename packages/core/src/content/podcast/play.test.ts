// The play grant of an episode's own MP3 (ADR 046 rule 7) in memory: who gets one, that it names
// one file of one article in one locale, and that a kept grant closes with the next request after
// the article is withdrawn, restricted, made news or given another file, and stays open when only
// the podcast is switched off. For an episode that is not public (ADR 048 rule 12): only a reader
// with access gets one, it plays in their session alone, and it closes when the access, the session
// or the person ends. The HTTP half is apps/web `podcast/play.test.ts`.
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
import { grantEpisodeAudio, grantedEpisodeAudio, type EpisodeAudioGrant } from './play.js';

const HOUR = 3600;

describe("the play grant of an episode's own MP3", () => {
  let clock: FakeClock;
  let uow: MemoryUnitOfWork;
  let invoker: Invoker;
  let podcastId: string;
  const admin = systemPrincipal(TENANT, 'test');
  const visitor = anonymousPrincipal(TENANT, ['content:read']);

  beforeEach(async () => {
    clock = new FakeClock();
    uow = new MemoryUnitOfWork({ clock, blobs: new MemoryBlobStore(clock) });
    invoker = new Invoker(buildRegistry(), uow);
    const made = await invoker.run(useCases.createPodcast, admin, {
      slug: 'show',
      title: { nl: 'Show' },
      category: 'News',
    });
    podcastId = made.id;
    await invoker.run(useCases.publishPodcast, admin, {
      podcastId,
      baseUpdatedAt: made.updatedAt,
    });
  });

  /** A complete upload of `frames` frames of silence; a hundred of them last three seconds. */
  async function upload(frames = 100) {
    const file = silentMp3(frames);
    const { id } = await invoker.run(useCases.createEpisodeAudio, admin, {
      filename: 'aflevering.mp3',
      bytes: file.length,
    });
    await invoker.run(useCases.uploadEpisodeAudio, admin, {
      id,
      index: 0,
      bytes: bytesToBase64(file),
    });
    return id;
  }
  const article = (over: object) =>
    ({
      type: 'article',
      defaultLocale: 'nl',
      locales: ['nl', 'en'],
      title: { nl: 'Aflevering', en: 'Episode' },
      blocks: [],
      ...over,
    }) as never;
  async function publish(document: never, locales = ['nl']) {
    const { item, revision } = await invoker.run(useCases.createItem, admin, {
      slug: 'aflevering',
      document,
    });
    for (const locale of locales)
      await invoker.run(useCases.publishItem, admin, {
        itemId: item.id,
        revisionId: revision.id,
        locale,
      });
    return item.id;
  }
  /** Saves another document for the item and publishes it in Dutch. */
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
  const grant = (itemId: string, locale = 'nl', by: Principal = visitor) =>
    uow.run(by, (ctx) => grantEpisodeAudio(ctx, { itemId, locale }));
  const play = (
    itemId: string,
    g: EpisodeAudioGrant,
    over: object = {},
    locale = 'nl',
    by: Principal = visitor
  ) =>
    uow.run(by, (ctx) =>
      grantedEpisodeAudio(
        ctx,
        { itemId, locale },
        { file: g.file, exp: g.expires, signature: g.signature, ...over }
      )
    );
  const read = (locale = 'nl', by: Principal = visitor) =>
    invoker.run(useCases.getPublished, by, { type: 'article', slug: 'aflevering', locale });

  it('grants the file the published episode names, for twice its length within bounds', async () => {
    const audioId = await upload(100);
    const itemId = await publish(article({ podcast: { kind: 'episode', podcastId, audioId } }));
    expect((await read()).episodeAudio).toEqual({ seconds: 3 });
    const g = (await grant(itemId))!;
    expect(g).toMatchObject({ file: audioId, seconds: 3, title: 'Aflevering' });
    // Three seconds is under the floor of an hour.
    expect(g.expires - g.issued).toBe(HOUR);
    const file = await play(itemId, g);
    expect(file).toMatchObject({ kind: 'parts', file: { id: audioId } });
    // Not published in English, so no grant there, and the Dutch one is not good for it.
    expect(await grant(itemId, 'en')).toBeNull();
    expect(await play(itemId, g, {}, 'en')).toBeNull();
  });

  it('bounds the lifetime by the length of the file', async () => {
    const audioId = await upload(100);
    const itemId = await publish(article({ podcast: { kind: 'episode', podcastId, audioId } }));
    const stored = uow.store.for(TENANT).episodeAudio.get(audioId)!;
    stored.durationMs = 3 * HOUR * 1000;
    const long = (await grant(itemId))!;
    expect(long.expires - long.issued).toBe(6 * HOUR);
    stored.durationMs = 20 * HOUR * 1000;
    const longest = (await grant(itemId))!;
    expect(longest.expires - longest.issued).toBe(24 * HOUR);
  });

  it('refuses a grant that expired, was altered or is for another article', async () => {
    const audioId = await upload();
    const itemId = await publish(article({ podcast: { kind: 'episode', podcastId, audioId } }));
    const g = (await grant(itemId))!;
    expect(await play(itemId, g, { exp: g.expires + 1 })).toBeNull();
    expect(await play(itemId, g, { signature: `${g.signature}x` })).toBeNull();
    expect(await play(itemId, g, { exp: Number.NaN })).toBeNull();
    const other = await upload();
    expect(await play(itemId, g, { file: other })).toBeNull();
    clock.advance((HOUR - 1) * 1000);
    expect(await play(itemId, g)).not.toBeNull();
    clock.advance(1000);
    expect(await play(itemId, g)).toBeNull();
  });

  it('closes a kept grant when the article is withdrawn', async () => {
    const audioId = await upload();
    const itemId = await publish(article({ podcast: { kind: 'episode', podcastId, audioId } }));
    const g = (await grant(itemId))!;
    await invoker.run(useCases.unpublishItem, admin, { itemId, locale: 'nl' });
    expect(await play(itemId, g)).toBeNull();
    expect(await grant(itemId)).toBeNull();
  });

  it('closes it when the article is restricted, made news or given another file', async () => {
    const audioId = await upload();
    const episode = { kind: 'episode', podcastId, audioId };
    const itemId = await publish(article({ podcast: episode }));
    const g = (await grant(itemId))!;

    await republish(
      itemId,
      article({
        podcast: episode,
        lead: { nl: 'Voor leden.' },
        access: { level: 'members', teaser: 'lead' },
      })
    );
    expect(await play(itemId, g)).toBeNull();
    expect(await grant(itemId)).toBeNull();
    expect((await read()).episodeAudio).toBeUndefined();

    await republish(itemId, article({ podcast: episode }));
    expect(await play(itemId, g)).not.toBeNull();

    const next = await upload(50);
    await republish(itemId, article({ podcast: { ...episode, audioId: next } }));
    expect(await play(itemId, g)).toBeNull();
    expect((await grant(itemId))?.file).toBe(next);

    await republish(itemId, article({ podcast: { kind: 'news', podcastId } }));
    expect(await grant(itemId)).toBeNull();
    expect((await read()).episodeAudio).toBeUndefined();
  });

  describe('of an episode for supporters', () => {
    let tierId: string;
    let itemId: string;
    let podcast: object;
    let sam: Awaited<ReturnType<typeof reader>>;

    /** A supporter, and as many sessions of theirs as are asked for. */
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
      const session = async () => {
        const id = uow.ids.next();
        await uow.run(admin, (ctx) =>
          ctx.readerSessions.insert({
            id,
            supporterId,
            createdAt: clock.now(),
            expiresAt: new Date(clock.now().getTime() + 12 * HOUR * 1000),
            revokedAt: null,
          })
        );
        return readerPrincipal(TENANT, id);
      };
      return { supporterId, email, session, as: await session() };
    }
    // Two changes in one millisecond have no order in the log.
    const support = (supporterId: string) => {
      clock.advance(1000);
      return invoker.run(useCases.createAccessGrant, admin, {
        supporterId,
        tierId,
        kind: 'comp',
        reason: 'Test.',
      });
    };
    const forTier = () => ({ level: 'tier', tierIds: [tierId], teaser: 'lead' });
    const restricted = (access: object) =>
      article({ podcast, lead: { nl: 'Voor leden.' }, access });
    const hears = async (g: EpisodeAudioGrant, by: Principal) =>
      !!(await play(itemId, g, {}, 'nl', by));

    beforeEach(async () => {
      ({ id: tierId } = await invoker.run(useCases.createAccessTier, admin, {
        slug: 'steun',
        name: { nl: 'Steun' },
      }));
      podcast = { kind: 'episode', podcastId, audioId: await upload() };
      itemId = await publish(restricted(forTier()));
      sam = await reader('sam@example.org');
    });

    it('grants a reader with access, and says so on the article to nobody else', async () => {
      expect(await grant(itemId, 'nl', sam.as)).toBeNull();
      expect((await read('nl', sam.as)).episodeAudio).toBeUndefined();
      await support(sam.supporterId);
      expect((await read('nl', sam.as)).episodeAudio).toEqual({ seconds: 3 });
      const g = (await grant(itemId, 'nl', sam.as))!;
      expect(await hears(g, sam.as)).toBe(true);

      expect(await grant(itemId)).toBeNull();
      expect((await read()).episodeAudio).toBeUndefined();
      // An operator listens in the admin; on the site they are a visitor.
      expect(await grant(itemId, 'nl', admin)).toBeNull();
    });

    it('grants any signed-in reader an episode for members', async () => {
      await republish(itemId, restricted({ level: 'members', teaser: 'lead' }));
      expect(await hears((await grant(itemId, 'nl', sam.as))!, sam.as)).toBe(true);
      expect(await grant(itemId)).toBeNull();
    });

    it('plays a copied address for nobody else, not even in another session', async () => {
      await support(sam.supporterId);
      const g = (await grant(itemId, 'nl', sam.as))!;
      const kim = await reader('kim@example.org');
      await support(kim.supporterId);
      expect(await hears(g, visitor)).toBe(false);
      expect(await hears(g, kim.as)).toBe(false);
      expect(await hears(g, await sam.session())).toBe(false);
      expect(await hears(g, sam.as)).toBe(true);
    });

    it('closes when the support, the session or the person ends', async () => {
      await support(sam.supporterId);
      const g = (await grant(itemId, 'nl', sam.as))!;
      clock.advance(1000);
      await invoker.run(useCases.revokeAccessGrant, admin, {
        supporterId: sam.supporterId,
        tierId,
        reason: 'Test.',
      });
      expect(await hears(g, sam.as)).toBe(false);
      await support(sam.supporterId);
      expect(await hears(g, sam.as)).toBe(true);

      const other = await sam.session();
      const kept = (await grant(itemId, 'nl', other))!;
      await invoker.run(useCases.signoutReader, other, {});
      expect(await hears(kept, other)).toBe(false);

      await uow.run(admin, (ctx) => ctx.erasures.register(sam.supporterId, sam.email));
      expect(await hears(g, sam.as)).toBe(false);
      expect(await grant(itemId, 'nl', sam.as)).toBeNull();
    });

    it('opens nothing with a grant from when the episode was public', async () => {
      await support(sam.supporterId);
      await republish(itemId, article({ podcast }));
      const g = (await grant(itemId))!;
      const own = (await grant(itemId, 'nl', sam.as))!;
      await republish(itemId, restricted(forTier()));
      expect(await hears(g, visitor)).toBe(false);
      expect(await hears(g, sam.as)).toBe(false);
      expect(await hears(own, sam.as)).toBe(false);
      // The other way round nothing has to stop: the listen goes on once everybody may hear it.
      const exclusive = (await grant(itemId, 'nl', sam.as))!;
      await republish(itemId, article({ podcast }));
      expect(await hears(exclusive, sam.as)).toBe(true);
    });
  });

  it('stays playable when the podcast is switched off, and unindexed', async () => {
    const audioId = await upload();
    const itemId = await publish(
      article({ podcast: { kind: 'episode', podcastId, audioId }, seo: { noindex: true } })
    );
    const g = (await grant(itemId))!;
    const { podcast: shown } = await invoker.run(useCases.getPodcast, admin, {
      podcastId,
      locale: 'nl',
    });
    await invoker.run(useCases.unpublishPodcast, admin, {
      podcastId,
      baseUpdatedAt: shown.updatedAt,
    });
    expect(await play(itemId, g)).not.toBeNull();
    expect(await grant(itemId)).not.toBeNull();
    const item = await read();
    expect(item.episodeAudio).toEqual({ seconds: 3 });
    expect(item.podcast).toBeUndefined();
    expect(item.feedAudio).toBeUndefined();
  });

  it('grants nothing while the file is still uploading or the episode has only a video', async () => {
    const file = silentMp3(100);
    const { id } = await invoker.run(useCases.createEpisodeAudio, admin, {
      filename: 'half.mp3',
      bytes: file.length,
    });
    const stored = uow.store.for(TENANT).episodeAudio;
    expect(stored.get(id)?.durationMs).toBeNull();
    // Publishing asks for a ready file, so the state is made here as a later failure would.
    const ready = await upload();
    const itemId = await publish(
      article({ podcast: { kind: 'episode', podcastId, audioId: ready } })
    );
    stored.set(ready, { ...stored.get(ready)!, durationMs: null });
    expect(await grant(itemId)).toBeNull();
    expect((await read()).episodeAudio).toBeUndefined();
  });
});
