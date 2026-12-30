// The uploaded files of episodes against Postgres (0125): what the in-memory rows cannot prove. Two
// requests with the same part store it once, a save and the sweep serialise on the media lock, a
// file counts for its own site only, and the table refuses a row that is half ready. Skips without a
// database; in CI that is a failure.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import {
  buildRegistry,
  EPISODE_AUDIO_PART_BYTES,
  Invoker,
  sweepMediaOrphans,
  systemPrincipal,
  useCases,
  type Principal,
} from '@mycel/core';
import {
  FakeClock,
  FakeDns,
  FakeInputHasher,
  FakeSigner,
  MemoryBlobStore,
  memoryImageProcessor,
  memoryPlatform,
  runSuffix,
  silentMp3,
} from '@mycel/core/testing';
import { createDb, createUnitOfWork, uuidv7Ids } from '../index.js';
import { enterTenant } from '../infra/roles.js';
import { closeTenantWork, migrateSchema, requireDatabase, testTenant } from '../testing.js';

const { skip, operator: operatorUrl, app: appUrl } = requireDatabase('app');
const DAY = 24 * 60 * 60 * 1000;

describe.skipIf(skip)('the uploaded files of episodes over Postgres', () => {
  const operatorDb = createDb(operatorUrl);
  const appDb = createDb(appUrl);
  const run = runSuffix();
  const clock = new FakeClock(new Date());
  const blobs = new MemoryBlobStore(clock);
  const uow = createUnitOfWork(appDb, {
    clock,
    ids: uuidv7Ids,
    signer: new FakeSigner(),
    inputHasher: new FakeInputHasher(),
    dns: new FakeDns(),
    platform: memoryPlatform,
    media: { blobs, images: memoryImageProcessor },
  });
  const invoker = new Invoker(buildRegistry(), uow);
  let [a, b]: Principal[] = [];

  beforeAll(async () => {
    await migrateSchema(operatorUrl);
    const site = async (letter: string) =>
      systemPrincipal((await testTenant(operatorDb, `ep-${letter}-${run}`)).id, 'test');
    [a, b] = [await site('a'), await site('b')];
  });
  afterAll(async () => {
    await closeTenantWork(operatorDb, [a?.tenantId ?? '', b?.tenantId ?? '']);
    await operatorDb.destroy();
    await appDb.destroy();
  });

  const start = (by: Principal, bytes: number) =>
    invoker.run(useCases.createEpisodeAudio, by, { filename: 'gesprek.mp3', bytes });
  const part = (by: Principal, id: string, index: number, bytes: Uint8Array) =>
    invoker.run(useCases.uploadEpisodeAudio, by, {
      id,
      index,
      bytes: Buffer.from(bytes).toString('base64'),
    });
  const get = (by: Principal, id: string) => invoker.run(useCases.getEpisodeAudio, by, { id });
  const used = (by: Principal) => uow.run(by, (ctx) => ctx.usage.storageBytes());

  it('takes the same part from two requests at once as one', async () => {
    const file = silentMp3(Math.ceil(EPISODE_AUDIO_PART_BYTES / 417) + 10);
    const { id } = await start(a!, file.length);
    const first = file.slice(0, EPISODE_AUDIO_PART_BYTES);
    const both = await Promise.all([part(a!, id, 0, first), part(a!, id, 0, first)]);
    expect(both.map((view) => view.received)).toEqual([1, 1]);
    const last = file.slice(EPISODE_AUDIO_PART_BYTES);
    expect(await part(a!, id, 1, last)).toMatchObject({ received: 2, state: 'ready' });
    expect((await get(a!, id)).seconds).toBe(Math.round((file.length / 417) * (1152 / 44_100)));
  });

  it('belongs to one site: its size, its name and its parts', async () => {
    const [before, other] = [await used(a!), await used(b!)];
    const { id } = await start(a!, 41_700);
    expect([await used(a!), await used(b!)]).toEqual([before + 41_700, other]);
    for (const refused of [
      get(b!, id),
      part(b!, id, 0, silentMp3(100)),
      invoker.run(useCases.deleteEpisodeAudio, b!, { id }),
    ])
      await expect(refused).rejects.toMatchObject({ code: 'not_found' });
    expect(await get(a!, id)).toMatchObject({ received: 0 });
  });

  it('is never swept from under the article that starts to name it', async () => {
    const podcast = await invoker.run(useCases.createPodcast, a!, {
      slug: 'show',
      title: { nl: 'Show' },
    });
    const files = [];
    for (let n = 0; n < 6; n++) {
      const { id } = await start(a!, 41_700);
      await part(a!, id, 0, silentMp3(100));
      files.push(id);
    }
    clock.advance(2 * DAY);
    const save = (audioId: string) =>
      invoker.run(useCases.createItem, a!, {
        document: {
          type: 'article',
          defaultLocale: 'nl',
          locales: ['nl'],
          title: { nl: `Aflevering ${audioId}` },
          podcast: { kind: 'episode', podcastId: podcast.id, audioId },
          blocks: [],
        },
      });
    const [, ...saves] = await Promise.allSettled([
      sweepMediaOrphans(uow, a!),
      ...files.slice(1).map(save),
    ]);
    // Whichever came first: a saved article has its file, and a removed file refused the save.
    for (const [i, outcome] of saves.entries()) {
      const id = files[i + 1]!;
      const parts = [...blobs.blobs.keys()].filter((key) => key.includes(id));
      if (outcome.status === 'fulfilled') {
        expect(await get(a!, id)).toMatchObject({ state: 'ready' });
        expect(parts).toHaveLength(1);
      } else {
        expect(outcome.reason).toMatchObject({
          issues: [{ message: 'content.reference.episode-audio-unknown' }],
        });
        expect(parts).toEqual([]);
      }
    }
    await expect(get(a!, files[0]!)).rejects.toMatchObject({ code: 'not_found' });
  });

  it('refuses a row that says it is ready without its parts, or the other way around', async () => {
    const { id } = await start(a!, 41_700);
    for (const change of [
      sql`duration_ms = 1, scan = null`,
      sql`parts = array['x']`,
      sql`scan = null`,
    ])
      await expect(
        appDb.transaction().execute(async (trx) => {
          await enterTenant(trx, a!.tenantId);
          await sql`update episode_audio set ${change} where id = ${id}`.execute(trx);
        })
      ).rejects.toThrow('episode_audio_ready');
  });
});
