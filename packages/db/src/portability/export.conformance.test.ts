// Tenant export and import against Postgres (TODO #18d, brief production-and-restore § 12, 13 and
// 15; ADR 002 rule 5, ADR 015 rule 7). Two tenants with content, an image, a supporter, a member, a
// key, a custom hostname and an erasure registration; A is exported (suspended, which must not
// matter) and imported into a second, empty database; the import's own read-back equals the
// manifest, the platform hostname and the verification excepted; B is never in A's export and never
// touched. Import refuses a newer schema, a taken slug or tenant id, and a file that does not match
// its manifest. The table list is held to the live catalog, so a new tenant table fails here until
// it has its place in the export order. The second database needs CREATEDB, which CI has; without
// it the round trip is skipped. Skips without DATABASE_URL and APP_DATABASE_URL (CI: a failure).

import { seedFormActions } from './form-actions.fixture.js';
import { checkLegacyActorImport } from './legacy-actors.fixture.js';
import { checkLegacyPeopleImport, seedGroupedPerson } from './legacy-people.fixture.js';
import { checkOlderSectionsImport } from './fixtures/older-sections.js';
import { seedSectionCover } from './fixtures/section-cover.js';
import { expectFilesCarried } from './fixtures/episode-audio.js';
import { seedCampaign } from './campaigns.fixture.js';
import { expectVideoArchive, seedVideo } from './video.fixture.js';
import { seedPayment } from './payments.fixture.js';
import { seedEdition } from './editions.fixture.js';
import { checkProfilesCarried, seedEvent } from './events.fixture.js';
import { seedNavigation } from './navigation.fixture.js';
import { seedSiteFont } from './fonts.fixture.js';
import { checkAccessCarried, seedAccess } from './access.fixture.js';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql, type Kysely } from 'kysely';
import {
  Invoker,
  buildRegistry,
  hashApiKey,
  MEDIA_TRASH_RETENTION_MS,
  purgeMedia,
  supporterIngestSubscriber,
  systemPrincipal,
  useCases,
} from '@mycel/core';
import {
  FakeDns,
  FakeInputHasher,
  FakeSigner,
  MemoryBlobStore,
  memoryBrandProcessor,
  memoryImageProcessor,
  memoryPlatform,
  conditionalProbeForm,
  probeFormMail,
  probeForm,
  publishProbePage,
  requireInCi,
  runSuffix,
} from '@mycel/core/testing';
import {
  EXPORT_ORDER,
  TABLES,
  createDb,
  createIdentityStore,
  createTenant,
  createUnitOfWork,
  exportTenant,
  importTenant,
  migrate,
  setStatus,
  uuidv7,
  uuidv7Ids,
  type ExportManifest,
} from '../index.js';
import type { Database } from '../infra/schema.js';
import { closeTenantWork, requireDatabase, migrateSchema } from '../testing.js';

const { skip, operator: operatorUrl, app: appUrl } = requireDatabase('app');

const by = { actorId: 'export-test', hasher: new FakeInputHasher() };

/**
 * Drop a scratch database once its pool has really gone. `db.destroy()` resolves when pg-pool has
 * removed its idle clients, not when their backends have exited; a `drop ... with (force)` in that
 * gap terminates a backend mid-shutdown and the 57P01 lands on a client with no error listener:
 * an unhandled error that fails the run with every test green (CI on 1e097cb). Rejected: an error
 * listener on the pool (would also hide a real connection loss elsewhere in the suite).
 */
async function dropDatabase(operatorDb: Kysely<Database>, name: string) {
  for (let i = 0; i < 50; i++) {
    const { rows } = await sql<{ n: number }>`
      select count(*)::int as n from pg_stat_activity where datname = ${name}`.execute(operatorDb);
    if (rows[0]?.n === 0) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  await sql`drop database if exists ${sql.id(name)} with (force)`.execute(operatorDb);
}

describe.skipIf(skip)('tenant export and import', () => {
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
  const tenant = { a: { id: '', slug: `exp-a-${run}` }, b: { id: '', slug: `exp-b-${run}` } };
  const scratch = { dir: '' };
  const target = {
    name: `mycel_export_${run}`,
    url: '',
    db: null as ReturnType<typeof createDb> | null,
  };
  let canCreateDb = false;
  let manifestA: ExportManifest;
  let exportB: ExportManifest;

  async function populate(t: { id: string; slug: string }, n: number) {
    const admin = systemPrincipal(t.id, 'export-test');
    const connection = await invoker.run(useCases.createConnection, admin, {
      provider: 'webhook',
      accountRef: null,
      externalOwner: 'Export fixture',
      maintainer: 'Export maintainer',
      purpose: 'Newsletter',
      direction: 'outbound',
      dataAuthority: 'mycel',
      consentAuthority: 'mycel',
      consentScopes: ['newsletter:main'],
      formIds: [],
      destination: `https://hooks.example.org/${t.slug}`,
      contractVersion: 'v1',
      adapterVersion: 'v1',
    });
    await invoker.run(useCases.replaceConnectionCredential, admin, {
      id: connection.id,
      baseVersion: connection.version,
      secret: `export-secret-${t.slug}`,
    });
    await invoker.run(useCases.updateSiteTheme, admin, {
      baseVersion: 0,
      theme: useCases.updateSiteTheme.examples[0].input.theme,
    });
    await invoker.run(useCases.updateSiteChrome, admin, {
      baseVersion: 0,
      chrome: { footer: { nl: 'Voettekst', en: 'Footer' } },
    });
    await invoker.run(useCases.putBrandAsset, admin, {
      kind: 'logo',
      baseVersion: 0,
      contentType: 'image/png',
      bytes: useCases.uploadMedia.examples[0].input.bytes,
    });
    await invoker.run(useCases.putBrandAsset, admin, {
      kind: 'font',
      baseVersion: 0,
      contentType: 'font/woff2',
      bytes: useCases.uploadMedia.examples[0].input.bytes,
      licence: `Fixture licence ${t.slug}`,
    });
    await uow.run(admin, (ctx) => ctx.siteSettings.updateRetention(0, { submissionMonths: 18 }));
    const formId = uuidv7();
    const definition = conditionalProbeForm(formId);
    definition.name = { nl: 'Contact', en: 'Contact us', de: 'Kontakt' };
    await uow.run(admin, (ctx) => ctx.forms.insert(definition));
    await seedFormActions(invoker, admin, formId, probeFormMail(formId));
    const published = await publishProbePage(invoker, admin, formId);
    const named = await invoker.run(useCases.getItem, admin, { itemId: published.id });
    await invoker.run(useCases.updateItem, admin, {
      itemId: published.id,
      baseRevisionId: named.revision.id,
      document: {
        ...named.revision.document,
        blocks: named.revision.document.blocks.map((b) => ({
          ...b,
          name: { nl: 'INTERNAL-EXPORT-NAME', en: 'Internal export name' },
        })),
      },
    });
    const bulk = await invoker.run(useCases.createBulk, admin, {
      locale: 'nl',
      items: [
        {
          itemId: published.id,
          baseRevisionId: (await invoker.run(useCases.getItem, admin, { itemId: published.id }))
            .revision.id,
          operation: { kind: 'unpublish' },
        },
      ],
    });
    await invoker.run(useCases.resumeBulk, admin, { planId: bulk.id, version: 1 });
    await invoker.run(useCases.withdrawBulk, admin, { planId: bulk.id, version: 1 });
    await seedGroupedPerson(invoker, admin, `Redactie ${n}`);
    await invoker.run(useCases.createPattern, admin, {
      name: { nl: 'Patroon' },
      intendedType: 'page',
      blocks: [],
    });
    await invoker.run(useCases.inviteMember, admin, {
      email: `member-${t.slug}@example.org`,
      capabilities: ['content:write'],
    });
    await invoker.run(useCases.createKey, admin, {
      name: 'export',
      capabilities: ['content:read'],
    });
    await invoker.run(useCases.updateSiteVisibility, admin, { visibility: 'closed' });
    await invoker.run(useCases.addHostname, admin, { hostname: `www.${t.slug}.example` });
    const media = await invoker.run(
      useCases.uploadMedia,
      admin,
      useCases.uploadMedia.examples[0].input
    );
    await seedSectionCover(invoker, admin, media.id);
    await seedVideo(uow, admin, blobs, media.id);
    const email = `supporter-${t.slug}@example.org`;
    const submitted = await invoker.run(useCases.submitForm, admin, {
      formId,
      values: { email, consent: true },
      locale: 'nl',
    });
    if (submitted.status !== 'accepted') throw new Error(`signup ${submitted.status}`);
    await supporterIngestSubscriber(uow).handle({
      id: uuidv7(),
      type: 'newsletter.subscribed',
      tenantId: t.id,
      occurredAt: new Date(),
      actor: { kind: 'system', job: 'export-test' },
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
    // A seat without a signup, and a registration: both tables must travel.
    await uow.run(admin, async (ctx) => {
      await ctx.admissions.lock();
      await ctx.admissions.reserve(`pending-${t.slug}@example.org`);
      await ctx.erasures.register(uuidv7(), `gone-${t.slug}@example.org`);
      await ctx.erasures.admit(`gone-${t.slug}@example.org`, uuidv7(), new Date(Date.now() + 1));
      await ctx.assist.saveSettings({
        enabled: false,
        allowRestricted: false,
        consentedProvider: null,
        consentedBy: null,
        consentedAt: null,
      });
    });
    await seedCampaign(invoker, operatorDb, admin, email);
    await seedPayment(operatorDb, admin, email);
    await seedNavigation(invoker, admin);
    await seedEvent(invoker, admin);
    await seedAccess(invoker, uow, admin, email);
    await seedEdition(invoker, uow, admin);
    await seedSiteFont(operatorDb, t.id);
  }
  const files = async (dir: string) =>
    Object.fromEntries(
      await Promise.all(
        (await readdir(join(dir, 'tables'))).map(
          async (f) => [f, await readFile(join(dir, 'tables', f), 'utf8')] as const
        )
      )
    );

  beforeAll(async () => {
    await migrateSchema(operatorUrl);
    scratch.dir = await mkdtemp(join(tmpdir(), 'mycel-export-test-'));
    for (const [key, n] of [
      ['a', 1],
      ['b', 2],
    ] as const) {
      const t = tenant[key];
      t.id = (
        await createTenant(
          operatorDb,
          { id: uuidv7(), slug: t.slug, name: `Export ${key}`, locales: ['nl', 'en'] },
          memoryPlatform,
          by
        )
      ).id;
      await populate(t, n);
    }
    // The fixture feeds the ingest itself and leaves the signup's outbox event open; a worker of
    // another checkout on this database would ingest it a second time between the two exports
    // of B below (an extra event, a changed supporter), so close it now, not only in afterAll.
    await closeTenantWork(operatorDb, [tenant.a.id, tenant.b.id]);
    // Export works for a suspended tenant (ADR 015 rule 7), and the status travels.
    await setStatus(operatorDb, tenant.a.id, 'suspended', by);
    exportB = await exportTenant({
      operatorDb,
      blobs,
      slug: tenant.b.slug,
      out: join(scratch.dir, 'b-before'),
      mycelVersion: 'test',
    });
    manifestA = await exportTenant({
      operatorDb,
      blobs,
      slug: tenant.a.slug,
      out: join(scratch.dir, 'a'),
      mycelVersion: 'test',
    });

    const { rows } = await sql<{ ok: boolean }>`
      select rolsuper or rolcreatedb as ok from pg_roles where rolname = current_user`.execute(
      operatorDb
    );
    canCreateDb = rows[0]?.ok === true;
    // Import and rollback need a second database; in CI their absence is a failure, not a skip
    // (TODO #29B), as in consent-snapshot-migration.test.ts.
    requireInCi(process.env, canCreateDb, 'the login has neither CREATEDB nor superuser');
    if (canCreateDb) {
      await sql`create database ${sql.id(target.name)}`.execute(operatorDb);
      const url = new URL(operatorUrl);
      url.pathname = `/${target.name}`;
      target.url = url.href;
      await migrateSchema(target.url);
      target.db = createDb(target.url);
    }
  }, 30_000);

  afterAll(async () => {
    await closeTenantWork(operatorDb, [tenant.a.id, tenant.b.id]);
    await target.db?.destroy();
    if (canCreateDb) await dropDatabase(operatorDb, target.name);
    if (scratch.dir) await rm(scratch.dir, { recursive: true, force: true });
    await operatorDb.destroy();
    await appDb.destroy();
  });

  it('migrates a second database beside the primary without racing on the shared roles', async (ctx) => {
    if (!canCreateDb) ctx.skip();
    // Repeated cross-database migration checks: the old password-writing setup failed in 236
    // of 600 calls on a dev server. Both sides now leave cluster roles alone.
    for (let round = 0; round < 10; round++)
      await Promise.all([migrateSchema(target.url), migrateSchema(operatorUrl)]);
  });

  it('places every table of the schema, and the catalog has no tenant table without a place', async () => {
    const exported = Object.entries(TABLES)
      .filter(([, kind]) => kind === 'export')
      .map(([name]) => name);
    expect([...EXPORT_ORDER].sort()).toEqual(exported.sort());
    const { rows } = await sql<{ name: string }>`
      select c.relname as name from pg_class c join pg_attribute a on a.attrelid = c.oid
      where a.attname = 'tenant_id' and not a.attisdropped and c.relkind in ('r', 'p')
        and c.relnamespace = 'public'::regnamespace and not c.relispartition`.execute(operatorDb);
    const placed = Object.entries(TABLES)
      .filter(([, kind]) => kind !== 'platform')
      .map(([name]) => name);
    const unplaced = rows.map((r) => r.name).filter((name) => !placed.includes(name));
    expect(unplaced, 'tenant tables without a place in TABLES and EXPORT_ORDER').toEqual([]);
  });

  // A column named like a secret in an exported table needs a reason here. Grows with the catalog:
  // a migration that adds one to a table in the export fails until someone has read this list.
  it('exports no column that holds a secret', async () => {
    const reviewed = new Map([
      ['audit_log.input_hash', 'a keyed digest of an input, verifiable only with the audit key'],
      ['connections.credential_version', 'a counter; the credential itself is not exported'],
      ['erasures.email_hash', 'the erasure register, which must survive a move (ADR 019)'],
      ['supporter_lifecycles.email_hash', 'readmission evidence must survive a move (ADR 032)'],
      ['form_submissions.ip_hash', 'a keyed digest for spam defence, no credential'],
      ['supporter_admissions.email_hash', 'a keyed digest of an address, no credential'],
      ['tenant_hostnames.verification_token', 'public by design: it is published in DNS'],
    ]);
    const { rows } = await sql<{ name: string; column: string }>`
      select c.relname as name, a.attname as column
      from pg_class c join pg_attribute a on a.attrelid = c.oid
      where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
        and not c.relispartition and a.attnum > 0 and not a.attisdropped
        and a.attname ~ '(hash|secret|token|credential|password)'`.execute(operatorDb);
    const exported = rows
      .filter((r) => (EXPORT_ORDER as readonly string[]).includes(r.name))
      .map((r) => `${r.name}.${r.column}`)
      .sort();
    expect(exported).toEqual([...reviewed.keys()].sort());
    await expect(readFile(join(scratch.dir, 'a', 'manifest.json'), 'utf8')).resolves.not.toContain(
      'api_keys'
    );
  });

  it('exports every table with rows, the suspended status and the files', () => {
    expect(manifestA.tenant).toMatchObject({
      id: tenant.a.id,
      slug: tenant.a.slug,
      status: 'suspended',
      locales: ['nl', 'en'],
    });
    const empty = EXPORT_ORDER.filter((t) => manifestA.tables[t]!.rows === 0);
    expect(empty).toEqual([]);
    expect(manifestA.tables).not.toHaveProperty('connection_credentials');
    expectVideoArchive(manifestA);
    const keys = Object.keys(manifestA.media);
    expect(keys.length).toBeGreaterThan(1);
    expect(keys.every((k) => k.startsWith(`tenants/${tenant.a.id}/`))).toBe(true);
  });

  it('exports connection metadata without an installation credential', async () => {
    const rows = await readFile(join(scratch.dir, 'a', 'tables', 'connections.ndjson'), 'utf8');
    expect(rows).toContain('Export maintainer');
    expect(rows).not.toContain(`export-secret-${tenant.a.slug}`);
    expect(JSON.stringify(manifestA)).not.toContain(`export-secret-${tenant.a.slug}`);
  });

  it('exports only the tenant brand bytes and licence in the settings snapshot', async () => {
    const row = await readFile(join(scratch.dir, 'a', 'tables', 'site_settings.ndjson'), 'utf8');
    expect(row).toContain(`Fixture licence ${tenant.a.slug}`);
    for (const k of ['logo_bytes', 'font_bytes', 'submissionMonths": 18']) expect(row).toContain(k);
    expect(row).not.toContain(`Fixture licence ${tenant.b.slug}`);
  });

  it('holds no row and no file of the other tenant (sentinel)', async () => {
    const text = Object.values(await files(join(scratch.dir, 'a'))).join('\n');
    expect(text).not.toContain(tenant.b.id);
    expect(text).not.toContain(tenant.b.slug);
    expect(JSON.stringify(manifestA.media)).not.toContain(tenant.b.id);
    // A membership travels as its address and its source operator id (format 2, ADR 035 rule 5).
    expect(text).toContain(`member-${tenant.a.slug}@example.org`);
    expect(text).toMatch(/"operator_id"/);
  });

  it('refuses a manifest that does not match its files', async () => {
    const broken = join(scratch.dir, 'broken');
    await cp(join(scratch.dir, 'a'), broken, { recursive: true });
    const file = join(broken, 'tables', 'events.ndjson');
    await writeFile(file, (await readFile(file, 'utf8')).replace('newsletter', 'newsletteR'));
    await expect(
      importTenant({ operatorDb, blobs, path: broken, platform: memoryPlatform, by })
    ).rejects.toThrow(/events.ndjson does not match the manifest/);
  });

  it('refuses a manifest that names a file outside the format', async () => {
    const crafted = join(scratch.dir, 'crafted');
    await cp(join(scratch.dir, 'a'), crafted, { recursive: true });
    const [key, media] = Object.entries(manifestA.media)[0]!;
    await writeFile(
      join(crafted, 'manifest.json'),
      JSON.stringify({
        ...manifestA,
        media: { [key]: { ...media, file: '../../package.json' } },
      })
    );
    await expect(
      importTenant({ operatorDb, blobs, path: crafted, platform: memoryPlatform, by })
    ).rejects.toThrow(/names a file outside the format/);
    await writeFile(
      join(crafted, 'manifest.json'),
      JSON.stringify({
        ...manifestA,
        tables: { ...manifestA.tables, forms: { ...manifestA.tables['forms'], file: '../x' } },
      })
    );
    await expect(
      importTenant({ operatorDb, blobs, path: crafted, platform: memoryPlatform, by })
    ).rejects.toThrow(/names a file outside the format/);
  });

  it('refuses a newer schema and a tenant that exists', async () => {
    const newer = join(scratch.dir, 'newer');
    await cp(join(scratch.dir, 'a'), newer, { recursive: true });
    await writeFile(
      join(newer, 'manifest.json'),
      JSON.stringify({ ...manifestA, schemaVersion: '9999_future' })
    );
    await expect(
      importTenant({ operatorDb, blobs, path: newer, platform: memoryPlatform, by })
    ).rejects.toThrow(/newer than this database/);
    await expect(
      importTenant({
        operatorDb,
        blobs,
        path: join(scratch.dir, 'a'),
        slug: `exp-new-${run}`,
        platform: memoryPlatform,
        by,
      })
    ).rejects.toThrow(/exists in this database/);
  });

  describe('an archive entry that is not a regular file', () => {
    // A link to a file with the bytes the manifest names passes every digest, so only the entry's
    // own type can refuse it; `readFile` would otherwise read any path on this box as media.
    const linked = async (name: string) => {
      const dir = join(scratch.dir, name);
      await cp(join(scratch.dir, 'a'), dir, { recursive: true });
      const [, media] = Object.entries(manifestA.media)[0]!;
      const file = join(dir, media.file);
      const outside = join(scratch.dir, `${name}-outside`);
      await cp(file, outside);
      await rm(file);
      await mkdir(dirname(file), { recursive: true });
      await symlink(outside, file);
      return dir;
    };

    it('is refused in an export directory', async () => {
      await expect(
        importTenant({
          operatorDb,
          blobs,
          path: await linked('symlink-dir'),
          platform: memoryPlatform,
          by,
        })
      ).rejects.toThrow(/is not a regular file/);
    });

    it('is refused in a tar', async () => {
      const dir = await linked('symlink-tar');
      const tar = join(scratch.dir, 'symlink.tar');
      await promisify(execFile)('tar', ['-cf', tar, '-C', dir, '.']);
      await expect(
        importTenant({ operatorDb, blobs, path: tar, platform: memoryPlatform, by })
      ).rejects.toThrow(/is not a regular file/);
    });
  });

  describe('round trip into an empty database', () => {
    const otherPlatform = { ...memoryPlatform, domain: 'other.example' };
    const targetBlobs = new MemoryBlobStore();
    const legacy = () => ({
      ...{ operatorDb, targetDb: target.db!, invoker, blobs, targetBlobs, root: scratch.dir },
      ...{ run, by, uow, platform: otherPlatform },
    });
    it.for([
      ['with an authors table, ids and internal addresses intact', checkLegacyPeopleImport],
      ['from before 0053, without the addresses in its actors', checkLegacyActorImport],
      ['from before 0132, its search index built again', checkOlderSectionsImport],
    ] as const)('imports an older archive %s', async ([, check], ctx) => {
      if (!canCreateDb) ctx.skip();
      await check(legacy());
    });

    it.skipIf(!operatorUrl)('refuses a slug that is taken there', async (ctx) => {
      if (!canCreateDb) ctx.skip();
      await createTenant(
        target.db!,
        { id: uuidv7(), slug: `taken-${run}`, name: 'Taken', locales: ['nl'] },
        otherPlatform,
        by
      );
      await expect(
        importTenant({
          operatorDb: target.db!,
          blobs: targetBlobs,
          path: join(scratch.dir, 'a'),
          slug: `taken-${run}`,
          platform: otherPlatform,
          by,
        })
      ).rejects.toThrow(/slug "taken-/);
      // The refusal wrote nothing: no tenant, no file.
      expect(await targetBlobs.get(Object.keys(manifestA.media)[0]!)).toBeNull();
    });

    it.skipIf(!operatorUrl)(
      'leaves no tenant and no file when a row fails halfway, such as one of another tenant',
      async (ctx) => {
        if (!canCreateDb) ctx.skip();
        const forged = join(scratch.dir, 'forged');
        await cp(join(scratch.dir, 'a'), forged, { recursive: true });
        // A row of B smuggled into A's forms, with a manifest that matches: RLS refuses it.
        const file = join(forged, 'tables', 'forms.ndjson');
        const text = (await readFile(file, 'utf8')).replace(tenant.a.id, tenant.b.id);
        await writeFile(file, text);
        const manifest = JSON.parse(await readFile(join(forged, 'manifest.json'), 'utf8'));
        manifest.tables.forms.sha256 = createHash('sha256').update(text).digest('hex');
        await writeFile(join(forged, 'manifest.json'), JSON.stringify(manifest));
        await expect(
          importTenant({
            operatorDb: target.db!,
            blobs: targetBlobs,
            path: forged,
            platform: otherPlatform,
            by,
          })
        ).rejects.toThrow(/row-level security/);
        const { rows } = await sql<{ n: number }>`
          select count(*)::int as n from tenants where id = ${tenant.a.id}`.execute(target.db!);
        expect(rows[0]?.n).toBe(0);
        for (const key of Object.keys(manifestA.media))
          expect(await targetBlobs.get(key)).toBeNull();
      }
    );

    it.skipIf(!operatorUrl)('removes the files it wrote when a later file fails', async (ctx) => {
      if (!canCreateDb) ctx.skip();
      let puts = 0;
      const failing = Object.assign(Object.create(targetBlobs) as MemoryBlobStore, {
        put: async (...args: Parameters<MemoryBlobStore['put']>) => {
          if (++puts === 2) throw new Error('bucket unavailable');
          return targetBlobs.put(...args);
        },
      });
      await expect(
        importTenant({
          operatorDb: target.db!,
          blobs: failing,
          path: join(scratch.dir, 'a'),
          platform: otherPlatform,
          by,
        })
      ).rejects.toThrow(/bucket unavailable/);
      expect(puts).toBe(2);
      for (const key of Object.keys(manifestA.media)) expect(await targetBlobs.get(key)).toBeNull();
      const { rows } = await sql<{ n: number }>`
        select count(*)::int as n from tenants where id = ${tenant.a.id}`.execute(target.db!);
      expect(rows[0]?.n).toBe(0);
    });

    // An archive from before keys stopped travelling, or a crafted one: its digests match, so only
    // the import's own rule keeps the key out. `tenant:admin` is what the schema refuses anyway;
    // the ordinary capability is the case that rule alone decides.
    it.skipIf(!operatorUrl).each([
      ['an ordinary key', ['content:read']],
      ['an admin key', ['tenant:admin']],
    ])('gives no working access through %s in the archive', async (label, capabilities) => {
      if (!canCreateDb) return;
      const slug = `keys-${label.includes('admin') ? 'admin' : 'plain'}-${run}`;
      const source = await createTenant(
        operatorDb,
        { id: uuidv7(), slug, name: 'Keys', locales: ['nl'] },
        memoryPlatform,
        by
      );
      const dir = join(scratch.dir, slug);
      const manifest = await exportTenant({
        operatorDb,
        blobs,
        slug,
        out: dir,
        mycelVersion: 'test',
      });
      const token = `mk_planted_${slug}`;
      const hash = await hashApiKey(token);
      const row = {
        id: uuidv7(),
        tenant_id: source.id,
        name: 'Planted',
        prefix: token.slice(0, 12),
        key_hash: hash,
        capabilities,
        created_by: { kind: 'system', id: 'crafted' },
        created_at: '2026-11-04T00:00:00+00:00',
        last_used_at: null,
        revoked_at: null,
      };
      const text = `${JSON.stringify(row)}\n`;
      await writeFile(join(dir, 'tables', 'api_keys.ndjson'), text);
      await writeFile(
        join(dir, 'manifest.json'),
        JSON.stringify({
          ...manifest,
          tables: {
            ...manifest.tables,
            api_keys: {
              file: 'tables/api_keys.ndjson',
              rows: 1,
              sha256: createHash('sha256').update(text).digest('hex'),
              columns: Object.keys(row),
            },
          },
        })
      );
      const report = await importTenant({
        operatorDb: target.db!,
        blobs: targetBlobs,
        path: dir,
        platform: otherPlatform,
        by,
      });
      expect(await createIdentityStore(target.db!).apiKeyByHash(hash)).toBeNull();
      expect(report.lines).toContainEqual(expect.stringMatching(/^api_keys: 1 not imported/));
    });

    it.skipIf(!operatorUrl)(
      "imports A equal to its manifest, on this installation's hostname",
      async (ctx) => {
        if (!canCreateDb) ctx.skip();
        const report = await importTenant({
          operatorDb: target.db!,
          blobs: targetBlobs,
          path: join(scratch.dir, 'a'),
          platform: otherPlatform,
          by,
        });
        expect(report.differences).toEqual([]);
        expect(report.lines).toEqual(
          expect.arrayContaining([
            expect.stringMatching(/^tenant_hostnames: 1 imported, 1 skipped$/),
            expect.stringMatching(/^tenant_memberships: 1 imported$/),
            expect.stringMatching(/^fingerprint: equal/),
          ])
        );
        await expectFilesCarried(manifestA, targetBlobs);

        // Read back as an export from the target: equal files, the hostnames and the import's
        // own audit row excepted.
        const again = await exportTenant({
          operatorDb: target.db!,
          blobs: targetBlobs,
          slug: tenant.a.slug,
          out: join(scratch.dir, 'a-again'),
          mycelVersion: 'test',
        });
        expect(again.tenant).toEqual(manifestA.tenant);
        const revisions = await readFile(
          join(scratch.dir, 'a-again', 'tables', 'content_revisions.ndjson'),
          'utf8'
        );
        expect(revisions).toContain('INTERNAL-EXPORT-NAME');
        expect(revisions).toContain('Internal export name');
        await checkProfilesCarried(join(scratch.dir, 'a-again', 'tables'));
        await checkAccessCarried(join(scratch.dir, 'a-again', 'tables'));
        // Memberships name the new pending operator here (operators/erasure.conformance.test.ts).
        for (const table of EXPORT_ORDER)
          if (!['tenant_hostnames', 'audit_log', 'tenant_memberships'].includes(table))
            expect(again.tables[table]!.sha256, table).toBe(manifestA.tables[table]!.sha256);
        expect(again.tables['audit_log']!.rows).toBe(manifestA.tables['audit_log']!.rows + 1);
        expect(again.media).toEqual(manifestA.media);

        const hostnames = (
          await readFile(join(scratch.dir, 'a-again', 'tables', 'tenant_hostnames.ndjson'), 'utf8')
        )
          .trim()
          .split('\n')
          .map(
            (l) =>
              JSON.parse(l) as {
                hostname: string;
                kind: string;
                verified_at: string | null;
                is_primary: boolean;
              }
          );
        expect(hostnames).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              hostname: `${tenant.a.slug}.other.example`,
              kind: 'platform',
              is_primary: true,
            }),
            expect.objectContaining({
              hostname: `www.${tenant.a.slug}.example`,
              kind: 'custom',
              verified_at: null,
            }),
          ])
        );
        // The member is a pending operator here: no login subject until they sign in again.
        const { rows } = await sql<{ subject: string | null }>`
        select subject from operators where email = ${`member-${tenant.a.slug}@example.org`}`.execute(
          target.db!
        );
        expect(rows).toEqual([{ subject: null }]);
      }
    );

    it.skipIf(!operatorUrl)('imports B from a tar, and the source B is untouched', async (ctx) => {
      if (!canCreateDb) ctx.skip();
      const tar = join(scratch.dir, 'b.tar');
      await exportTenant({
        operatorDb,
        blobs,
        slug: tenant.b.slug,
        out: tar,
        mycelVersion: 'test',
      });
      const report = await importTenant({
        operatorDb: target.db!,
        blobs: targetBlobs,
        path: tar,
        platform: otherPlatform,
        by,
      });
      expect(report.differences).toEqual([]);
      const after = await exportTenant({
        operatorDb,
        blobs,
        slug: tenant.b.slug,
        out: join(scratch.dir, 'b-after'),
        mycelVersion: 'test',
      });
      expect(after.tables).toEqual(exportB.tables);
      expect(after.media).toEqual(exportB.media);
    });

    it.skipIf(!operatorUrl)(
      'imports an export from before the consent snapshot (0019), deriving it from the form',
      async (ctx) => {
        if (!canCreateDb) ctx.skip();
        // B as an 0019 installation exported it: form_submissions without the two columns.
        const older = join(scratch.dir, 'b-0019');
        await cp(join(scratch.dir, 'b-before'), older, { recursive: true });
        const file = join(older, 'tables', 'form_submissions.ndjson');
        const text = (await readFile(file, 'utf8'))
          .trim()
          .split('\n')
          .map((line) => {
            const { list: _list, consent_text_version: _version, ...row } = JSON.parse(line);
            return JSON.stringify(row);
          })
          .join('\n')
          .concat('\n');
        await writeFile(file, text);
        const manifest = JSON.parse(await readFile(join(older, 'manifest.json'), 'utf8'));
        manifest.schemaVersion = '0019_erasures';
        const entry = manifest.tables.form_submissions;
        entry.sha256 = createHash('sha256').update(text).digest('hex');
        entry.columns = entry.columns.filter(
          (c: string) => c !== 'list' && c !== 'consent_text_version'
        );
        await writeFile(join(older, 'manifest.json'), JSON.stringify(manifest));

        // A database of its own: B also travels into the shared target below.
        const name = `${target.name}_0019`;
        await sql`create database ${sql.id(name)}`.execute(operatorDb);
        const url = new URL(operatorUrl);
        url.pathname = `/${name}`;
        const db = createDb(url.href);
        try {
          await migrateSchema(url.href);
          const report = await importTenant({
            operatorDb: db,
            blobs: new MemoryBlobStore(),
            path: older,
            platform: otherPlatform,
            by,
          });
          // The fingerprint differs exactly where the newer schema has more than the export.
          expect(report.differences).toEqual([expect.stringMatching(/^form_submissions/)]);
          const { rows } = await sql<{ list: string; consent_text_version: string }>`
            select list, consent_text_version from form_submissions
             where tenant_id = ${tenant.b.id}`.execute(db);
          expect(rows).toEqual([
            { list: 'newsletter', consent_text_version: probeForm(uuidv7()).consentTextVersion },
          ]);
        } finally {
          await db.destroy();
          await dropDatabase(operatorDb, name);
        }
      },
      30_000 // a database of its own (testing.md rule 12).
    );
  });

  // TODO #29A, ADR 019 rule 8: media that changes between the table snapshot and the file copy.
  // An asset deleted during the run keeps its files (the trash holds them for 30 days); one
  // purged anyway fails the export by id and nothing is left; an upload during the run travels
  // as files without a row, which media.orphans removes after import.
  describe('media that changes while the export runs', () => {
    const c = { id: '', slug: `exp-c-${run}` };
    const admin = () => systemPrincipal(c.id, 'export-test');
    const PDF = Buffer.from('%PDF-1.4\n%drill\n').toString('base64');
    const upload = (input: Parameters<typeof useCases.uploadMedia.handler>[1]) =>
      invoker.run(useCases.uploadMedia, admin(), input);
    const png = () => upload(useCases.uploadMedia.examples[0].input);
    const keysOf = async (mediaId: string) => {
      const keys: string[] = [];
      for await (const { key } of blobs.list(`tenants/${c.id}/media/${mediaId}/`)) keys.push(key);
      return keys;
    };
    const mediaRows = async (dir: string) =>
      (await readFile(join(dir, 'tables', 'media.ndjson'), 'utf8'))
        .split('\n')
        .filter(Boolean)
        .map((l) => JSON.parse(l) as { id: string; checksum: string; deleted_at: string | null });

    beforeAll(async () => {
      c.id = (
        await createTenant(
          operatorDb,
          { id: uuidv7(), slug: c.slug, name: 'Export c', locales: ['nl'] },
          memoryPlatform,
          by
        )
      ).id;
      // A raster image (original plus variants) and a file delivered as stored (`file.pdf`).
      await png();
      await upload({ filename: 'flyer.pdf', contentType: 'application/pdf', bytes: PDF });
    });

    it('refuses a directory that is not empty and leaves it as it was', async () => {
      const dir = join(scratch.dir, 'c-occupied');
      await mkdir(dir);
      await writeFile(join(dir, 'keep.txt'), 'mine');
      await expect(
        exportTenant({ operatorDb, blobs, slug: c.slug, out: dir, mycelVersion: 'test' })
      ).rejects.toThrow(/not empty/);
      expect(await readdir(dir)).toEqual(['keep.txt']);
    });

    /** The purge forced past the trash window, as a worker with a wrong clock would. */
    const forcePurge = async (mediaId: string, keys: string[]) => {
      const expired = new Date(Date.now() - MEDIA_TRASH_RETENTION_MS);
      await sql`update media set deleted_at = ${expired} where id = ${mediaId}`.execute(operatorDb);
      await uow.run(admin(), (ctx) => purgeMedia(ctx, { mediaId, keys }));
    };

    it('fails naming an asset purged after the snapshot, and leaves no directory or tar', async () => {
      const doomed = await png();
      const purgeDuring = async () => {
        const keys = await keysOf(doomed.id);
        expect(keys.length).toBeGreaterThan(1);
        await invoker.run(useCases.deleteMedia, admin(), { id: doomed.id });
        await forcePurge(doomed.id, keys);
      };
      const dir = join(scratch.dir, 'c-purged');
      await expect(
        exportTenant({
          operatorDb,
          blobs,
          slug: c.slug,
          out: dir,
          mycelVersion: 'test',
          afterSnapshot: purgeDuring,
        })
      ).rejects.toThrow(doomed.id);
      await expect(readdir(dir)).rejects.toMatchObject({ code: 'ENOENT' });

      // The same as a tar, with an asset that has no row by the time the tables are read again.
      const again = await png();
      const tar = join(scratch.dir, 'c-purged.tar');
      await expect(
        exportTenant({
          operatorDb,
          blobs,
          slug: c.slug,
          out: tar,
          mycelVersion: 'test',
          afterSnapshot: async () => {
            const keys = await keysOf(again.id);
            await invoker.run(useCases.deleteMedia, admin(), { id: again.id });
            await forcePurge(again.id, keys);
          },
        })
      ).rejects.toThrow(again.id);
      expect((await readdir(scratch.dir)).filter((f) => f.startsWith('c-purged'))).toEqual([]);
    });

    it('keeps an asset deleted during the run and leaves out the row of an upload during it', async (ctx) => {
      const deleted = await png();
      let uploaded = '';
      const dir = join(scratch.dir, 'c-concurrent');
      const manifest = await exportTenant({
        operatorDb,
        blobs,
        slug: c.slug,
        out: dir,
        mycelVersion: 'test',
        afterSnapshot: async () => {
          await invoker.run(useCases.deleteMedia, admin(), { id: deleted.id });
          uploaded = (
            await upload({ filename: 'late.pdf', contentType: 'application/pdf', bytes: PDF })
          ).id;
        },
      });
      const rows = await mediaRows(dir);
      expect(rows.find((r) => r.id === deleted.id)).toMatchObject({ deleted_at: null });
      expect(rows.map((r) => r.id)).not.toContain(uploaded);
      for (const key of await keysOf(deleted.id)) expect(manifest.media[key]).toBeDefined();
      // The upload's file travels without its row: the orphan sweep's to remove after import.
      expect(Object.keys(manifest.media).some((k) => k.includes(uploaded))).toBe(true);

      if (!canCreateDb) ctx.skip();
      const report = await importTenant({
        operatorDb: target.db!,
        blobs: new MemoryBlobStore(),
        path: dir,
        platform: { ...memoryPlatform, domain: 'other.example' },
        by,
      });
      expect(report.differences).toEqual([]);
      const { rows: imported } = await sql<{ id: string; checksum: string }>`
        select id, checksum from media where tenant_id = ${c.id} and deleted_at is null
        order by id`.execute(target.db!);
      expect(imported).toEqual(
        rows
          .filter((r) => r.deleted_at === null)
          .map(({ id, checksum }) => ({ id, checksum }))
          .sort((x, y) => x.id.localeCompare(y.id))
      );
      expect(imported.map((r) => r.id)).toContain(deleted.id);
    });
  });
});
