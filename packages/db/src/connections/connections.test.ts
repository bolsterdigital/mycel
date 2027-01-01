// Real RLS and encryption, beyond the in-memory core test: tenant B must not see A's metadata
// or encrypted credential, and an export must not carry credential ciphertext.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import {
  Invoker,
  buildRegistry,
  systemPrincipal,
  useCases,
  planConnectionIntent,
  runConnectionIntent,
  CONNECTION_DIRECTIONS,
  CONNECTION_PROVIDERS,
  CREDENTIAL_MODES,
  DEFAULT_ACCESS,
  ConnectionFailure,
  ConnectionIntentState,
} from '@mycel/core';
import {
  FakeDns,
  FakeInputHasher,
  FakeSigner,
  memoryPlatform,
  FakeClock,
  FakeConnectionTransport,
  runSuffix,
} from '@mycel/core/testing';
import {
  createDb,
  createUnitOfWork,
  credentialKey,
  decryptCredential,
  encryptCredential,
  TABLES,
  uuidv7,
  uuidv7Ids,
  applyErasures,
  withTenant,
} from '../index.js';

const { skip, operator: operatorUrl, app: appUrl } = requireDatabase('app');

import { closeTenantWork, requireDatabase, testTenant, migrateSchema } from '../testing.js';

const key = '10'.repeat(32);
const input = {
  provider: 'webhook' as const,
  accountRef: null,
  externalOwner: 'Example organisation',
  maintainer: 'Maintainer',
  purpose: 'Newsletter',
  direction: 'outbound' as const,
  dataAuthority: 'mycel' as const,
  consentAuthority: 'mycel' as const,
  consentScopes: ['newsletter:main'],
  formIds: [],
  destination: 'https://hooks.example.org/mycel',
  contractVersion: 'v1',
  adapterVersion: 'v1',
};

it('authenticates credential ciphertext to tenant, connection and version', () => {
  const cipher = encryptCredential('test-token', credentialKey(key), 'tenant-a', 'connection-a', 2);
  expect(cipher).not.toContain('test-token');
  expect(decryptCredential(cipher, credentialKey(key), 'tenant-a', 'connection-a', 2)).toBe(
    'test-token'
  );
  expect(() =>
    decryptCredential(cipher, credentialKey(key), 'tenant-b', 'connection-a', 2)
  ).toThrow();
  expect(() =>
    decryptCredential(cipher, credentialKey(key), 'tenant-a', 'connection-a', 3)
  ).toThrow();
  expect(TABLES.connections).toBe('export');
  expect(TABLES.connection_credentials).toBe('operational');
});

describe.skipIf(skip)('managed connection storage', () => {
  const operatorDb = createDb(operatorUrl);
  const appDb = createDb(appUrl);
  const clock = new FakeClock(new Date());
  const uow = createUnitOfWork(appDb, {
    clock,
    ids: uuidv7Ids,
    signer: new FakeSigner(),
    inputHasher: new FakeInputHasher(),
    dns: new FakeDns({ 'hooks.example.org': ['8.8.8.8'] }),
    platform: memoryPlatform,
    connectionCredentialKey: key,
  });
  const invoker = new Invoker(buildRegistry(), uow);
  const suffix = runSuffix();
  let a = '';
  let b = '';

  beforeAll(async () => {
    await migrateSchema(operatorUrl);
    const tenant = async (slug: string) => (await testTenant(operatorDb, slug)).id;
    a = await tenant(`connections-a-${suffix}`);
    b = await tenant(`connections-b-${suffix}`);
  });
  afterAll(async () => {
    if (a) await closeTenantWork(operatorDb, [a]);
    if (b) await closeTenantWork(operatorDb, [b]);
    await operatorDb.destroy();
    await appDb.destroy();
  });

  // Migration 0028 copies the core value sets into check constraints; this keeps them equal, so a
  // value cannot be stored that no code serves, nor produced that the database refuses.
  it('stores exactly the provider, direction, state and failure values the core defines', async () => {
    const checks = await sql<{ name: string; def: string }>`
      select conname as name, pg_get_constraintdef(oid) as def from pg_constraint
      where conrelid in ('connections'::regclass, 'connection_intents'::regclass,
          'connection_credentials'::regclass)
        and contype = 'c'`.execute(operatorDb);
    const values = (name: string) =>
      [...(checks.rows.find((c) => c.name === name)?.def ?? '').matchAll(/'([a-z_]+)'::text/g)]
        .map((m) => m[1])
        .sort();
    expect(values('connections_provider_check')).toEqual([...CONNECTION_PROVIDERS].sort());
    expect(values('connections_direction_check')).toEqual([...CONNECTION_DIRECTIONS].sort());
    expect(values('connection_credentials_mode_check')).toEqual([...CREDENTIAL_MODES].sort());
    expect(values('connection_intents_state_check')).toEqual(
      [...ConnectionIntentState.options].sort()
    );
    expect(values('connection_intents_failure_check')).toEqual(
      [...ConnectionFailure.options].sort()
    );
  });

  it('keeps metadata and ciphertext within A, and the secret out of reads and audit', async () => {
    const pa = systemPrincipal(a, 'test');
    const pb = systemPrincipal(b, 'test');
    const workerA = systemPrincipal(a, 'connections.run');
    const workerB = systemPrincipal(b, 'connections.run');
    const created = await invoker.run(useCases.createConnection, pa, input);
    const replaced = await invoker.run(useCases.replaceConnectionCredential, pa, {
      id: created.id,
      baseVersion: created.version,
      secret: 'private-connector-token',
    });
    expect(replaced).toMatchObject({
      version: 2,
      credentialVersion: 1,
      credentialStatus: 'connected',
      credentialMode: null,
    });
    expect(JSON.stringify(replaced)).not.toContain('private-connector-token');
    await expect(invoker.run(useCases.getConnection, pb, { id: created.id })).rejects.toMatchObject(
      { code: 'not_found' }
    );
    expect((await invoker.run(useCases.listConnections, pb, {})).connections).toEqual([]);
    const secret = await operatorDb
      .selectFrom('connection_credentials')
      .selectAll()
      .where('connection_id', '=', created.id)
      .executeTakeFirstOrThrow();
    expect(secret.ciphertext).not.toContain('private-connector-token');
    expect(decryptCredential(secret.ciphertext, Buffer.from(key, 'hex'), a, created.id, 1)).toBe(
      'private-connector-token'
    );
    expect(await uow.run(workerA, (ctx) => ctx.connections.credential(created.id, 1))).toBeNull();
    const active = await invoker.run(useCases.resumeConnection, pa, {
      id: created.id,
      baseVersion: replaced.version,
    });
    expect(await uow.run(pa, (ctx) => ctx.connections.credential(created.id, 1))).toBeNull();
    expect(await uow.run(workerA, (ctx) => ctx.connections.credential(created.id, 1))).toBe(
      'private-connector-token'
    );
    expect(await uow.run(workerB, (ctx) => ctx.connections.credential(created.id, 1))).toBeNull();
    expect(await uow.run(workerA, (ctx) => ctx.connections.credential(created.id, 2))).toBeNull();
    expect(() =>
      decryptCredential(secret.ciphertext, Buffer.from(key, 'hex'), b, created.id, 1)
    ).toThrow();
    const audit = await operatorDb
      .selectFrom('audit_log')
      .selectAll()
      .where('tenant_id', '=', a)
      .where('operation', 'like', 'connections.%')
      .execute();
    expect(JSON.stringify(audit)).not.toContain('private-connector-token');
    const tables = await sql<{
      table_name: string;
    }>`select table_name from information_schema.tables
      where table_schema = 'public' and table_name in ('connections', 'connection_credentials')`.execute(
      operatorDb
    );
    expect(tables.rows.map((row) => row.table_name).sort()).toEqual([
      'connection_credentials',
      'connections',
    ]);
    const disconnected = await invoker.run(useCases.disconnectConnection, pa, {
      id: created.id,
      baseVersion: active.version,
    });
    expect(await uow.run(workerA, (ctx) => ctx.connections.credential(created.id, 1))).toBeNull();
    expect(disconnected).toMatchObject({
      state: 'disconnected',
      credentialStatus: 'reconnect-required',
      credentialVersion: 1,
    });
    expect(await invoker.run(useCases.getConnection, pa, { id: created.id })).toMatchObject({
      state: 'disconnected',
      credentialStatus: 'reconnect-required',
      credentialVersion: 1,
    });
    expect((await invoker.run(useCases.listConnections, pa, {})).connections).toContainEqual(
      expect.objectContaining({
        id: created.id,
        state: 'disconnected',
        credentialStatus: 'reconnect-required',
        credentialVersion: 1,
      })
    );
    expect(
      await operatorDb
        .selectFrom('connection_credentials')
        .select('connection_id')
        .where('connection_id', '=', created.id)
        .executeTakeFirst()
    ).toBeUndefined();
  });

  // MY-262 PR 3: the mode of a Mollie key sits beside its ciphertext, follows a replacement and
  // goes with the key on a disconnect; tenant B never reads it.
  it('keeps the mode of a Mollie key beside it, replaced with it and gone with it', async () => {
    const pa = systemPrincipal(a, 'test');
    const pb = systemPrincipal(b, 'test');
    const mollie = { ...input, provider: 'mollie' as const, consentScopes: [], destination: null };
    const created = await invoker.run(useCases.createConnection, pa, mollie);
    const save = (secret: string, baseVersion: number) =>
      invoker.run(useCases.replaceConnectionCredential, pa, {
        id: created.id,
        baseVersion,
        secret,
      });
    const test = await save(`test_${'a'.repeat(30)}`, created.version);
    expect(test.credentialMode).toBe('test');
    const live = await save(`live_${'b'.repeat(30)}`, test.version);
    expect(live.credentialMode).toBe('live');
    const stored = await operatorDb
      .selectFrom('connection_credentials')
      .select('mode')
      .where('connection_id', '=', created.id)
      .executeTakeFirstOrThrow();
    expect(stored.mode).toBe('live');
    expect((await invoker.run(useCases.listConnections, pb, {})).connections).toEqual([]);
    const gone = await invoker.run(useCases.disconnectConnection, pa, {
      id: created.id,
      baseVersion: live.version,
    });
    expect(gone.credentialMode).toBeNull();
  });

  async function planned() {
    const p = systemPrincipal(a, 'connection-conformance');
    let c = await invoker.run(useCases.createConnection, p, input);
    c = await invoker.run(useCases.replaceConnectionCredential, p, {
      id: c.id,
      baseVersion: c.version,
      secret: 'test-only',
    });
    c = await invoker.run(useCases.resumeConnection, p, { id: c.id, baseVersion: c.version });
    const supporterId = uuidv7();
    const at = clock.now().toISOString();
    await uow.run(p, (ctx) =>
      ctx.supporters.saveProjection({
        id: supporterId,
        email: `${supporterId}@example.org`,
        lists: ['newsletter:main'],
        pendingLists: [],
        grants: [],
        lastSeenAt: null,
        mailBlock: null,
        firstSeen: at,
        lastActivity: at,
        appliedThrough: { at, id: 'fixture' },
      })
    );
    const request = {
      connectionId: c.id,
      connectionVersion: c.version,
      businessId: uuidv7(),
      source: 'fixture',
      mappingVersion: 'v1',
      supporterId,
      scope: 'newsletter:main',
    };
    return { p, c, request };
  }

  it('keeps Mailchimp baselines insert-only under RLS and removes provider hashes on erasure', async () => {
    const { p, c, request } = await planned();
    const intent = await uow.run(p, (ctx) => planConnectionIntent(ctx, request));
    const receipt = {
      intentId: intent.id,
      connectionId: c.id,
      supporterId: request.supporterId,
      memberHash: 'a'.repeat(32),
      baselineStatus: 'absent' as const,
      baselineChangedAt: null,
      requestedAt: clock.now(),
      status: 'pending' as const,
      observedAt: clock.now(),
      confirmedAt: null,
      retryable: false,
    };
    expect(await uow.run(p, (ctx) => ctx.mailchimpReceipts.insert(receipt))).toBe(true);
    expect(
      await uow.run(p, (ctx) =>
        ctx.mailchimpReceipts.insert({ ...receipt, baselineStatus: 'subscribed' })
      )
    ).toBe(false);
    const other = systemPrincipal(b, 'test');
    expect(await uow.run(other, (ctx) => ctx.mailchimpReceipts.get(intent.id))).toBeNull();
    expect(
      await uow.run(other, (ctx) => ctx.mailchimpReceipts.forMember(c.id, receipt.memberHash))
    ).toBeNull();
    await uow.run(other, (ctx) =>
      ctx.mailchimpReceipts.observe(intent.id, 'subscribed', clock.now(), clock.now())
    );
    expect(await uow.run(p, (ctx) => ctx.mailchimpReceipts.get(intent.id))).toEqual(receipt);
    await uow.run(p, (ctx) => ctx.mailchimpReceipts.retryable(intent.id, true));
    expect((await uow.run(p, (ctx) => ctx.mailchimpReceipts.get(intent.id)))!.retryable).toBe(true);
    expect(TABLES.mailchimp_receipts).toBe('operational');
    await uow.run(p, (ctx) =>
      ctx.erasures.register(request.supporterId, `${request.supporterId}@example.org`)
    );
    await applyErasures(operatorDb, a);
    expect(await uow.run(p, (ctx) => ctx.mailchimpReceipts.get(intent.id))).toBeNull();
  });

  it('rolls back intent and job together, deduplicates concurrent inserts, and fences stale updates', async () => {
    const { p, request } = await planned();
    let rolledBackId = '';
    await expect(
      uow.run(p, async (ctx) => {
        rolledBackId = (await planConnectionIntent(ctx, request)).id;
        throw new Error('rollback');
      })
    ).rejects.toThrow('rollback');
    expect(
      await uow.run(p, (ctx) =>
        ctx.connectionIntents.byBusiness(request.connectionId, request.businessId)
      )
    ).toBeNull();
    expect(
      await withTenant(appDb, p, (trx) =>
        trx
          .selectFrom('jobs')
          .select('id')
          .where('key', '=', `connections.run:${a}:${rolledBackId}`)
          .execute()
      )
    ).toEqual([]);
    const rows = await Promise.all([
      uow.run(p, (ctx) => planConnectionIntent(ctx, request)),
      uow.run(p, (ctx) => planConnectionIntent(ctx, request)),
    ]);
    const row = rows[0]!;
    expect(rows[1]?.id).toBe(row.id);
    const jobs = await withTenant(appDb, p, (trx) =>
      trx
        .selectFrom('jobs')
        .select('id')
        .where('tenant_id', '=', a)
        .where('key', '=', `connections.run:${a}:${row.id}`)
        .execute()
    );
    expect(jobs).toHaveLength(1);
    const [first, second] = await Promise.all([
      uow.run(p, (ctx) =>
        ctx.connectionIntents.replace({ ...row, state: 'unknown' }, row.revision)
      ),
      uow.run(p, (ctx) =>
        ctx.connectionIntents.replace({ ...row, state: 'unknown' }, row.revision)
      ),
    ]);
    expect([first, second].filter(Boolean)).toHaveLength(1);
    expect(
      await uow.run(systemPrincipal(b, 'test'), (ctx) => ctx.connectionIntents.get(row.id))
    ).toBeNull();
    expect(
      await uow.run(systemPrincipal(b, 'test'), (ctx) =>
        ctx.connectionIntents.replace({ ...row, state: 'succeeded' }, 1)
      )
    ).toBe(false);
    expect(TABLES.connection_intents).toBe('operational');
    expect(TABLES.connection_attempts).toBe('operational');
  });

  it('recovers committed uncertainty under RLS without a second effect and detaches erased references', async () => {
    const { p, request } = await planned();
    const row = await uow.run(p, (ctx) => planConnectionIntent(ctx, request));
    const transport = new FakeConnectionTransport();
    transport.result = 'unknown';
    const deps = {
      uow,
      clock,
      transport,
      identity: {
        tenantAccess: async () => ({ ...DEFAULT_ACCESS, entitlements: p.entitlements }),
      },
      sources: {
        fixture: { prepare: async () => ({ ready: true as const, payload: { synthetic: true } }) },
      },
    };
    await runConnectionIntent(deps, b, row.id);
    expect(transport.dispatched).toHaveLength(0);
    await Promise.all([runConnectionIntent(deps, a, row.id), runConnectionIntent(deps, a, row.id)]);
    expect(transport.dispatched).toHaveLength(1);
    clock.advance(120_000);
    transport.lookup = 'succeeded';
    await runConnectionIntent(deps, a, row.id);
    expect(transport.reconciled).toHaveLength(1);
    expect(await uow.run(p, (ctx) => ctx.connectionIntents.get(row.id))).toMatchObject({
      state: 'succeeded',
    });
    expect(
      await uow.run(systemPrincipal(b, 'test'), (ctx) => ctx.connectionIntents.attempts(row.id))
    ).toEqual([]);
    expect(await uow.run(p, (ctx) => ctx.connectionIntents.attempts(row.id))).toHaveLength(4);
    await uow.run(p, (ctx) =>
      ctx.erasures.register(request.supporterId, `${request.supporterId}@example.org`)
    );
    await applyErasures(operatorDb, a);
    expect(await uow.run(p, (ctx) => ctx.connectionIntents.get(row.id))).toMatchObject({
      state: 'succeeded',
      supporterId: null,
      failure: 'erasure',
    });
  });

  // MY-252 PR 3: the payment adapter gets the key of the site's own active `mollie` connection,
  // read in the transaction that needs it, and nothing for another site or a paused connection.
  it('hands the payment adapter only this site’s active Mollie key', async () => {
    const asked: string[] = [];
    const keys = createUnitOfWork(appDb, {
      clock,
      ids: uuidv7Ids,
      signer: new FakeSigner(),
      inputHasher: new FakeInputHasher(),
      dns: new FakeDns({}),
      platform: memoryPlatform,
      connectionCredentialKey: key,
      paymentProvider: ({ tenantId, apiKey, connected }) => ({
        id: 'probe',
        ready: connected,
        createCheckout: async () => {
          throw new Error('unused');
        },
        fetchPayment: async () => {
          asked.push(`${tenantId === a ? 'a' : 'b'}:${(await apiKey()) ?? 'none'}`);
          return null;
        },
      }),
    });
    // `ready` answers without the key what `apiKey` finds with it.
    const ready: boolean[] = [];
    const ask = (tenantId: string) =>
      keys.run(systemPrincipal(tenantId, 'test'), async (ctx) => {
        ready.push(await ctx.paymentProvider!.ready!());
        await ctx.paymentProvider!.fetchPayment('x');
      });
    const pa = systemPrincipal(a, 'test');
    const created = await invoker.run(useCases.createConnection, pa, {
      ...input,
      provider: 'mollie',
      consentScopes: [],
      destination: null,
    });
    const keyed = await invoker.run(useCases.replaceConnectionCredential, pa, {
      id: created.id,
      baseVersion: created.version,
      secret: `test_${'x'.repeat(30)}`,
    });
    await ask(a);
    const active = await invoker.run(useCases.resumeConnection, pa, {
      id: created.id,
      baseVersion: keyed.version,
    });
    await ask(a);
    await ask(b);
    await invoker.run(useCases.pauseConnection, pa, {
      id: created.id,
      baseVersion: active.version,
    });
    await ask(a);
    expect(asked).toEqual(['a:none', `a:test_${'x'.repeat(30)}`, 'b:none', 'a:none']);
    expect(ready).toEqual([false, true, false, false]);
  });
});
