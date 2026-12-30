// The worker's half of the examples of a new site: every photo the pack names comes with this
// installation, and is the reviewed file; the job places them for its own tenant, signed as the
// starter; and the command line waits as long as the worker needs. What the pack holds and how a
// broken run is finished is packages/core/src/starter/*.test.ts.

import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import {
  DEFAULT_ACCESS,
  Invoker,
  STARTER_ATTEMPTS,
  buildRegistry,
  requestStarter,
  useCases,
  type JobRecord,
  type StarterRecord,
} from '@mycel/core';
import {
  FakeClock,
  MemoryIdentityStore,
  MemoryMailer,
  MemoryTenants,
  MemoryUnitOfWork,
  TENANT,
  TOPIC_LOOKS,
  adminOf,
  expectCode,
  probeTenant,
} from '@mycel/core/testing';
import { createSharpProcessor } from '@mycel/media-sharp';
import { describe, expect, it } from 'vitest';
import { jobHandlers } from '../jobs.js';
import { STARTER_PHOTOS, awaitStarter, fillSite, loadStarterPhoto } from './starter.js';

const photos = Object.entries(TOPIC_LOOKS).flatMap(([topic, look]) =>
  Object.entries(look.photos).map(([key, { photographer, source }]) => ({
    topic: topic as keyof typeof TOPIC_LOOKS,
    key,
    file: `${topic.replaceAll('_', '-')}/${key}.avif`,
    photographer,
    source,
  }))
);

describe('starter photos', () => {
  const sharp = createSharpProcessor();
  const readme = readFile(new URL('README.md', STARTER_PHOTOS), 'utf8');

  it.each(photos.map((p) => [p.file, p] as const))(
    '%s is the reviewed file, 1600 px wide and small enough for the repository',
    async (file, { topic, key, photographer, source }) => {
      const bytes = await loadStarterPhoto(topic, key);
      expect(await sharp.probe(bytes)).toMatchObject({ format: 'avif', width: 1600 });
      expect(bytes.length).toBeLessThanOrEqual(200_000);
      const row = (await readme).split('\n').find((line) => line.startsWith(`| \`${file}\``))!;
      for (const cell of [photographer, source, createHash('sha256').update(bytes).digest('hex')])
        expect(row).toContain(cell);
    }
  );

  it('are all that is there', async () => {
    const found = (await readdir(STARTER_PHOTOS, { recursive: true })).filter((f) =>
      f.endsWith('.avif')
    );
    expect(found.sort()).toEqual(photos.map((p) => p.file).sort());
  });
});

/** A worker over the memory ports, and a site that can ask it for examples. */
function worker(load = loadStarterPhoto) {
  const clock = new FakeClock();
  const uow = new MemoryUnitOfWork({ clock });
  uow.store.addPlatformHostname(probeTenant(TENANT), 'localhost');
  const invoker = new Invoker(buildRegistry(), uow);
  const deps = {
    uow,
    operatorDb: {} as Parameters<typeof jobHandlers>[0]['operatorDb'],
    identity: new MemoryIdentityStore(uow.store, new MemoryTenants()),
    mail: { mailer: new MemoryMailer(), clock, sources: {} },
  };
  const handle = jobHandlers({ ...deps, starter: { invoker, load } })['starter.place']!;
  const unconfigured = jobHandlers(deps)['starter.place']!;
  const admin = adminOf();
  const ask = () =>
    uow.run(admin, (ctx) =>
      requestStarter(
        ctx,
        { name: 'Wilgenpark', defaultLocale: 'nl', locales: ['nl'] },
        { topic: 'nature_climate' },
        { actorId: 'test', requestId: null }
      )
    );
  const job = (over: Partial<JobRecord> = {}) =>
    ({ ...uow.store.jobs[0]!, attempts: 1, ...over }) as JobRecord;
  const row = () => uow.run(admin, (ctx) => ctx.starter.get());
  return { ...deps, invoker, handle, unconfigured, admin, ask, job, row };
}

describe('the starter.place job', () => {
  it("fills the site with the installation's own photos and signs as the starter", async () => {
    const { invoker, handle, admin, ask, job, row } = worker();
    await ask();
    await handle(job());
    expect(await row()).toMatchObject({ state: 'placed' });
    const { items: library } = await invoker.run(useCases.listMedia, admin, { kind: 'image' });
    expect(library).toHaveLength(4);
    const { items } = await invoker.run(useCases.listItems, admin, { limit: 100 });
    const { revisions } = await invoker.run(useCases.listRevisions, admin, {
      itemId: items.find((i) => i.slug === 'index')!.id,
    });
    expect(revisions[0]!.actor).toEqual({ kind: 'system', job: 'starter' });
  });

  it('is tried again, and then left for a new request', async () => {
    const { handle, ask, job, row } = worker(() => Promise.reject(new Error('disk')));
    await ask();
    await expect(handle(job())).rejects.toThrow('disk');
    await handle(job({ attempts: STARTER_ATTEMPTS }));
    expect(await row()).toMatchObject({ state: 'failed' });
  });

  it('needs a tenant, an input it knows and a worker that fills sites', async () => {
    const { handle, unconfigured, ask, job } = worker();
    await ask();
    await expect(handle(job({ tenantId: null }))).rejects.toThrow('needs a tenant');
    await expect(handle(job({ payload: {} }))).rejects.toThrow();
    await expect(unconfigured(job())).rejects.toThrow('not configured');
  });
});

describe('waiting for the worker', () => {
  const row = (state: StarterRecord['state']) => ({ state }) as StarterRecord;

  it('answers with the row once it is settled', async () => {
    const answers = [null, row('queued'), row('placed')];
    expect(await awaitStarter(async () => answers.shift()!, { everyMs: 1 })).toEqual(row('placed'));
    expect(await awaitStarter(async () => row('failed'), { everyMs: 1 })).toEqual(row('failed'));
  });

  it('stops waiting when nobody settles it', async () => {
    const waited = awaitStarter(async () => row('queued'), { patienceMs: 5, everyMs: 1 });
    expect(await waited).toBeNull();
  });
});

describe('mycel tenants starter', () => {
  const site = {
    id: TENANT,
    slug: 'wilg',
    name: 'Wilgenpark',
    defaultLocale: 'nl',
    locales: ['nl'],
  };
  const topic = { topic: 'nature_climate' };

  it("waits for the worker, with the site's own name and language for what the file leaves out", async () => {
    const { uow, identity, handle, job, invoker, admin } = worker();
    const said: string[] = [];
    const say = (line: string) => {
      said.push(line);
      // The worker, between the request and the first look at the row.
      if (line.includes('in the queue')) working = handle(job()) as Promise<void>;
    };
    let working: Promise<void> | undefined;
    expect(await fillSite({ uow, identity }, site, topic, say, { everyMs: 1 })).toBe(true);
    await working;
    expect(said.at(-1)).toBe('wilg\tfilled with its examples');
    const { items } = await invoker.run(useCases.listItems, admin, { limit: 100 });
    expect(items.find((i) => i.slug === 'index')!.title).toEqual({ nl: 'Wilgenpark' });

    expect(await fillSite({ uow, identity }, site, topic, say)).toBe(true);
    expect(said.at(-1)).toContain('nothing changed');
  });

  it('says so when it failed or nobody came, and refuses a suspended site', async () => {
    const said: string[] = [];
    const say = (line: string) => void said.push(line);
    const { uow, identity, admin } = worker();
    const short = { patienceMs: 5, everyMs: 1 };
    expect(await fillSite({ uow, identity }, site, topic, say, short)).toBe(false);
    expect(said.at(-1)).toContain('is the worker running?');

    // The worker gives up, between the request and the first look at the row.
    const failing = (line: string) => {
      say(line);
      if (line.includes('in the queue'))
        void uow.run(admin, (ctx) => ctx.starter.settle('failed', new Date()));
    };
    expect(await fillSite({ uow, identity }, site, topic, failing, { everyMs: 1 })).toBe(false);
    expect(said.at(-1)).toContain("the worker's log says why");

    const suspended = async () => ({ ...DEFAULT_ACCESS, status: 'suspended' as const });
    await expectCode(
      fillSite({ uow, identity: { tenantAccess: suspended } }, site, topic, say),
      'suspended'
    );
  });
});
