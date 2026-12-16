// Following a section by mail against Postgres (migration 0097, MY-318). The memory suite (core
// `mailing/follow.test.ts`) proves which publication announces what; this one proves what only
// the database can: one follow per section that saving replaces, an article announced once even
// when two workers announce it together, the switch and its moment kept in step, and the
// application role unable to rewrite an announcement.
//
// Skips without DATABASE_URL and APP_DATABASE_URL; in CI that is a failure.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import { Invoker, buildRegistry, useCases } from '@mycel/core';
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
  let sectionId = '';
  const formId = uuidv7();
  const as = <T>(fn: Parameters<typeof uow.run<T>>[1]) => uow.run(adminOf(tenantId), fn);
  const announcement = (itemId: string, editionId: string | null = uuidv7(), at = new Date()) => ({
    itemId,
    sectionId,
    editionId,
    skipped: editionId ? null : ('no_recipients' as const),
    announcedAt: at,
  });

  beforeAll(async () => {
    await migrateSchema(operatorUrl);
    tenantId = (await testTenant(operatorDb, `follows-${run}`, { name: 'F' })).id;
    await as((ctx) => ctx.forms.insert({ ...probeForm(formId), list: 'de-revolte' }));
    sectionId = (
      await invoker.run(useCases.createSection, adminOf(tenantId), {
        slug: 'de-revolte',
        title: { nl: 'De Revolte' },
      })
    ).id;
  });
  afterAll(async () => {
    await closeTenantWork(operatorDb, [tenantId]);
    await appDb.destroy();
    await operatorDb.destroy();
  });

  it('keeps one follow per section, replaced on save, its moment only while on', async () => {
    const since = new Date('2026-12-10T08:00:00Z');
    const base = { sectionId, formId, updatedAt: new Date() };
    await as((ctx) => ctx.mailFollows.save({ ...base, enabled: true, enabledSince: since }));
    await as((ctx) => ctx.mailFollows.save({ ...base, enabled: false, enabledSince: null }));
    expect(await as((ctx) => ctx.mailFollows.list())).toEqual([
      expect.objectContaining({ sectionId, formId, enabled: false, enabledSince: null }),
    ]);
    await as((ctx) => ctx.mailFollows.save({ ...base, enabled: true, enabledSince: since }));
    expect(await as((ctx) => ctx.mailFollows.get(sectionId))).toMatchObject({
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
    expect(await as((ctx) => ctx.mailFollows.latest(sectionId))).toMatchObject({
      itemId: later,
      editionId: null,
      skipped: 'no_recipients',
    });
  });

  it('keeps an announcement out of reach of the application role', async () => {
    await expect(
      withTenant(appDb, adminOf(tenantId), (trx) =>
        sql`update mail_follow_announcements set edition_id = null`.execute(trx)
      )
    ).rejects.toThrow(/permission denied/);
    await expect(
      withTenant(appDb, adminOf(tenantId), (trx) =>
        sql`delete from mail_follow_announcements`.execute(trx)
      )
    ).rejects.toThrow(/permission denied/);
  });
});
