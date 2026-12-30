// The examples of a new site against Postgres (0119): what the memory store cannot prove. The row
// is the site's own under forced RLS; two requests at the same moment make one row and one job; of
// two runs that finish one settles it; a finished job frees its key, so that a failed site can ask
// again; the whole pack goes through every constraint of the schema, sent by the starter itself;
// and a site with content of its own is refused.
//
// Skips without DATABASE_URL and APP_DATABASE_URL; in CI that is a failure.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import {
  Invoker,
  STARTER_ATTEMPTS,
  STARTER_SENDER,
  StarterInput,
  buildRegistry,
  requestStarter,
  runStarter,
  systemPrincipal,
  useCases,
} from '@mycel/core';
import {
  FakeDns,
  FakeInputHasher,
  FakeSigner,
  MemoryBlobStore,
  MemoryErrorReporter,
  expectCode,
  memoryImageProcessor,
  memoryPlatform,
  runSuffix,
} from '@mycel/core/testing';
import { createDb, createUnitOfWork, uuidv7Ids } from '../index.js';
import { closeTenantWork, migrateSchema, requireDatabase, testTenant } from '../testing.js';

const { skip, operator: operatorUrl, app: appUrl } = requireDatabase('app');

const SITE = { name: 'Wilgenpark', defaultLocale: 'nl', locales: ['nl'] };
const BY = { actorId: '0a1b2c3d', requestId: null };
const INPUT = { name: 'Vrienden van het Wilgenpark', locale: 'nl', topic: 'nature_climate' };
/** An AVIF's first bytes: all the memory image processor reads of one. */
const PHOTO = new TextEncoder().encode('\0\0\0\x1cftypavif');

describe.skipIf(skip)('the examples of a new site, conformance', () => {
  const operatorDb = createDb(operatorUrl);
  const appDb = createDb(appUrl);
  const run = runSuffix();
  const uow = createUnitOfWork(appDb, {
    clock: { now: () => new Date() },
    ids: uuidv7Ids,
    signer: new FakeSigner(),
    inputHasher: new FakeInputHasher(),
    dns: new FakeDns(),
    platform: memoryPlatform,
    media: { blobs: new MemoryBlobStore(), images: memoryImageProcessor },
  });
  const invoker = new Invoker(buildRegistry(), uow);
  const errors = new MemoryErrorReporter();
  const made: string[] = [];

  beforeAll(() => migrateSchema(operatorUrl));
  afterAll(async () => {
    await closeTenantWork(operatorDb, made);
    await operatorDb.destroy();
    await appDb.destroy();
  });

  const site = async (name: string) => {
    const { id } = await testTenant(operatorDb, `${name}-${run}`, { visibility: 'closed' });
    made.push(id);
    const admin = systemPrincipal(id, 'test');
    return {
      id,
      admin,
      ask: () => uow.run(admin, (ctx) => requestStarter(ctx, SITE, INPUT, BY)),
      row: () => uow.run(admin, (ctx) => ctx.starter.get()),
      place: (load = async () => PHOTO, attempt = 1) =>
        runStarter(
          { uow, invoker, load, errors },
          systemPrincipal(id, STARTER_SENDER),
          StarterInput.parse(INPUT),
          attempt
        ),
      openJobs: async () =>
        (
          await sql<{ id: string }>`select id from jobs
            where tenant_id = ${id} and type = 'starter.place' and done_at is null`.execute(
            operatorDb
          )
        ).rows,
    };
  };

  it('keeps one row and one job however often a site asks, for that site alone', async () => {
    const asking = await site('vraagt');
    const other = await site('ander');
    const answers = await Promise.allSettled([asking.ask(), asking.ask()]);
    expect(answers.map((a) => a.status)).toEqual(['fulfilled', 'fulfilled']);
    expect(await asking.row()).toMatchObject({ state: 'queued', settledAt: null });
    expect(await asking.openJobs()).toHaveLength(1);
    expect(await other.row()).toBeNull();
    // The other site cannot settle it either: the update runs in its own context.
    await uow.run(other.admin, async (ctx) => {
      expect(await ctx.starter.settle('failed', new Date())).toBe(false);
    });
    expect(await asking.row()).toMatchObject({ state: 'queued' });
  });

  it('settles once', async () => {
    const { admin, ask, row } = await site('eenmaal');
    await ask();
    const settle = (outcome: 'placed' | 'failed') =>
      uow.run(admin, (ctx) => ctx.starter.settle(outcome, new Date()));
    const outcomes = await Promise.all([settle('placed'), settle('placed')]);
    expect(outcomes.sort()).toEqual([false, true]);
    expect(await settle('failed')).toBe(false);
    expect(await row()).toMatchObject({ state: 'placed', settledAt: expect.any(Date) });
  });

  it(
    'fills a closed site after a failure, and signs what it made',
    { timeout: 30_000 },
    async () => {
      const { id, admin, ask, row, place, openJobs } = await site('vult');
      await ask();
      const broken = () => Promise.reject(new Error('no photo'));
      await expect(place(broken)).rejects.toThrow('no photo');
      expect(await row()).toMatchObject({ state: 'queued' });
      await place(broken, STARTER_ATTEMPTS);
      expect(await row()).toMatchObject({ state: 'failed' });
      expect(errors.captured).toHaveLength(1);

      // What the queue does with a handled job; an open one would hold the key.
      await sql`update jobs set done_at = now() where id = ${(await openJobs())[0]!.id}`.execute(
        operatorDb
      );
      expect(await ask()).toMatchObject({ state: 'queued', settledAt: null });
      expect(await openJobs()).toHaveLength(1);
      await place();
      expect(await row()).toMatchObject({ state: 'placed' });

      const { items } = await invoker.run(useCases.listItems, admin, { limit: 100 });
      const live = items.filter((i) => i.publication[0]!.status === 'published');
      expect(live.map((i) => i.slug).sort()).toEqual([
        'index',
        'nieuws',
        'nieuwsbericht-1',
        'nieuwsbericht-2',
        'over-ons',
        'petitie',
        'zo-maak-je-deze-site-van-jullie',
      ]);
      const { rows } = await sql<{ actor: unknown }>`select distinct actor from content_revisions
        where tenant_id = ${id}`.execute(operatorDb);
      expect(rows).toEqual([{ actor: { kind: 'system', job: 'starter' } }]);
    }
  );

  it('refuses a site with content of its own', async () => {
    const { admin, ask, row, openJobs } = await site('eigen');
    await invoker.run(useCases.createForm, admin, { kind: 'signup' });
    await expectCode(ask(), 'conflict');
    expect(await row()).toBeNull();
    expect(await openJobs()).toEqual([]);
  });
});
