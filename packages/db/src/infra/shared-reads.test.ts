// The reads of one request share a transaction (shared-reads.ts): what may be shared, with whom,
// and what happens when a statement in it fails. The tenant boundary comes first: two sites read
// inside one request must each see their own rows only.
import { Kysely, PostgresDialect, sql } from 'kysely';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_CHROME,
  Invoker,
  anonymousPrincipal,
  buildRegistry,
  notFound,
  systemPrincipal,
  useCases,
} from '@mycel/core';
import {
  FakeClock,
  FakeDns,
  FakeInputHasher,
  FakeSigner,
  memoryPlatform,
  runSuffix,
} from '@mycel/core/testing';
import { createDb, createUnitOfWork, uuidv7Ids, withTenant } from '../index.js';
import { migrateSchema, requireDatabase, testTenant } from '../testing.js';
import type { Database } from './schema.js';
import { sharedReads } from './shared-reads.js';

const { skip, operator, app } = requireDatabase('app');

describe.skipIf(skip)('the shared reads of one request', () => {
  const owner = createDb(operator);
  const statements: string[] = [];
  // One connection: a read that waited for a second one while holding the first would hang.
  const db = new Kysely<Database>({
    dialect: new PostgresDialect({ pool: new pg.Pool({ connectionString: app, max: 1 }) }),
    log: (event) => {
      statements.push(event.query.sql);
    },
  });
  const { read, share } = sharedReads(db, (principal, fn) => withTenant(db, principal, fn));
  const uow = createUnitOfWork(db, {
    clock: new FakeClock(),
    ids: uuidv7Ids,
    signer: new FakeSigner(),
    inputHasher: new FakeInputHasher(),
    dns: new FakeDns(),
    platform: memoryPlatform,
  });
  const invoker = new Invoker(buildRegistry(), uow);
  const visitor = (id: string) => anonymousPrincipal(id, ['content:read']);
  const opened = () => statements.filter((s) => s.includes('set_config')).length;
  const names = (id: string) =>
    read(visitor(id), async (trx) =>
      (await trx.selectFrom('site_settings').select('tenant_id').execute()).map((r) => r.tenant_id)
    );
  let a = '';
  let b = '';

  beforeAll(async () => {
    await migrateSchema(operator);
    const run = runSuffix();
    a = (await testTenant(owner, `reads-a-${run}`)).id;
    b = (await testTenant(owner, `reads-b-${run}`)).id;
    for (const [id, footer] of [
      [a, 'A'],
      [b, 'B'],
    ] as const)
      await invoker.run(useCases.updateSiteChrome, systemPrincipal(id, 'test'), {
        baseVersion: 0,
        chrome: { ...DEFAULT_CHROME, footer: { nl: footer } },
      });
  });
  beforeEach(() => {
    statements.length = 0;
  });
  afterAll(async () => {
    await db.destroy();
    await owner.destroy();
  });

  it('opens one transaction for reads side by side and after each other', async () => {
    await share(async () => {
      expect(await Promise.all([names(a), names(a)])).toEqual([[a], [a]]);
      expect(await names(a)).toEqual([a]);
    });
    expect(opened()).toBe(1);
  });

  it('gives every tenant a transaction of its own', async () => {
    await share(async () => {
      expect(await names(a)).toEqual([a]);
      expect(await names(b)).toEqual([b]);
      expect(await names(a)).toEqual([a]);
    });
    const [forA, forB] = await share(() => Promise.all([names(a), names(b)]));
    expect([forA, forB]).toEqual([[a], [b]]);
  });

  it('shares nothing between two requests, and nothing outside one', async () => {
    await Promise.all([share(() => names(a)), share(() => names(a))]);
    expect(opened()).toBe(2);
    await names(a);
    await names(a);
    expect(opened()).toBe(4);
  });

  it('refuses a write', async () => {
    const write = share(() =>
      read(visitor(a), (trx) => trx.updateTable('site_settings').set({ general: null }).execute())
    );
    await expect(write).rejects.toMatchObject({ code: '25006' });
  });

  it('holds no connection while the request waits for something else', async () => {
    await share(async () => {
      await names(a);
      await new Promise((resolve) => setTimeout(resolve, 5));
      // The pool has one connection: a transaction left open would block this for good.
      expect(await withTenant(db, visitor(b), async () => 'free')).toBe('free');
      expect(await names(a)).toEqual([a]);
    });
    expect(opened()).toBe(3);
  });

  it('keeps a failed statement and a refusal to the read they belong to', async () => {
    await share(async () => {
      const results = await Promise.allSettled([
        read(visitor(a), (trx) => sql`select 1 / 0`.execute(trx)),
        names(a),
      ]);
      expect(results[0]).toMatchObject({ status: 'rejected', reason: { code: '22012' } });
      expect(results[1]).toEqual({ status: 'fulfilled', value: [a] });
      expect(await names(a)).toEqual([a]);
    });
    statements.length = 0;
    await share(async () => {
      const refused = read(visitor(a), async () => Promise.reject(notFound('page', 'x')));
      await expect(refused).rejects.toMatchObject({ code: 'not_found' });
      expect(await names(a)).toEqual([a]);
    });
    expect(opened()).toBe(1);
  });

  it('reads the settings row once for the use cases of a page, and never the files', async () => {
    const page = (id: string) =>
      Promise.all([
        invoker.run(useCases.getSiteTheme, visitor(id), {}),
        invoker.run(useCases.getSiteChrome, visitor(id), {}),
        invoker.run(useCases.getSiteGeneral, visitor(id), {}),
        invoker.run(useCases.getBrandAsset, visitor(id), { kind: 'logo' }),
      ]);
    const [, chrome] = await uow.share(() => page(a));
    expect(chrome.value.footer).toEqual({ nl: 'A' });
    const settings = statements.filter((s) => s.includes('from "site_settings"'));
    expect(settings).toHaveLength(1);
    expect(settings[0]).not.toMatch(/select [^;]*"(logo|font)_bytes"(,| from)/);
    // The next request reads again, so an edit shows at once.
    const { version } = chrome;
    await invoker.run(useCases.updateSiteChrome, systemPrincipal(a, 'test'), {
      baseVersion: version,
      chrome: { ...DEFAULT_CHROME, footer: { nl: 'A2' } },
    });
    const [, next] = await uow.share(() => page(a));
    expect(next.value.footer).toEqual({ nl: 'A2' });
  });
});
