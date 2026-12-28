// Removing a site over Postgres (migration 0118; ADR 015 rule 7, ADR 011 rules 1 and 2). Two
// halves, like an erasure, so that the second can run again after a restore:
//
//   * register and revoke run as mycel_platform, for the platform API and the `mycel` command
//     line. They write one row in `tenant_removals` and delete nothing;
//   * apply runs on the schema owner's connection only (the worker's `tenants.remove`, `mycel
//     tenants delete`). One transaction enters mycel_removal for the registered tenant, deletes
//     its rows table by table, children before the tables they refer to, and takes the tenant
//     row last; then the files go, and only then the row says `applied_at`.
//
// The order of the tables is read from the catalog, not listed here: a new table with a foreign
// key takes its place without anyone remembering this file, and a table without the removal
// policy (`tenant_removal_rights`, 0118) stops the removal with a permission error instead of
// leaving rows behind.
//
// A registered site that exists is removed whenever a run finds it: that is what erases a site
// again after a restore brought it back. The first time it must be suspended, as it was when it
// was registered; a site someone switched on again in between stays, and the run says so.
// Rejected: `where tenant_id = …` in each delete (the role would need to read every table, and
// the statement, not the policy, would then choose the tenant), a fixed list of tables in
// deletion order (wrong the day a migration adds a reference), and files before rows (a failed
// transaction would leave a site that still exists without its media).

import { sql, type Generated, type Kysely, type Selectable } from 'kysely';
import {
  REMOVED_SLUG_HOLD_DAYS,
  hashInput,
  holdsSlug,
  removalNeedsEndedGifts,
  removalNeedsSuspension,
  slugHeldByRemoval,
  tenantBlobPrefixes,
  tenantWasRemoved,
  type BlobStore,
  type TenantRemoval,
  type TenantRemovalResult,
} from '@mycel/core';
import { recordPlatformAudit } from '../audit.js';
import { uuidv7 } from '../infra/ids.js';
import { asRole, enterTenantRemoval, setRole } from '../infra/roles.js';
import type { Database } from '../infra/schema.js';
import { eraseOperatorWithoutSite } from '../operators/erasure.js';
import type { PlatformActor } from '../platform.js';

type Trx = Kysely<Database>;

/** The installation register of removed sites (0118, ADR 015 rule 8): a site, never a person. */
export interface TenantRemovalTable {
  /** The id of the removed tenant. */
  id: string;
  slug: string;
  requested_at: Generated<Date>;
  requested_by: string;
  erase_operators: Generated<boolean>;
  applied_at: Date | null;
  revoked_at: Date | null;
}

const COLUMNS = [
  'id',
  'slug',
  'requested_at',
  'requested_by',
  'erase_operators',
  'applied_at',
  'revoked_at',
] as const;

const toRemoval = (r: Selectable<TenantRemovalTable>): TenantRemoval => ({
  tenantId: r.id,
  slug: r.slug,
  requestedAt: r.requested_at,
  requestedBy: r.requested_by,
  eraseOperators: r.erase_operators,
  appliedAt: r.applied_at,
  revokedAt: r.revoked_at,
});

/**
 * The audit row of a removal has no tenant: a row under the tenant would go with it. The id is
 * the subject, so the log of the installation still says which site and which actor.
 */
async function audit(
  trx: Trx,
  by: PlatformActor,
  action: 'tenant.remove' | 'tenant.remove.revoke',
  tenantId: string,
  input: unknown
): Promise<void> {
  await recordPlatformAudit(trx, {
    id: uuidv7(),
    tenantId: null,
    occurredAt: new Date(),
    actorKind: 'platform',
    actorId: by.actorId,
    operation: `platform.${action}`,
    effect: null,
    inputHash: await hashInput(by.hasher, input),
    result: 'ok',
    requestId: by.requestId ?? null,
    subjectId: tenantId,
  });
}

/**
 * Register the removal of a suspended site. Null for an unknown tenant; refused for a site that
 * is not suspended and for one whose recurring gifts still run. Asking again for a registered
 * site renews the row (and withdraws a revocation).
 *
 * `hasRunningGifts` reads the tenant's own rows in the tenant's own transaction (ADR 011 rule 1):
 * the platform role sees no gift, and the login of the platform API cannot enter mycel_app. It
 * runs before the registration, which is safe because a suspended site starts no gift.
 */
export async function registerTenantRemoval(
  db: Kysely<Database>,
  tenantId: string,
  input: { eraseOperators?: boolean | undefined },
  by: PlatformActor,
  hasRunningGifts: (tenantId: string) => Promise<boolean>
): Promise<TenantRemoval | null> {
  const before = await asRole(db, 'mycel_platform', (trx) =>
    trx
      .selectFrom('tenants')
      .select(['slug', 'status'])
      .where('id', '=', tenantId)
      .executeTakeFirst()
  );
  if (!before) return null;
  if (before.status !== 'suspended') throw removalNeedsSuspension(before.slug);
  if (await hasRunningGifts(tenantId)) throw removalNeedsEndedGifts(before.slug);
  return asRole(db, 'mycel_platform', async (trx) => {
    // Locked and read again: the status may have changed while the gifts were read.
    const tenant = await trx
      .selectFrom('tenants')
      .select(['id', 'slug', 'status'])
      .where('id', '=', tenantId)
      .forUpdate()
      .executeTakeFirst();
    if (!tenant) return null;
    if (tenant.status !== 'suspended') throw removalNeedsSuspension(tenant.slug);
    const eraseOperators = input.eraseOperators ?? false;
    const row = await trx
      .insertInto('tenant_removals')
      .values({
        id: tenantId,
        slug: tenant.slug,
        requested_by: by.actorId,
        erase_operators: eraseOperators,
      })
      .onConflict((oc) =>
        oc.column('id').doUpdateSet({
          slug: tenant.slug,
          requested_at: sql`now()`,
          requested_by: by.actorId,
          erase_operators: eraseOperators,
          applied_at: null,
          revoked_at: null,
        })
      )
      .returning(COLUMNS)
      .executeTakeFirstOrThrow();
    await audit(trx, by, 'tenant.remove', tenantId, { tenantId, eraseOperators });
    return toRemoval(row);
  });
}

/**
 * Withdraw a registration: the worker leaves the site alone from then on, and the slug is free.
 * It brings nothing back; a site that was already removed returns from a backup or an archive.
 * Null when there is no registration in force for that id.
 */
export async function revokeTenantRemoval(
  db: Kysely<Database>,
  tenantId: string,
  by: PlatformActor
): Promise<TenantRemoval | null> {
  return asRole(db, 'mycel_platform', async (trx) => {
    const row = await trx
      .updateTable('tenant_removals')
      .set({ revoked_at: sql`now()` })
      .where('id', '=', tenantId)
      .where('revoked_at', 'is', null)
      .returning(COLUMNS)
      .executeTakeFirst();
    if (!row) return null;
    await audit(trx, by, 'tenant.remove.revoke', tenantId, { tenantId });
    return toRemoval(row);
  });
}

/** The register, newest first. */
export async function listTenantRemovals(db: Kysely<Database>): Promise<TenantRemoval[]> {
  return asRole(db, 'mycel_platform', async (trx) =>
    (
      await trx
        .selectFrom('tenant_removals')
        .select(COLUMNS)
        .orderBy('requested_at', 'desc')
        .orderBy('id')
        .execute()
    ).map(toRemoval)
  );
}

/**
 * What a new or imported tenant must not collide with, inside a transaction that runs as
 * mycel_platform: the id of a removed site (the next run would remove the import again) and a
 * slug a removal still holds.
 */
export async function refuseRemovedTenant(
  trx: Trx,
  tenant: { id: string; slug: string },
  now = new Date()
): Promise<void> {
  const rows = await trx
    .selectFrom('tenant_removals')
    .select(['id', 'requested_at', 'revoked_at'])
    .where((eb) => eb.or([eb('id', '=', tenant.id), eb('slug', '=', tenant.slug)]))
    .where('revoked_at', 'is', null)
    .execute();
  for (const r of rows) {
    if (r.id === tenant.id) throw tenantWasRemoved(tenant.id);
    if (holdsSlug({ requestedAt: r.requested_at, revokedAt: r.revoked_at }, now))
      throw slugHeldByRemoval(
        tenant.slug,
        new Date(r.requested_at.getTime() + REMOVED_SLUG_HOLD_DAYS * 24 * 60 * 60 * 1000)
      );
  }
}

/** A registration the worker still has work for, and whether the site is there to remove. */
export interface PendingRemoval extends TenantRemoval {
  /** The tenant row exists: there are rows to remove, and outside services to tell first. */
  exists: boolean;
  /** Registered but switched on again since: left alone until it is suspended or revoked. */
  blocked: boolean;
}

/** Every registration in force whose site exists or whose files were never confirmed gone. */
export async function pendingTenantRemovals(db: Kysely<Database>): Promise<PendingRemoval[]> {
  return asRole(db, 'mycel_platform', async (trx) => {
    const rows = await trx
      .selectFrom('tenant_removals as r')
      .leftJoin('tenants as t', 't.id', 'r.id')
      .select(COLUMNS.map((c) => `r.${c}` as const))
      .select('t.status')
      .where('r.revoked_at', 'is', null)
      .where((eb) => eb.or([eb('r.applied_at', 'is', null), eb('t.id', 'is not', null)]))
      .orderBy('r.requested_at')
      .execute();
    return rows.map((r) => ({
      ...toRemoval(r),
      exists: r.status !== null,
      blocked: r.status === 'active' && r.applied_at === null,
    }));
  });
}

/** The tables with a tenant_id, each before every table it refers to. */
async function removalOrder(trx: Trx): Promise<string[]> {
  const { rows } = await sql<{ name: string; parents: string[] }>`
    with tenant_tables as (
      select c.oid, c.relname
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relispartition
        and exists (select 1 from pg_attribute a
                    where a.attrelid = c.oid and a.attname = 'tenant_id' and not a.attisdropped)
    )
    select t.relname::text as name,
           coalesce(array_agg(distinct p.relname::text) filter (where p.relname is not null), '{}'::text[]) as parents
    from tenant_tables t
    -- A reference that cascades or sets null needs no order, and neither does one that is
    -- checked at commit (an item and its latest revision refer to each other that way).
    left join pg_constraint k
      on k.conrelid = t.oid and k.contype = 'f' and k.confrelid <> t.oid
     and k.confdeltype in ('a', 'r') and not k.condeferred
    left join tenant_tables p on p.oid = k.confrelid
    group by t.relname
    order by t.relname`.execute(trx);
  const waiting = new Map(rows.map((r) => [r.name, new Set(r.parents)]));
  const order: string[] = [];
  while (waiting.size > 0) {
    // Free to go: no table still waiting refers to it.
    const referred = new Set([...waiting.values()].flatMap((parents) => [...parents]));
    const free = [...waiting.keys()].filter((name) => !referred.has(name));
    if (free.length === 0)
      throw new Error(
        `tenant removal: foreign keys form a circle between ${[...waiting.keys()].join(', ')}`
      );
    for (const name of free) {
      order.push(name);
      waiting.delete(name);
    }
  }
  return order;
}

type RowsOutcome =
  | { kind: 'removed'; rows: number; operators: number }
  | { kind: 'absent' }
  | { kind: 'revoked' }
  | { kind: 'not-suspended' };

/** One transaction: every row of the registered tenant, the tenant row, then its lone operators. */
async function removeRows(
  operatorDb: Kysely<Database>,
  tenantId: string,
  by: PlatformActor
): Promise<RowsOutcome> {
  return operatorDb.transaction().execute(async (trx) => {
    await setRole(trx, 'mycel_platform');
    // Locked, so a revocation waits for this run or this run sees it.
    const removal = await trx
      .selectFrom('tenant_removals')
      .select(['erase_operators', 'applied_at', 'revoked_at'])
      .where('id', '=', tenantId)
      .forUpdate()
      .executeTakeFirst();
    if (!removal || removal.revoked_at) return { kind: 'revoked' };
    const tenant = await trx
      .selectFrom('tenants')
      .select('status')
      .where('id', '=', tenantId)
      .forUpdate()
      .executeTakeFirst();
    if (!tenant) return { kind: 'absent' };
    // After a first removal the site can only be back from a restore, in whatever state the
    // snapshot had; before it, the site must still be what was registered.
    if (tenant.status !== 'suspended' && !removal.applied_at) return { kind: 'not-suspended' };
    const members = removal.erase_operators
      ? (
          await trx
            .selectFrom('tenant_memberships')
            .select('operator_id')
            .where('tenant_id', '=', tenantId)
            .execute()
        ).map((m) => m.operator_id)
      : [];

    await enterTenantRemoval(trx, tenantId);
    let rows = 0;
    for (const table of await removalOrder(trx)) {
      // No `where`: the role cannot read, and the policy of 0118 is what names the tenant.
      const gone = await sql`delete from ${sql.table(table)}`.execute(trx);
      rows += Number(gone.numAffectedRows ?? 0n);
    }
    const { rows: tenantRow } = await sql<{ gone: boolean }>`
      select remove_current_tenant() as gone`.execute(trx);
    if (!tenantRow[0]?.gone) throw new Error(`tenant removal: the row of ${tenantId} stayed`);

    await setRole(trx, 'mycel_platform');
    let operators = 0;
    for (const operatorId of members)
      if (await eraseOperatorWithoutSite(trx, operatorId, by)) operators += 1;
    return { kind: 'removed', rows: rows + 1, operators };
  });
}

async function removeFiles(blobs: BlobStore, tenantId: string): Promise<number> {
  let files = 0;
  for (const prefix of tenantBlobPrefixes(tenantId)) {
    let batch: string[] = [];
    for await (const { key } of blobs.list(prefix)) {
      batch.push(key);
      if (batch.length === 500) {
        await blobs.delete(batch);
        files += batch.length;
        batch = [];
      }
    }
    if (batch.length) await blobs.delete(batch);
    files += batch.length;
  }
  return files;
}

/**
 * Carry out one registration on the schema owner's connection: the rows in one transaction, then
 * the files, then `applied_at`. Idempotent: a run that was cut short, or that finds the site back
 * after a restore, does what is left. Null when there was nothing to do: the registration was
 * revoked meanwhile, or the site was switched on again and is left alone.
 */
export async function applyTenantRemoval(
  operatorDb: Kysely<Database>,
  blobs: BlobStore,
  removal: Pick<TenantRemoval, 'tenantId' | 'slug'>,
  by: PlatformActor
): Promise<TenantRemovalResult | null> {
  const outcome = await removeRows(operatorDb, removal.tenantId, by);
  if (outcome.kind === 'revoked' || outcome.kind === 'not-suspended') return null;
  const files = await removeFiles(blobs, removal.tenantId);
  await asRole(operatorDb, 'mycel_platform', (trx) =>
    trx
      .updateTable('tenant_removals')
      .set({ applied_at: sql`now()` })
      .where('id', '=', removal.tenantId)
      .where('revoked_at', 'is', null)
      .execute()
  );
  return {
    tenantId: removal.tenantId,
    slug: removal.slug,
    rows: outcome.kind === 'removed' ? outcome.rows : 0,
    files,
    operators: outcome.kind === 'removed' ? outcome.operators : 0,
  };
}
