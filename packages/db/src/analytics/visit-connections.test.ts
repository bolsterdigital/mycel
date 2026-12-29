// The connection to the visit counter against Postgres (0120, ADR 044 rule 9): what the memory
// store cannot prove. A tenant never gets another's site or key, also when a row was changed by
// hand; the site's own role cannot write its connection and the platform's cannot read a key back;
// and the key is in no answer, audit row or archive.
//
// Skips without DATABASE_URL, APP_DATABASE_URL and AUTH_DATABASE_URL; in CI that is a failure.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import {
  Invoker,
  UseCaseError,
  buildRegistry,
  systemPrincipal,
  useCases,
  type VisitCounter,
} from '@mycel/core';
import {
  FakeDns,
  FakeInputHasher,
  FakeSigner,
  memoryPlatform,
  runSuffix,
  testPlatformActor,
} from '@mycel/core/testing';
import {
  connectVisits,
  createDb,
  createUnitOfWork,
  disconnectVisits,
  getVisitConnection,
  uuidv7Ids,
} from '../index.js';
import { asRole, enterTenant } from '../infra/roles.js';
import { TABLES } from '../portability/export.js';
import { closeTenantWork, migrateSchema, requireDatabase, testTenant } from '../testing.js';

const { skip, operator: operatorUrl, app: appUrl, auth: authUrl } = requireDatabase('app', 'auth');
const ENCRYPTION = '5a'.repeat(32);

describe.skipIf(skip)('visit connection conformance', () => {
  const operatorDb = createDb(operatorUrl);
  const appDb = createDb(appUrl);
  const authDb = createDb(authUrl);
  const run = runSuffix();
  const asked: { name: string; key: string }[] = [];
  const visitCounter: VisitCounter = {
    async read(site) {
      asked.push(site);
      return { days: [], pages: [], classes: new Map() };
    },
  };
  const invokerWith = (connectionCredentialKey: string) =>
    new Invoker(
      buildRegistry(),
      createUnitOfWork(appDb, {
        clock: { now: () => new Date() },
        ids: uuidv7Ids,
        signer: new FakeSigner(),
        inputHasher: new FakeInputHasher(),
        dns: new FakeDns(),
        platform: memoryPlatform,
        connectionCredentialKey,
        visitCounter,
      })
    );
  const read = (tenantId: string, encryption = ENCRYPTION) =>
    invokerWith(encryption).run(useCases.getSiteVisits, systemPrincipal(tenantId, 'test'), {});
  const connect = (site: { id: string }, name: string, key: string) =>
    connectVisits(authDb, site.id, { site: name, key }, ENCRYPTION, testPlatformActor);

  const a = { id: '', host: '', key: `key-of-site-a-${run}` };
  const b = { id: '', host: '', key: `key-of-site-b-${run}` };

  beforeAll(async () => {
    await migrateSchema(operatorUrl);
    for (const [site, slug] of [
      [a, `bezoek-a-${run}`],
      [b, `bezoek-b-${run}`],
    ] as const) {
      const made = await testTenant(operatorDb, slug);
      site.id = made.id;
      site.host = made.primaryHostname!;
    }
  });
  afterAll(async () => {
    await closeTenantWork(operatorDb, [a.id, b.id].filter(Boolean));
    await Promise.all([operatorDb.destroy(), appDb.destroy(), authDb.destroy()]);
  });

  it('connects from the authentication login and reads each site with its own key', async () => {
    expect(await getVisitConnection(authDb, a.id)).toEqual({ connection: null });
    expect(await read(a.id)).toMatchObject({ available: false, reason: 'not-connected' });
    const made = await connect(a, a.host, a.key);
    expect(Object.keys(made!).sort()).toEqual(['connectedAt', 'site']);
    await connect(b, b.host, b.key);
    expect(await read(a.id)).toMatchObject({ available: true });
    expect(await read(b.id)).toMatchObject({ available: true });
    expect(asked.splice(0)).toEqual([
      { name: a.host, key: a.key },
      { name: b.host, key: b.key },
    ]);
  });

  it("refuses another tenant's hostname, and an unknown tenant", async () => {
    const refused = await connect(a, b.host, a.key).catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(UseCaseError);
    expect(refused).toMatchObject({ code: 'invalid_input' });
    expect(await getVisitConnection(authDb, a.id)).toMatchObject({ connection: { site: a.host } });
    const nobody = { id: uuidv7Ids.next() };
    expect(await connect(nobody, a.host, a.key)).toBeNull();
    expect(await getVisitConnection(authDb, nobody.id)).toBeNull();
    expect(await disconnectVisits(authDb, nobody.id, testPlatformActor)).toBeNull();
  });

  it('asks nothing when a row was changed by hand', async () => {
    // Around the owner's own forced RLS, as an administrator of the database would.
    const change = (set: ReturnType<typeof sql>) =>
      asRole(operatorDb, 'mycel_platform', async (trx) => {
        await sql`select set_config('app.tenant_id', ${a.id}, true)`.execute(trx);
        await sql`update visit_connections set ${set} where tenant_id = ${a.id}`.execute(trx);
      });
    await change(sql`site = ${b.host}`);
    expect(await read(a.id)).toMatchObject({ available: false, reason: 'not-own-site' });

    const theirs = await operatorDb.transaction().execute(async (trx) => {
      await enterTenant(trx, b.id);
      return (await trx.selectFrom('visit_connections').select('ciphertext').execute())[0]!;
    });
    await change(sql`site = ${a.host}, ciphertext = ${theirs.ciphertext}`);
    expect(await read(a.id)).toMatchObject({ available: false, reason: 'no-answer' });
    await connect(a, a.host, a.key);
    expect(await read(a.id, '77'.repeat(32))).toMatchObject({ reason: 'no-answer' });
    expect(asked.splice(0)).toEqual([]);
  });

  it("gives the site's role no way to write, and the platform's none to read the key", async () => {
    const asSite = (statement: ReturnType<typeof sql>) =>
      appDb.transaction().execute(async (trx) => {
        await enterTenant(trx, a.id);
        return statement.execute(trx);
      });
    for (const statement of [
      sql`update visit_connections set site = ${b.host}`,
      sql`delete from visit_connections`,
      sql`insert into visit_connections values (${a.id}, ${b.host}, 'v1:x', now())`,
    ])
      await expect(asSite(statement)).rejects.toThrow(/permission denied/);
    // Another site's row is not there for it.
    expect((await asSite(sql`select site from visit_connections`)).rows).toEqual([
      { site: a.host },
    ]);
    const asPlatform = (statement: ReturnType<typeof sql>) =>
      asRole(authDb, 'mycel_platform', (trx) => statement.execute(trx));
    await expect(asPlatform(sql`select ciphertext from visit_connections`)).rejects.toThrow(
      /permission denied/
    );
    // Without a tenant's context it sees and changes no row at all.
    expect((await asPlatform(sql`select site from visit_connections`)).rows).toEqual([]);
  });

  it('keeps the key out of the audit log and the archive, and forgets it on disconnect', async () => {
    expect(TABLES.visit_connections).toBe('operational');
    expect(await disconnectVisits(authDb, b.id, testPlatformActor)).toEqual({ connection: null });
    expect(await disconnectVisits(authDb, b.id, testPlatformActor)).toEqual({ connection: null });
    expect(await read(b.id)).toMatchObject({ available: false, reason: 'not-connected' });
    const { rows } = await operatorDb.transaction().execute(async (trx) => {
      await enterTenant(trx, b.id);
      return sql<{ operation: string; row: string }>`
        select operation, audit_log::text as row from audit_log
        where operation like 'platform.visits.%' order by occurred_at`.execute(trx);
    });
    // The second disconnect changed nothing and left no row.
    expect(rows.map((r) => r.operation)).toEqual([
      'platform.visits.connect',
      'platform.visits.disconnect',
    ]);
    expect(rows.map((r) => r.row).join()).not.toContain(b.key);
  });
});
