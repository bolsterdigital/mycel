// Following a section or a podcast by mail against Postgres (migrations 0097, 0126 and 0133). The memory suite (core
// `mailing/follow.test.ts`) proves which publication announces what; this one proves what only
// the database can: one follow per section or podcast that saving replaces, an article announced once even
// when two workers announce it together, the switch and its moment kept in step, and the
// application role unable to rewrite an announcement.
//
// Skips without DATABASE_URL and APP_DATABASE_URL; in CI that is a failure.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import { Invoker, buildRegistry, useCases, type FollowTarget } from '@mycel/core';
import {
  FakeDns,
  FakeInputHasher,
  FakeSigner,
  adminOf,
  memoryPlatform,
  probeForm,
  runSuffix,
} from '@mycel/core/testing';
import { createDb, createUnitOfWork, uuidv7, uuidv7Ids, withTenant } from './index.js';
import { closeTenantWork, migrateSchema, requireDatabase, testTenant } from './testing.js';

const { skip, operator: operatorUrl, app: appUrl } = requireDatabase('app');

describe.skipIf(skip)('mail follows over Postgres', () => {
  const operatorDb = createDb(operatorUrl);
  const appDb = createDb(appUrl);
  const uow = createUnitOfWork(appDb, {
    clock: { now: () => new Date() },
    ids: uuidv7Ids,
    signer: new FakeSigner(),
    connectionCredentialKey: 'ab'.repeat(32),
    inputHasher: new FakeInputHasher(),
    dns: new FakeDns(),
    platform: memoryPlatform,
    emailRenderer: { render: () => ({ html: '<p></p>', text: '' }) },
  });
  const invoker = new Invoker(buildRegistry(), uow);
  const run = runSuffix();
  let tenantId = '';
  let target: FollowTarget;
  let podcast: FollowTarget;
  const formId = uuidv7();
  const as = <T>(fn: Parameters<typeof uow.run<T>>[1]) => uow.run(adminOf(tenantId), fn);
  const announcement = (itemId: string, editionId: string | null = uuidv7(), at = new Date()) => ({
    itemId,
    target,
    editionId,
    skipped: editionId ? null : ('no_recipients' as const),
    announcedAt: at,
  });

  beforeAll(async () => {
    await migrateSchema(operatorUrl);
    tenantId = (await testTenant(operatorDb, `follows-${run}`, { name: 'F' })).id;
    await as((ctx) => ctx.forms.insert({ ...probeForm(formId), list: 'de-revolte' }));
    const named = { slug: 'de-revolte', title: { nl: 'De Revolte' } };
    const section = await invoker.run(useCases.createSection, adminOf(tenantId), named);
    target = { kind: 'section', id: section.id };
    const show = await invoker.run(useCases.createPodcast, adminOf(tenantId), named);
    podcast = { kind: 'podcast', id: show.id };
  });
  afterAll(async () => {
    await closeTenantWork(operatorDb, [tenantId]);
    await appDb.destroy();
    await operatorDb.destroy();
  });

  it('keeps one follow per section, replaced on save, its moment only while on', async () => {
    const since = new Date('2026-12-10T08:00:00Z');
    const base = { target, formId, updatedAt: new Date() };
    await as((ctx) => ctx.mailFollows.save({ ...base, enabled: true, enabledSince: since }));
    await as((ctx) => ctx.mailFollows.save({ ...base, enabled: false, enabledSince: null }));
    expect(await as((ctx) => ctx.mailFollows.list())).toEqual([
      expect.objectContaining({ target, formId, enabled: false, enabledSince: null }),
    ]);
    await as((ctx) => ctx.mailFollows.save({ ...base, enabled: true, enabledSince: since }));
    expect(await as((ctx) => ctx.mailFollows.get(target))).toMatchObject({
      enabled: true,
      enabledSince: since,
    });
    // On without a moment, or off with one, is refused by the table itself.
    await expect(
      as((ctx) => ctx.mailFollows.save({ ...base, enabled: true, enabledSince: null }))
    ).rejects.toThrow();
  });

  it('announces an article once, also when two workers announce it together', async () => {
    const itemId = uuidv7();
    const results = await Promise.all([
      as((ctx) => ctx.mailFollows.announce(announcement(itemId))),
      as((ctx) => ctx.mailFollows.announce(announcement(itemId))),
    ]);
    expect(results.sort()).toEqual([false, true]);
    const later = uuidv7();
    await as((ctx) =>
      ctx.mailFollows.announce(announcement(later, null, new Date(Date.now() + 60_000)))
    );
    expect(await as((ctx) => ctx.mailFollows.latest(target))).toMatchObject({
      itemId: later,
      editionId: null,
      skipped: 'no_recipients',
    });
  });

  it('announces an article once to each of its sections', async () => {
    const itemId = uuidv7();
    const other = await invoker.run(useCases.createSection, adminOf(tenantId), {
      slug: 'vandaag',
      title: { nl: 'Vandaag' },
    });
    const second = { ...announcement(itemId), target: { kind: 'section', id: other.id } as const };
    const told = [];
    for (const one of [announcement(itemId), second, second])
      told.push(await as((ctx) => ctx.mailFollows.announce(one)));
    expect(told).toEqual([true, true, false]);
    for (const { id } of [target, other])
      expect(await as((ctx) => ctx.mailFollows.latest({ kind: 'section', id }))).not.toBeNull();
  });

  it('keeps the follow of a podcast beside that of a section, and drops it with the podcast', async () => {
    const itemId = uuidv7();
    const since = new Date('2026-12-30T08:00:00Z');
    const follow = { target: podcast, formId, enabled: true, enabledSince: since };
    await as((ctx) => ctx.mailFollows.save({ ...follow, updatedAt: since }));
    expect((await as((ctx) => ctx.mailFollows.list())).map((f) => f.target)).toEqual([
      target,
      podcast,
    ]);
    // One article, told to both kinds of follower: each once.
    expect(await as((ctx) => ctx.mailFollows.announced(itemId))).toBe(false);
    const told = { ...announcement(itemId), target: podcast };
    expect(await as((ctx) => ctx.mailFollows.announce(told))).toBe(true);
    expect(await as((ctx) => ctx.mailFollows.announced(itemId))).toBe(true);
    expect(await as((ctx) => ctx.mailFollows.announce(told))).toBe(false);
    expect(await as((ctx) => ctx.mailFollows.announce(announcement(itemId)))).toBe(true);
    expect(await as((ctx) => ctx.mailFollows.latest(podcast))).toMatchObject({ itemId });

    const podcastId = podcast.id;
    await invoker.run(useCases.deletePodcast, adminOf(tenantId), { podcastId });
    expect(await as((ctx) => ctx.mailFollows.get(podcast))).toBeNull();
    expect(await as((ctx) => ctx.mailFollows.get(target))).not.toBeNull();
  });

  it('keeps an announcement out of reach of the application role', async () => {
    for (const table of ['mail_follow_announcements', 'mail_podcast_follow_announcements'])
      for (const change of [
        sql`update ${sql.table(table)} set edition_id = null`,
        sql`delete from ${sql.table(table)}`,
      ])
        await expect(
          withTenant(appDb, adminOf(tenantId), (trx) => change.execute(trx))
        ).rejects.toThrow(/permission denied/);
  });
});
