// Removing a site against Postgres (ADR 015 rule 7, ADR 011 rule 2, migration 0118). Two sites
// with a page, a form with a signup, media files, a member, a key, a hostname, a gift, a
// newsletter and a campaign. A is suspended, registered and removed: no table holds a row of it,
// its files are gone, its lone operator is erased and the one it shares with B is not; B keeps
// every row and file. The catalog half holds every table with a tenant_id to the removal policy,
// so a table a later migration adds fails here until `tenant_removal_rights` names it. Then the
// refusals (active, gifts that run, a held slug, a removed id), the revocation, a site a restore
// brought back, a site that was switched on again, and the merge of a snapshot's register into a
// restored database (docker/backup/merge-removals.sql).
//
// Skips without DATABASE_URL and APP_DATABASE_URL; in CI that is a failure.

import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql, type Kysely } from 'kysely';
import {
  Invoker,
  buildRegistry,
  hasRunningGifts,
  supporterIngestSubscriber,
  systemPrincipal,
  useCases,
} from '@mycel/core';
import {
  FakeDns,
  FakeInputHasher,
  FakeSigner,
  MemoryBlobStore,
  expectCode,
  memoryBrandProcessor,
  memoryImageProcessor,
  memoryPlatform,
  probeForm,
  publishProbePage,
  runSuffix,
} from '@mycel/core/testing';
import {
  applyTenantRemoval,
  createDb,
  createTenant,
  createUnitOfWork,
  getTenant,
  listTenantRemovals,
  pendingTenantRemovals,
  registerTenantRemoval,
  revokeTenantRemoval,
  setStatus,
  uuidv7,
  uuidv7Ids,
} from '../index.js';
import { asRole, enterTenant, enterTenantRemoval, setRole } from '../infra/roles.js';
import type { Database } from '../infra/schema.js';
import { seedCampaign } from '../portability/campaigns.fixture.js';
import { seedEdition } from '../portability/editions.fixture.js';
import { TABLES } from '../portability/export.js';
import { seedNavigation } from '../portability/navigation.fixture.js';
import { seedPayment } from '../portability/payments.fixture.js';
import { closeTenantWork, migrateSchema, requireDatabase, testTenant } from '../testing.js';

const { skip, operator: operatorUrl, app: appUrl } = requireDatabase('app');

const by = { actorId: 'removal-test', hasher: new FakeInputHasher() };

describe.skipIf(skip)('removing a site (ADR 015 rule 7)', () => {
  const operatorDb = createDb(operatorUrl);
  const appDb = createDb(appUrl);
  const run = runSuffix();
  const blobs = new MemoryBlobStore();
  const uow = createUnitOfWork(appDb, {
    clock: { now: () => new Date() },
    ids: uuidv7Ids,
    signer: new FakeSigner(),
    inputHasher: new FakeInputHasher(),
    dns: new FakeDns(),
    platform: memoryPlatform,
    media: { blobs, images: memoryImageProcessor },
    brandProcessor: memoryBrandProcessor,
    connectionCredentialKey: '10'.repeat(32),
  });
  const invoker = new Invoker(buildRegistry(), uow);
  const site = { a: '', b: '' };
  const slug = { a: `gone-a-${run}`, b: `gone-b-${run}` };
  const operator = { lone: '', shared: '' };
  const made: string[] = [];

  const gifts = (id: string) => uow.run(systemPrincipal(id, 'removal-test'), hasRunningGifts);
  const register = (id: string, eraseOperators = false) =>
    registerTenantRemoval(operatorDb, id, { eraseOperators }, by, gifts);
  const apply = (tenantId: string, s: string) =>
    applyTenantRemoval(operatorDb, blobs, { tenantId, slug: s }, by);
  const inTenant = <T>(tenantId: string, fn: (trx: Kysely<Database>) => Promise<T>) =>
    appDb.transaction().execute(async (trx) => {
      await enterTenant(trx, tenantId);
      return fn(trx);
    });
  const files = async (tenantId: string) => {
    const keys: string[] = [];
    for (const prefix of [`tenants/${tenantId}/`, `exports/${tenantId}/`])
      for await (const { key } of blobs.list(prefix)) keys.push(key);
    return keys;
  };
  /** Rows of a few tables every fixture site fills, as the site itself reads them. */
  const sample = (tenantId: string) =>
    inTenant(tenantId, async (trx) => {
      const { rows } = await sql<{ n: string }>`
        select (select count(*) from forms) || ':' || (select count(*) from content_items) || ':' ||
               (select count(*) from supporters) || ':' || (select count(*) from media) || ':' ||
               (select count(*) from tenant_memberships) || ':' || (select count(*) from payments)
               as n`.execute(trx);
      return rows[0]!.n;
    });
  const tenantTables = async () =>
    (
      await sql<{ name: string }>`
        select c.relname::text as name
        from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relispartition
          and exists (select 1 from pg_attribute a
                      where a.attrelid = c.oid and a.attname = 'tenant_id' and not a.attisdropped)
        order by 1`.execute(operatorDb)
    ).rows.map((r) => r.name);

  async function populate(tenantId: string, s: string) {
    const admin = systemPrincipal(tenantId, 'removal-test');
    const formId = uuidv7();
    await uow.run(admin, (ctx) => ctx.forms.insert(probeForm(formId)));
    await publishProbePage(invoker, admin, formId);
    await invoker.run(useCases.createKey, admin, { name: 'k', capabilities: ['content:read'] });
    await invoker.run(useCases.addHostname, admin, { hostname: `www.${s}.example` });
    await invoker.run(useCases.uploadMedia, admin, useCases.uploadMedia.examples[0].input);
    const email = `supporter-${s}@example.org`;
    const submitted = await invoker.run(useCases.submitForm, admin, {
      formId,
      values: { email, consent: true },
      locale: 'nl',
    });
    if (submitted.status !== 'accepted') throw new Error(`signup ${submitted.status}`);
    await supporterIngestSubscriber(uow).handle({
      id: uuidv7(),
      type: 'newsletter.subscribed',
      tenantId,
      occurredAt: new Date(),
      actor: { kind: 'system', job: 'removal-test' },
      props: {
        email,
        list: 'newsletter',
        formId,
        submissionId: submitted.submissionId,
        locale: 'nl',
        pageUrl: null,
        consentTextVersion: 'v1',
        confirmed: true,
      },
    });
    await seedCampaign(invoker, operatorDb, admin, email);
    await seedPayment(operatorDb, admin, email);
    await seedNavigation(invoker, admin);
    await seedEdition(invoker, uow, admin);
  }

  const invite = async (tenantId: string, email: string) =>
    (
      await invoker.run(useCases.inviteMember, systemPrincipal(tenantId, 'removal-test'), {
        email,
        capabilities: ['tenant:admin'],
      })
    ).operatorId;

  beforeAll(async () => {
    await migrateSchema(operatorUrl);
    for (const key of ['a', 'b'] as const) {
      site[key] = (await testTenant(operatorDb, slug[key], { locales: ['nl', 'en'] })).id;
      await populate(site[key], slug[key]);
    }
    made.push(site.b);
    operator.lone = await invite(site.a, `lone-${run}@example.org`);
    operator.shared = await invite(site.a, `shared-${run}@example.org`);
    expect(await invite(site.b, `shared-${run}@example.org`)).toBe(operator.shared);
  }, 120_000);

  afterAll(async () => {
    await closeTenantWork(operatorDb, made);
    await operatorDb.destroy();
    await appDb.destroy();
  });

  describe('the role', () => {
    it('gives every table with a tenant_id the removal policy and the delete grant', async () => {
      const tables = await tenantTables();
      // Every one of them has its place in the export catalog too; the two lists move together.
      expect(tables.filter((t) => !(t in TABLES))).toEqual([]);
      const { rows } = await sql<{ name: string }>`
        select tablename as name from pg_policies
        where schemaname = 'public' and policyname = 'tenant_removal' and cmd = 'DELETE'
          and roles = '{mycel_removal}' and qual = '(tenant_id = current_tenant_id())'
        order by 1`.execute(operatorDb);
      expect(rows.map((r) => r.name)).toEqual(tables);
      const { rows: granted } = await sql<{ name: string }>`
        select table_name as name from information_schema.role_table_grants
        where grantee = 'mycel_removal' and privilege_type = 'DELETE' order by 1`.execute(
        operatorDb
      );
      expect(granted.map((r) => r.name)).toEqual(tables);
      // A delete without `where` is only as narrow as the policy: never on a table without one.
      const { rows: open } = await sql<{ name: string }>`
        select c.relname::text as name from pg_class c
        where has_table_privilege('mycel_removal', c.oid, 'DELETE')
          and c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
          and not (c.relrowsecurity and c.relforcerowsecurity)`.execute(operatorDb);
      expect(open).toEqual([]);
    });

    it('may delete and nothing else, and reaches the tenant row through one function only', async () => {
      const { rows } = await sql<{ privilege: string; n: string }>`
        select privilege_type as privilege, count(*) as n from (
          select privilege_type from information_schema.role_table_grants
          where grantee = 'mycel_removal'
          union all
          select privilege_type from information_schema.role_column_grants
          where grantee = 'mycel_removal') g
        group by 1`.execute(operatorDb);
      expect(rows.map((r) => r.privilege)).toEqual(['DELETE']);
      const { rows: tenants } = await sql<{ d: boolean; f: boolean; login: boolean }>`
        select has_table_privilege('mycel_removal', 'tenants', 'DELETE') as d,
               has_function_privilege('mycel_removal', 'remove_current_tenant()', 'EXECUTE') as f,
               (select rolcanlogin from pg_roles where rolname = 'mycel_removal') as login`.execute(
        operatorDb
      );
      expect(tenants[0]).toEqual({ d: false, f: true, login: false });
    });

    it('cannot be entered by the application login', async () => {
      await expect(
        appDb.transaction().execute((trx) => setRole(trx, 'mycel_removal'))
      ).rejects.toThrow(/permission denied/);
    });
  });

  describe('registering', () => {
    it('answers null for an unknown site and refuses a site that is not suspended', async () => {
      expect(await register(uuidv7())).toBeNull();
      await expectCode(register(site.a), 'conflict');
      expect(await listTenantRemovals(operatorDb)).not.toContainEqual(
        expect.objectContaining({ tenantId: site.a })
      );
    });

    it('refuses a suspended site whose gifts still run, and registers once they ended', async () => {
      await setStatus(operatorDb, site.a, 'suspended', by);
      await expectCode(register(site.a), 'conflict');
      await inTenant(site.a, (trx) =>
        sql`update subscriptions set status = 'cancelled', next_charge_at = null`.execute(trx)
      );
      const removal = await register(site.a, true);
      expect(removal).toMatchObject({
        tenantId: site.a,
        slug: slug.a,
        requestedBy: 'removal-test',
        eraseOperators: true,
        appliedAt: null,
        revokedAt: null,
      });
      expect(await pendingTenantRemovals(operatorDb)).toContainEqual(
        expect.objectContaining({ tenantId: site.a, exists: true, blocked: false })
      );
    });
  });

  describe('removing', () => {
    let before = '';

    it('removes every row and file of the site and leaves the other site alone', async () => {
      before = await sample(site.b);
      const filesOfB = await files(site.b);
      expect((await files(site.a)).length).toBeGreaterThan(0);
      expect(filesOfB.length).toBeGreaterThan(0);

      const result = await apply(site.a, slug.a);
      expect(result).toMatchObject({ tenantId: site.a, slug: slug.a, operators: 1 });
      expect(result!.rows).toBeGreaterThan(40);
      expect(result!.files).toBeGreaterThan(0);

      expect(await getTenant(operatorDb, site.a)).toBeNull();
      expect(await files(site.a)).toEqual([]);
      expect(await sample(site.b)).toBe(before);
      expect(await files(site.b)).toEqual(filesOfB);
      expect(await getTenant(operatorDb, site.b)).toMatchObject({ slug: slug.b });
    });

    it('leaves no row of the site in any table', async () => {
      // The role's own delete, per table, finds nothing left. It reads no table, so this holds
      // on an owner that row level security binds as well as on a superuser.
      const left: Record<string, number> = {};
      await operatorDb.transaction().execute(async (trx) => {
        await enterTenantRemoval(trx, site.a);
        for (const table of await tenantTables()) {
          const gone = await sql`delete from ${sql.table(table)}`.execute(trx);
          if (gone.numAffectedRows) left[table] = Number(gone.numAffectedRows);
        }
      });
      expect(left).toEqual({});
    });

    it('erases the operator this was the only site of, and keeps the one of another site', async () => {
      const accounts = await asRole(operatorDb, 'mycel_platform', (trx) =>
        trx
          .selectFrom('operators')
          .select('id')
          .where('id', 'in', [operator.lone, operator.shared])
          .execute()
      );
      expect(accounts.map((a) => a.id)).toEqual([operator.shared]);
      const erased = await asRole(operatorDb, 'mycel_platform', (trx) =>
        trx
          .selectFrom('operator_erasures')
          .select('operator_id')
          .where('operator_id', 'in', [operator.lone, operator.shared])
          .execute()
      );
      expect(erased.map((e) => e.operator_id)).toEqual([operator.lone]);
    });

    it('says so in the register, and a second run has nothing to do', async () => {
      const row = (await listTenantRemovals(operatorDb)).find((r) => r.tenantId === site.a);
      expect(row?.appliedAt).toBeInstanceOf(Date);
      expect(await pendingTenantRemovals(operatorDb)).not.toContainEqual(
        expect.objectContaining({ tenantId: site.a })
      );
      expect(await apply(site.a, slug.a)).toMatchObject({ rows: 0, files: 0, operators: 0 });
    });
  });

  describe('the register afterwards', () => {
    it('holds the slug and refuses the id of the removed site', async () => {
      await expectCode(testTenant(operatorDb, slug.a), 'conflict');
      await expectCode(
        createTenant(
          operatorDb,
          { id: site.a, slug: `back-${run}`, name: 'Back', locales: ['nl'] },
          memoryPlatform,
          by
        ),
        'conflict'
      );
    });

    it('removes a registered site again when a restore brought it back, whatever its status', async () => {
      await asRole(operatorDb, 'mycel_platform', (trx) =>
        trx
          .insertInto('tenants')
          .values({
            id: site.a,
            slug: slug.a,
            name: 'Restored',
            default_locale: 'nl',
            locales: ['nl'],
            entitlements: '{}',
          })
          .execute()
      );
      expect(await pendingTenantRemovals(operatorDb)).toContainEqual(
        expect.objectContaining({ tenantId: site.a, exists: true, blocked: false })
      );
      expect(await apply(site.a, slug.a)).toMatchObject({ rows: 1 });
      expect(await getTenant(operatorDb, site.a)).toBeNull();
    });

    it('frees the slug and the id once the removal is revoked', async () => {
      expect(await revokeTenantRemoval(operatorDb, site.a, by)).toMatchObject({
        tenantId: site.a,
        revokedAt: expect.any(Date),
      });
      expect(await revokeTenantRemoval(operatorDb, site.a, by)).toBeNull();
      const back = await createTenant(
        operatorDb,
        { id: site.a, slug: slug.a, name: 'Back', locales: ['nl'] },
        memoryPlatform,
        by
      );
      made.push(back.id);
      expect(await pendingTenantRemovals(operatorDb)).not.toContainEqual(
        expect.objectContaining({ tenantId: site.a })
      );
      expect(await apply(site.a, slug.a)).toBeNull();
      expect(await getTenant(operatorDb, site.a)).toMatchObject({ slug: slug.a });
    });

    it('leaves a registered site alone that was switched on again', async () => {
      const again = await testTenant(operatorDb, `gone-c-${run}`);
      made.push(again.id);
      await setStatus(operatorDb, again.id, 'suspended', by);
      await register(again.id);
      await setStatus(operatorDb, again.id, 'active', by);
      expect(await pendingTenantRemovals(operatorDb)).toContainEqual(
        expect.objectContaining({ tenantId: again.id, exists: true, blocked: true })
      );
      expect(await apply(again.id, again.slug)).toBeNull();
      expect(await getTenant(operatorDb, again.id)).toMatchObject({ status: 'active' });
      await revokeTenantRemoval(operatorDb, again.id, by);
    });

    // The restore runs this file on what a snapshot holds (docker/backup/restore-erasures.sh).
    it('takes the newest state of a site from a snapshot, in whatever order snapshots load', async () => {
      const merge = await readFile(
        new URL('../../../../docker/backup/merge-removals.sql', import.meta.url),
        'utf8'
      );
      const id = uuidv7();
      const T1 = '2026-01-01T00:00:00.000Z';
      const T2 = '2026-02-01T00:00:00.000Z';
      const T3 = '2026-03-01T00:00:00.000Z';
      type State = [requested: string, applied: string | null, revoked: string | null];
      /** The states one registration goes through, oldest first. */
      const states: State[] = [
        [T1, null, null],
        [T1, T2, null],
        [T1, T2, T2],
        [T3, null, null],
        [T3, T3, null],
      ];
      const load = async (trx: Kysely<Database>, [requested, applied, revoked]: State) => {
        await sql`create temp table tenant_removals_incoming
                    (like tenant_removals including defaults)`.execute(trx);
        await sql`insert into pg_temp.tenant_removals_incoming
                    (id, slug, requested_at, requested_by, applied_at, revoked_at)
                  values (${id}, ${`merge-${run}`}, ${requested}, 'cli', ${applied}, ${revoked})`.execute(
          trx
        );
        const { rows } = await sql<{
          registered: number;
          added: number;
          renewed: number;
        }>`${sql.raw(merge)}`.execute(trx);
        await sql`drop table pg_temp.tenant_removals_incoming`.execute(trx);
        return rows[0]!;
      };
      const undo = new Error('rolled back');
      for (const [i, first] of states.entries())
        for (const [j, second] of states.entries()) {
          const pair = `state ${i}, then ${j}`;
          const merging = operatorDb.transaction().execute(async (trx) => {
            expect(await load(trx, first), pair).toEqual({ registered: 1, added: 1, renewed: 0 });
            expect(await load(trx, second), pair).toEqual({
              registered: 1,
              added: 0,
              renewed: j > i ? 1 : 0,
            });
            const row = await trx
              .selectFrom('tenant_removals')
              .select(['requested_at', 'applied_at', 'revoked_at'])
              .where('id', '=', id)
              .executeTakeFirstOrThrow();
            expect(
              [row.requested_at, row.applied_at, row.revoked_at].map(
                (d) => d?.toISOString() ?? null
              ),
              pair
            ).toEqual(states[Math.max(i, j)]);
            throw undo;
          });
          await expect(merging).rejects.toBe(undo);
        }
    });
  });
});
