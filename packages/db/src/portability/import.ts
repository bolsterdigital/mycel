// Tenant import: an export directory or `.tar` back into this installation (ADR 017; the format,
// the catalog and what travels are described in export.ts). Writing runs in one transaction on
// the operator connection: the event partitions as the owner, the tenant as mycel_platform
// (`createTenantIn`), the rows as mycel_app. The media files go last; a failure removes what was
// written, so a failed import leaves neither a half tenant nor its files. Afterwards the tenant is
// read back as an export and held to the manifest.
// Split from export.ts at `importTenant`, because the two directions share only the catalog and
// the snapshot read. Rejected: keeping one file for both (733 lines, where the import's rules sat
// far from the code that applies them) and a third catalog file (the catalog is the export's
// order; the import only follows it).

import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { sql, type Kysely, type RawBuilder } from 'kysely';
import {
  IMPORTED_HOSTNAME,
  canonicalJson,
  checkImportSchema,
  checkImportTarget,
  hostnameTravels,
  importedActorJson,
  planMembershipImport,
  storedActorJson,
  type ExportedMembership,
  verifyExportManifest,
  type BlobStore,
  type ExportManifest,
  type PlatformConfig,
} from '@mycel/core';
import { rebuildSearchIndex } from '../content/search.js';
import { uuidv7 } from '../infra/ids.js';
import { erasedOperatorIds } from '../operators/erasure.js';
import { createTenantIn, getTenant, getTenantBySlug, type PlatformActor } from '../platform.js';
import type { Database } from '../infra/schema.js';
import { enterTenant, setRole } from '../infra/roles.js';
import {
  EXPORT_ORDER,
  columnsOf,
  isTar,
  readTenant,
  run,
  schemaVersion,
  sha256,
  type ExportTable,
} from './export.js';

type Trx = Kysely<Database>;

/**
 * Tables an older archive still holds and this version never reads back. Its digests are still
 * checked, so the rest of that archive stays verifiable; no row reaches the database.
 */
const RETIRED_TABLES: readonly string[] = ['api_keys'];

/**
 * How each table comes back in. A table added to `EXPORT_ORDER` does not compile until it says, so
 * "copy the rows as they are" is a decision. Rejected: a default, which is how a credential
 * travelled unnoticed.
 */
const IMPORT_RULE = {
  site_settings: 'as-exported',
  site_fonts: 'as-exported',
  site_font_faces: 'as-exported',
  connections: 'as-exported',
  tenant_hostnames: 'custom-only',
  form_feed_settings: 'as-exported',
  form_mail_settings: 'as-exported',
  forms: 'as-exported',
  form_submissions: 'as-exported',
  supporters: 'as-exported',
  supporter_lifecycles: 'as-exported',
  supporter_admissions: 'as-exported',
  events: 'as-exported',
  people: 'as-exported',
  campaigns: 'as-exported',
  campaign_participations: 'as-exported',
  mandates: 'as-exported',
  subscriptions: 'as-exported',
  charge_attempts: 'as-exported',
  payments: 'as-exported',
  refund_attempts: 'as-exported',
  ledger_entries: 'as-exported',
  mail_archives: 'as-exported',
  mail_editions: 'as-exported',
  mail_images: 'as-exported',
  mail_automations: 'as-exported',
  mail_automation_steps: 'as-exported',
  mail_follows: 'as-exported',
  mail_follow_announcements: 'as-exported',
  mail_podcast_follows: 'as-exported',
  mail_podcast_follow_announcements: 'as-exported',
  launch_steps: 'as-exported',
  result_mails: 'as-exported',
  person_groups: 'as-exported',
  person_group_members: 'as-exported',
  sections: 'as-exported',
  podcasts: 'as-exported',
  episode_audio: 'as-exported',
  access_tiers: 'as-exported',
  patterns: 'as-exported',
  media: 'as-exported',
  media_usages: 'as-exported',
  managed_videos: 'as-exported',
  content_items: 'as-exported',
  content_revisions: 'as-exported',
  content_bulk_plans: 'as-exported',
  content_bulk_plan_items: 'as-exported',
  content_bulk_runs: 'as-exported',
  content_bulk_effects: 'as-exported',
  assist_settings: 'as-exported',
  content_item_locales: 'as-exported',
  content_redirects: 'as-exported',
  content_block_refs: 'as-exported',
  content_search: 'as-exported',
  site_navigation_revisions: 'as-exported',
  site_navigation: 'as-exported',
  site_navigation_locales: 'as-exported',
  site_navigation_refs: 'as-exported',
  site_announcements: 'as-exported',
  site_visibility: 'as-exported',
  site_starter: 'as-exported',
  tenant_memberships: 'as-invitation',
  audit_log: 'as-exported',
  erasures: 'as-exported',
  person_erasures: 'as-exported',
} as const satisfies Record<ExportTable, 'as-exported' | 'as-invitation' | 'custom-only'>;

/** Lines of an export file, streamed. */
async function* linesOf(path: string): AsyncGenerator<string> {
  const reader = createInterface({ input: createReadStream(path), crlfDelay: Infinity });
  for await (const line of reader) if (line) yield line;
}

async function fileSha256(path: string): Promise<{ sha256: string; lines: number }> {
  const hash = createHash('sha256');
  let lines = 0;
  for await (const line of linesOf(path)) {
    hash.update(line + '\n');
    lines++;
  }
  return { sha256: hash.digest('hex'), lines };
}

/** The manifest of an unpacked export, held to core's rules against the files in `dir`. */
const verifiedManifest = (dir: string): Promise<ExportManifest> =>
  verifyExportManifest(
    {
      entries: async () =>
        (await readdir(dir, { recursive: true, withFileTypes: true })).map((entry) => ({
          path: relative(dir, join(entry.parentPath, entry.name)),
          regular: entry.isFile() || entry.isDirectory(),
        })),
      manifest: () => readFile(join(dir, 'manifest.json'), 'utf8'),
      table: (file) => fileSha256(join(dir, file)),
      media: async (file) => sha256(await readFile(join(dir, file))),
    },
    [...EXPORT_ORDER, 'authors', ...RETIRED_TABLES]
  );

/**
 * Whether the archive's search index has this version's shape. 0055 made the table and 0132 gave
 * its rows the sections; an index without them is rebuilt from the imported publication rows.
 * Rejected: copying its `section_id` into the list (`DERIVED`), a second path to keep for rows that
 * are derived data anyway.
 */
const searchIndexTravels = (manifest: ExportManifest): boolean =>
  manifest.tables['content_search']?.columns.includes('section_ids') ?? false;

/** The `occurred_at` range of the exported events, for their partitions. */
async function eventRange(dir: string, manifest: ExportManifest) {
  const entry = manifest.tables['events'];
  if (!entry?.rows) return null;
  let from = '';
  let to = '';
  for await (const line of linesOf(join(dir, entry.file))) {
    const at = new Date((JSON.parse(line) as { occurred_at: string }).occurred_at)
      .toISOString()
      .slice(0, 10);
    if (!from || at < from) from = at;
    if (!to || at > to) to = at;
  }
  return { from, to };
}

export interface ImportOptions {
  operatorDb: Kysely<Database>;
  blobs: BlobStore;
  /** An export directory or `.tar`. */
  path: string;
  /** Import under another slug; the tenant id stays the exported one. */
  slug?: string | undefined;
  platform: Pick<PlatformConfig, 'domain' | 'devHosts' | 'platformOrigin'>;
  by: PlatformActor;
}

export interface ImportReport {
  tenantId: string;
  slug: string;
  lines: string[];
  /** Tables whose content differs from the manifest after import, other than by design. */
  differences: string[];
}

const BATCH = 500;

/**
 * Where a table keeps a stored actor, as a path into its export line (ADR 035 rule 4). Import
 * writes each one as `storedActorJson`, whatever the archive holds (rule 5): an archive made
 * before migration 0053, which a tenant may already have downloaded, would otherwise put operator
 * addresses back at rest. storage.conformance.test.ts holds this list to the catalog: every
 * JSON column of an exported table that is an operator copy is here, or reviewed there.
 * Rejected: normalising in SQL in the insert (a second spelling of the same rule) and refusing an
 * archive with an address (the tenant's own older archive must still import).
 */
export const ACTOR_FIELDS: Partial<Record<ExportTable, readonly (readonly string[])[]>> = {
  content_revisions: [['actor']],
  content_bulk_plans: [['actor']],
  content_bulk_effects: [['result', 'actor']],
  form_feed_settings: [['actor']],
  media: [['created_by']],
  erasures: [['actor']],
  ledger_entries: [['actor']],
  refund_attempts: [['actor']],
  person_erasures: [['actor']],
};

/** Source operator id to this installation's, from the archive's membership lines. */
type OperatorIds = ReadonlyMap<string, string>;

/**
 * Normalise and map the actors of one export line in place (ADR 035 rule 5); true when one of
 * them carried more than kind and id (an address).
 */
function normaliseActors(
  table: ExportTable,
  row: Record<string, unknown>,
  ids: OperatorIds
): boolean {
  let changed = false;
  for (const path of ACTOR_FIELDS[table] ?? []) {
    let holder: Record<string, unknown> | undefined = row;
    for (const key of path.slice(0, -1)) {
      const next: unknown = holder?.[key];
      holder =
        typeof next === 'object' && next !== null ? (next as Record<string, unknown>) : undefined;
    }
    const key = path[path.length - 1]!;
    if (!holder || !(key in holder)) continue;
    const before = holder[key];
    if (canonicalJson(storedActorJson(before)) !== canonicalJson(before)) changed = true;
    holder[key] = importedActorJson(before, ids);
  }
  // An audit row names its operator by id in `actor_id`, the same mapping (ADR 035 rule 5).
  if (table === 'audit_log' && row['actor_kind'] === 'operator') {
    const id = row['actor_id'];
    if (typeof id === 'string' && ids.has(id)) row['actor_id'] = ids.get(id);
  }
  return changed;
}

/**
 * A line of an older schema in today's shape, in place: until 0133 an edition named the one list
 * it left out as text. Rejected: an expression in `DERIVED`, which sees the row after Postgres read
 * it, and there a bare name is no array.
 */
function upgradeLine(table: ExportTable, row: Record<string, unknown>): void {
  if (table === 'mail_editions' && typeof row['except_list'] === 'string')
    row['except_list'] = [row['except_list']];
}

/** Tables whose lines the import changes on the way in, so the comparison does the same. */
const rewritten = (table: ExportTable): boolean =>
  ACTOR_FIELDS[table] !== undefined ||
  table === 'audit_log' ||
  table === 'mail_editions' ||
  table === 'tenant_memberships';

/** What the import did with the membership lines, for the line rewrites and the comparison. */
interface Memberships {
  ids: OperatorIds;
  /** Source ids whose line was skipped (erased here, or invalid); absent after the import. */
  skipped: ReadonlySet<string>;
}

/** A rewritten line to compare by: its digest, since an edition's line holds a whole mail. */
const comparable = (row: unknown): string => sha256(canonicalJson(row));

/** A line of a rewritten table as the import writes it, with its keys in one order. */
const expectedLine = (table: ExportTable, line: string, m: Memberships): string | null => {
  const row = JSON.parse(line) as Record<string, unknown>;
  if (table === 'tenant_memberships') {
    const source = String(row['operator_id']);
    if (m.skipped.has(source) || !m.ids.has(source)) return null;
    row['operator_id'] = m.ids.get(source);
    return comparable(row);
  }
  upgradeLine(table, row);
  normaliseActors(table, row, m.ids);
  return comparable(row);
};

/** `mycel import <path> [--slug <slug>]`. */
export async function importTenant(options: ImportOptions): Promise<ImportReport> {
  const source = resolve(options.path);
  const dir = isTar(source) ? await mkdtemp(join(tmpdir(), 'mycel-import-')) : source;
  try {
    // A path that is neither a directory nor a .tar has no readable manifest.json, which the
    // verification refuses with the path in its message.
    if (isTar(source)) await run('tar', ['-xf', source, '-C', dir]);
    return await importDirectory(dir, options);
  } finally {
    if (isTar(source)) await rm(dir, { recursive: true, force: true });
  }
}

async function importDirectory(dir: string, options: ImportOptions): Promise<ImportReport> {
  const { operatorDb } = options;
  const manifest = await verifiedManifest(dir);
  checkImportSchema(manifest.schemaVersion, await schemaVersion(operatorDb));
  const slug = options.slug ?? manifest.tenant.slug;
  checkImportTarget(
    {
      id: (await getTenant(operatorDb, manifest.tenant.id)) !== null,
      slug: (await getTenantBySlug(operatorDb, slug)) !== null,
    },
    manifest.tenant.id,
    slug
  );
  const range = await eventRange(dir, manifest);
  const tenantId = manifest.tenant.id;
  const lines: string[] = [];
  const started = new Date();
  const written: string[] = [];
  let memberships: Memberships & { line: string } = {
    ids: new Map(),
    skipped: new Set(),
    line: '',
  };

  try {
    await operatorDb.transaction().execute(async (trx) => {
      // Partitions are DDL and the owner's: before the role switch, inside the same transaction.
      if (range)
        await sql`select ensure_event_partitions(${range.from}::date, ${range.to}::date)`.execute(
          trx
        );
      await setRole(trx, 'mycel_platform');
      const tenant = await createTenantIn(
        trx,
        {
          id: tenantId,
          slug,
          name: manifest.tenant.name,
          locales: manifest.tenant.locales,
          defaultLocale: manifest.tenant.defaultLocale,
          entitlements: manifest.tenant.entitlements,
          status: manifest.tenant.status,
        },
        options.platform,
        options.by,
        'tenant.import'
      );
      lines.push(`tenant ${tenant.slug} (${tenant.id}) on ${tenant.primaryHostname ?? '-'}`);
      // Read as mycel_platform, before the tenant context: an id this installation erased stays
      // erased (ADR 035 rule 5).
      const erased = await erasedOperatorIds(trx);
      await enterTenant(trx, tenantId);
      // Memberships first: every later table's operator ids are rewritten to the ids they get.
      const entry = manifest.tables['tenant_memberships'];
      memberships = entry
        ? await importMemberships(trx, join(dir, entry.file), erased)
        : { ids: new Map(), skipped: new Set(), line: 'tenant_memberships: 0 imported' };

      for (const table of EXPORT_ORDER) {
        const entry =
          manifest.tables[table] ?? (table === 'people' ? manifest.tables['authors'] : undefined);
        if (table === 'content_search' && !searchIndexTravels(manifest)) continue; // rebuilt below
        if (!entry) {
          lines.push(`${table}: not in the export (older schema), 0 rows`);
          continue;
        }
        if (IMPORT_RULE[table] === 'as-invitation') {
          lines.push(memberships.line);
          continue;
        }
        const { imported, skipped, normalised } = await importTable(
          trx,
          table,
          join(dir, entry.file),
          entry.columns,
          memberships.ids
        );
        lines.push(
          `${table}: ${imported} imported${skipped ? `, ${skipped} skipped` : ''}` +
            (normalised
              ? `, ${normalised} with an operator address in an actor, stored without`
              : '')
        );
      }
      // An archive from before 0055 has no search index, one from before 0132 an older one;
      // the site search would find none of its published pages until their next save. Built here from the imported publication rows,
      // as `mycel search rebuild` does for a tenant already on this installation.
      if (!searchIndexTravels(manifest)) {
        const index = await rebuildSearchIndex(trx, tenantId);
        lines.push(`content_search: older schema, rebuilt, ${index.rows} rows`);
      }
      for (const table of RETIRED_TABLES) {
        const entry =
          manifest.tables[table] ?? (table === 'people' ? manifest.tables['authors'] : undefined);
        if (entry)
          lines.push(`${table}: ${entry.rows} not imported, create new keys on this installation`);
      }

      // The files last, still inside the transaction: a failure here rolls the rows back too.
      for (const [key, entry] of Object.entries(manifest.media)) {
        written.push(key);
        await options.blobs.put(key, await readFile(join(dir, entry.file)), {
          contentType: entry.contentType,
        });
      }
      lines.push(`media: ${written.length} files`);
    });
  } catch (e) {
    await options.blobs.delete(written).catch(() => {});
    throw e;
  }

  const differences = await compare(operatorDb, dir, manifest, started, memberships);
  lines.push(
    differences.length
      ? `fingerprint: ${differences.length} difference(s) with the manifest`
      : `fingerprint: equal to the manifest on ${EXPORT_ORDER.length} tables ` +
          '(platform hostname and verification differ by design)'
  );
  return { tenantId, slug, lines, differences };
}

/**
 * Columns a later migration added as `not null` without a default, derived on import from an
 * export that predates them, the way that migration backfilled them; the row alias is `r`. An
 * older export would otherwise fail on the constraint instead of taking the newer schema.
 */
const DERIVED: Partial<Record<ExportTable, Record<string, RawBuilder<unknown>>>> = {
  // 0020: the consent snapshot, from the form's definition (forms come first in EXPORT_ORDER).
  form_submissions: {
    list: sql`(select f.definition->>'list' from forms f where f.id = r.form_id)`,
    consent_text_version: sql`(select f.definition->>'consentTextVersion' from forms f where f.id = r.form_id)`,
  },
};

/**
 * The membership lines as invitations (core `planMembershipImport`): a pending operator per
 * address, as `inviteMember` makes one; they log in again here. Returns the source-to-new id map.
 * Two lines that resolve to one operator (two source accounts with one address) keep the first
 * line's capabilities and both map to that operator.
 */
async function importMemberships(
  trx: Trx,
  path: string,
  erased: ReadonlySet<string>
): Promise<Memberships & { line: string }> {
  const lines: ExportedMembership[] = [];
  for await (const line of linesOf(path)) lines.push(JSON.parse(line) as ExportedMembership);
  const plan = planMembershipImport(lines, erased);
  const ids = new Map<string, string>();
  // Every source id without a membership row of its own after the import.
  const skipped = new Set<string>(plan.erased);
  for (const l of lines)
    if (
      typeof l.operator_id === 'string' &&
      !plan.invitations.some((i) => i.sourceId === l.operator_id)
    )
      skipped.add(l.operator_id);
  let imported = 0;
  let invalid = plan.invalid;
  let shared = 0;
  for (const invitation of plan.invitations) {
    const { rows } = await sql<{ id: string | null }>`
      select operator_for_invite(${invitation.email}, ${uuidv7()}::uuid) as id`.execute(trx);
    const operatorId = rows[0]?.id;
    if (!operatorId) {
      // Several verified accounts share the address: no invitation, as `inviteMember` refuses.
      skipped.add(invitation.sourceId);
      invalid++;
      continue;
    }
    ids.set(invitation.sourceId, operatorId);
    const r =
      await sql`insert into tenant_memberships (tenant_id, operator_id, capabilities, created_at)
              values (${invitation.tenantId}, ${operatorId}, ${invitation.capabilities}, ${invitation.createdAt})
              on conflict do nothing`.execute(trx);
    if (Number(r.numAffectedRows ?? 0n) > 0) imported++;
    else {
      shared++;
      skipped.add(invitation.sourceId);
    }
  }
  const notes = [
    plan.erased.length ? `${plan.erased.length} skipped, erased on this installation` : '',
    invalid ? `${invalid} skipped, no valid address or capability` : '',
    shared ? `${shared} merged, sharing an address with an earlier line` : '',
  ].filter(Boolean);
  return {
    ids,
    skipped,
    line: `tenant_memberships: ${imported} imported${notes.length ? `, ${notes.join(', ')}` : ''}`,
  };
}

/** Write one table's lines as mycel_app; RLS refuses a row of any other tenant. */
async function importTable(
  trx: Trx,
  table: ExportTable,
  path: string,
  exported: string[],
  ids: OperatorIds
): Promise<{ imported: number; skipped: number; normalised: number }> {
  let imported = 0;
  let skipped = 0;
  let normalised = 0;
  const present = new Set(await columnsOf(trx, table));
  const columns = exported.filter((c) => present.has(c));
  const derived = Object.entries(DERIVED[table] ?? {}).filter(
    ([c]) => present.has(c) && !columns.includes(c)
  );
  const list = sql.join([...columns, ...derived.map(([c]) => c)].map((c) => sql.id(c)));
  const values = sql.join([
    ...columns.map((c) => sql`r.${sql.id(c)}`),
    ...derived.map(([, expression]) => expression),
  ]);
  let batch: unknown[] = [];
  const flush = async () => {
    if (!batch.length) return;
    await sql`insert into ${sql.table(table)} (${list})
              select ${values} from jsonb_populate_recordset(null::${sql.table(table)}, ${JSON.stringify(batch)}::jsonb) r`.execute(
      trx
    );
    imported += batch.length;
    batch = [];
  };
  for await (const line of linesOf(path)) {
    const row = JSON.parse(line) as Record<string, unknown>;
    upgradeLine(table, row);
    if (normaliseActors(table, row, ids)) normalised++;
    if (IMPORT_RULE[table] === 'custom-only') {
      // This installation's platform hostname came with the tenant; a custom one is unverified
      // until its DNS answers here (the daily check, or Check DNS in the admin).
      if (!hostnameTravels(String(row['kind']))) {
        skipped++;
        continue;
      }
      Object.assign(row, {
        verified_at: IMPORTED_HOSTNAME.verifiedAt,
        is_primary: IMPORTED_HOSTNAME.primary,
        check_failures: IMPORTED_HOSTNAME.checkFailures,
        last_checked_at: IMPORTED_HOSTNAME.lastCheckedAt,
      });
    }
    batch.push(row);
    if (batch.length >= BATCH) await flush();
  }
  await flush();
  return { imported, skipped, normalised };
}

/**
 * The imported tenant read back as an export and held to the manifest: equal per table, except
 * the hostnames (only the custom names must match) and the import's own audit row.
 */
async function expectedSha(
  table: ExportTable,
  path: string,
  m: Memberships
): Promise<{ sha: string; rows: number }> {
  const hash = createHash('sha256');
  const expected: string[] = [];
  for await (const line of linesOf(path)) {
    const e = expectedLine(table, line, m);
    if (e !== null) expected.push(e);
  }
  // Sorted like the read-back side: a rewritten id changes where `order by 1` puts a line.
  for (const e of expected.sort()) hash.update(e + '\n');
  return { sha: hash.digest('hex'), rows: expected.length };
}

async function compare(
  operatorDb: Kysely<Database>,
  dir: string,
  manifest: ExportManifest,
  started: Date,
  memberships: Memberships
): Promise<string[]> {
  const hashes = new Map<ExportTable, { hash: ReturnType<typeof createHash>; rows: number }>();
  const lines = new Map<ExportTable, string[]>();
  const custom: string[] = [];
  const ownImport = (line: string) => {
    const a = JSON.parse(line) as { operation?: string; occurred_at?: string };
    return a.operation === 'platform.tenant.import' && new Date(a.occurred_at!) >= started;
  };
  await readTenant(
    operatorDb,
    manifest.tenant.id,
    (table, line) => {
      if (table === 'tenant_hostnames') {
        const h = JSON.parse(line) as { kind: string; hostname: string };
        if (h.kind === 'custom') custom.push(h.hostname);
        return;
      }
      if (table === 'audit_log' && ownImport(line)) return;
      if (rewritten(table)) {
        const list = lines.get(table) ?? [];
        list.push(comparable(JSON.parse(line)));
        lines.set(table, list);
        return;
      }
      const entry = hashes.get(table) ?? { hash: createHash('sha256'), rows: 0 };
      entry.hash.update(line + '\n');
      entry.rows++;
      hashes.set(table, entry);
    },
    manifest.tables['authors'] && !manifest.tables['people']
      ? { people: manifest.tables['authors'].columns }
      : undefined
  );
  const differences: string[] = [];
  for (const table of EXPORT_ORDER) {
    const expected =
      manifest.tables[table] ?? (table === 'people' ? manifest.tables['authors'] : undefined);
    if (!expected) continue;
    if (table === 'content_search' && !searchIndexTravels(manifest)) continue; // rebuilt
    if (table === 'tenant_hostnames') {
      const exported: string[] = [];
      for await (const line of linesOf(join(dir, expected.file))) {
        const h = JSON.parse(line) as { kind: string; hostname: string };
        if (h.kind === 'custom') exported.push(h.hostname);
      }
      if (exported.sort().join() !== custom.sort().join())
        differences.push(
          `tenant_hostnames: custom ${exported.join(',')} exported, ${custom.join(',')} after import`
        );
      continue;
    }
    if (rewritten(table)) {
      // Compared after the import's own rewrites on both sides: actors without an address,
      // operator ids mapped, and a skipped membership left out (ADR 035 rule 5).
      const got = (lines.get(table) ?? []).sort();
      const hash = createHash('sha256');
      for (const l of got) hash.update(l + '\n');
      const want = await expectedSha(table, join(dir, expected.file), memberships);
      if (hash.digest('hex') !== want.sha)
        differences.push(`${table}: ${want.rows} rows expected, ${got.length} after import`);
      continue;
    }
    const got = hashes.get(table);
    const sha = got?.hash.digest('hex') ?? sha256('');
    if (sha !== expected.sha256)
      differences.push(`${table}: ${expected.rows} rows exported, ${got?.rows ?? 0} after import`);
  }
  return differences;
}
