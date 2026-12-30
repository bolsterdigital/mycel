// The play grant of an episode's own MP3 (ADR 046 rule 7) in memory: who gets one, that it names
// one file of one article in one locale, and that a kept grant closes with the next request after
// the article is withdrawn, restricted, made news or given another file, and stays open when only
// the podcast is switched off. The HTTP half is apps/web `podcast/play.test.ts`.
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
  const grant = (itemId: string, locale = 'nl') =>
    uow.run(visitor, (ctx) => grantEpisodeAudio(ctx, { itemId, locale }));
  const play = (itemId: string, g: EpisodeAudioGrant, over: object = {}, locale = 'nl') =>
    uow.run(visitor, (ctx) =>
      grantedEpisodeAudio(
        ctx,
        { itemId, locale },
        { file: g.file, exp: g.expires, signature: g.signature, ...over }
      )
    );
  const read = (locale = 'nl') =>
    invoker.run(useCases.getPublished, visitor, { type: 'article', slug: 'aflevering', locale });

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
