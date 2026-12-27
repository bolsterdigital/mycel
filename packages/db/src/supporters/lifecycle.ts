// Durable local readmission, under the same hashed address lock as ingest and erase (ADR 032).
// Rejected: trusting a queue timestamp, or allowing an old submission to open a new identity.
import type { Kysely, Selectable } from 'kysely';
import {
  emailKey,
  admissionFor,
  allowsLifecycle,
  type SupporterLifecycle,
  type ErasureBoundary,
} from '@mycel/core';
import type { Database } from '../infra/schema.js';
import { advisoryLock } from '../infra/roles.js';

export const lockSupporter = async (trx: Kysely<Database>, tenantId: string, email: string) =>
  advisoryLock(trx, 'supporter', tenantId, await emailKey(tenantId, email, 'erasure'));

/** The register: one boundary per id and address hash, an id's older addresses included (0058). */
export async function registrations(
  trx: Kysely<Database>,
  only?: { hash: string; ids?: string[] }
): Promise<ErasureBoundary[]> {
  let rows = trx.selectFrom('erasures').selectAll();
  if (only)
    rows = rows.where((eb) =>
      eb.or([
        eb('email_hash', '=', only.hash),
        ...(only.ids?.length ? [eb('supporter_id', 'in', only.ids)] : []),
      ])
    );
  return (await rows.execute()).map((r) => ({
    supporterId: r.supporter_id,
    emailHash: r.email_hash,
    erasedAt: r.erased_at,
  }));
}

const lifecycleOfRow = (r: Selectable<Database['supporter_lifecycles']>): SupporterLifecycle => ({
  id: r.id,
  emailHash: r.email_hash,
  submissionId: r.submission_id,
  startedAt: r.started_at,
});

/** Every lifecycle and registration of the tenant: only for apply, which judges them all. */
export async function lifecycleEvidence(trx: Kysely<Database>) {
  const rows = await trx.selectFrom('supporter_lifecycles').selectAll().execute();
  return { registrations: await registrations(trx), lifecycles: rows.map(lifecycleOfRow) };
}

/**
 * What core's rules can use for one address: the lifecycles opened on it, and the registrations
 * of its hash or of one of those lifecycles (a person who moved address is registered under the
 * new one, which ends the old lifecycle too). `submissionId` adds the lifecycle that submission
 * opened. Each signup and each ingest runs this, so it reads by index and never the whole tenant.
 */
async function evidenceFor(trx: Kysely<Database>, hash: string, submissionId?: string) {
  const registered = await registrations(trx, { hash });
  // Nothing ended this address: core's answer does not depend on any lifecycle.
  if (!registered.length) return { registrations: registered, lifecycles: [] };
  const lifecycles = (
    await trx
      .selectFrom('supporter_lifecycles')
      .selectAll()
      .where((eb) =>
        eb.or([eb('email_hash', '=', hash), ...(submissionId ? [eb('id', '=', submissionId)] : [])])
      )
      .execute()
  ).map(lifecycleOfRow);
  const ids = lifecycles.map((l) => l.id);
  return {
    registrations: ids.length ? await registrations(trx, { hash, ids }) : registered,
    lifecycles,
  };
}

export function lifecycleRepository(trx: Kysely<Database>, tenantId: string) {
  return {
    async admit(email: string, submissionId: string, at: Date) {
      await lockSupporter(trx, tenantId, email);
      const hash = await emailKey(tenantId, email, 'erasure');
      const { registrations, lifecycles } = await evidenceFor(trx, hash, submissionId);
      const ids = lifecycles.map((l) => l.id);
      const moved = ids.length
        ? await trx
            .selectFrom('supporters')
            .select('id')
            .where('id', 'in', ids)
            .where('email', '!=', email)
            .execute()
        : [];
      const id = admissionFor(
        hash,
        submissionId,
        at,
        registrations,
        lifecycles,
        new Set(moved.map((r) => r.id))
      );
      if (!id || lifecycles.some((l) => l.id === id)) return id;
      await trx
        .insertInto('supporter_lifecycles')
        .values({
          tenant_id: tenantId,
          id,
          email_hash: hash,
          submission_id: submissionId,
          started_at: at,
        })
        .execute();
      return id;
    },
    async allows(email: string, lifecycleId?: string) {
      const hash = await emailKey(tenantId, email, 'erasure');
      const { registrations, lifecycles } = await evidenceFor(trx, hash);
      return allowsLifecycle(hash, lifecycleId, registrations, lifecycles);
    },
  };
}
