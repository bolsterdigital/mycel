// A tenant's connection to the outside visit counter (0120, ADR 044 rule 9), from both sides.
// The platform functions connect, show and disconnect as mycel_platform, inside the context of the
// one tenant they name, with an audit row in the same transaction. `visitConnection` is the port a
// use case gets: it decrypts the key only to hand it to the counter.
//
// Rejected: `ConnectionRepository` with one more provider (its rows and keys are the site
// administrator's), and handing the key to core, where a later use case could return it.

import { sql, type Kysely } from 'kysely';
import {
  VisitConnectionInput,
  VisitsUnavailable,
  hashInput,
  requireOwnVisitSite,
  type VisitConnection,
  type VisitConnectionView,
  type VisitCounter,
} from '@mycel/core';
import { recordPlatformAudit } from '../audit.js';
import { credentialKey, decryptCredential, encryptCredential } from '../connections/connections.js';
import { uuidv7 } from '../infra/ids.js';
import { asRole } from '../infra/roles.js';
import type { Database, Timestamp } from '../infra/schema.js';
import type { PlatformActor } from '../platform.js';

type Trx = Kysely<Database>;

export interface VisitConnectionTable {
  tenant_id: string;
  site: string;
  ciphertext: string;
  connected_at: Timestamp;
}

/** The part of the encryption's associated data that binds a key to the name it was given for. */
const boundTo = (site: string) => `visits:${site}`;
const ENVELOPE = 1;

/** One transaction as mycel_platform in the context of an existing tenant; null for an unknown one. */
const inSite = <T>(db: Kysely<Database>, tenantId: string, fn: (trx: Trx) => Promise<T>) =>
  asRole(db, 'mycel_platform', async (trx) => {
    const tenant = await trx
      .selectFrom('tenants')
      .select('id')
      .where('id', '=', tenantId)
      .executeTakeFirst();
    if (!tenant) return null;
    await sql`select set_config('app.tenant_id', ${tenantId}, true)`.execute(trx);
    return fn(trx);
  });

async function audit(
  trx: Trx,
  by: PlatformActor,
  tenantId: string,
  action: 'connect' | 'disconnect',
  site: string
): Promise<void> {
  await recordPlatformAudit(trx, {
    id: uuidv7(),
    tenantId,
    occurredAt: new Date(),
    actorKind: 'platform',
    actorId: by.actorId,
    operation: `platform.visits.${action}`,
    effect: null,
    // The name only: not even a hash of the key is kept.
    inputHash: await hashInput(by.hasher, { id: tenantId, site }),
    result: 'ok',
    requestId: by.requestId ?? null,
    subjectId: tenantId,
  });
}

/**
 * Connect a tenant to its site in the counter, or replace the name and key it had. Refused for a
 * name that is no hostname of the tenant. Null for an unknown tenant.
 */
export async function connectVisits(
  db: Kysely<Database>,
  tenantId: string,
  input: VisitConnectionInput,
  encryptionKey: string | undefined,
  by: PlatformActor
): Promise<VisitConnectionView | null> {
  if (!encryptionKey) throw new Error('CONNECTION_CREDENTIAL_KEY is not configured');
  const { site, key } = VisitConnectionInput.parse(input);
  return inSite(db, tenantId, async (trx) => {
    const hostnames = await trx
      .selectFrom('tenant_hostnames')
      .select(['hostname', 'kind', 'verified_at'])
      .where('tenant_id', '=', tenantId)
      .execute();
    requireOwnVisitSite(
      site,
      hostnames.map((h) => ({
        hostname: h.hostname,
        kind: h.kind,
        verifiedAt: h.verified_at === null ? null : new Date(h.verified_at),
      }))
    );
    const connectedAt = new Date();
    const row = {
      site,
      ciphertext: encryptCredential(
        key,
        credentialKey(encryptionKey),
        tenantId,
        boundTo(site),
        ENVELOPE
      ),
      connected_at: connectedAt,
    };
    await trx
      .insertInto('visit_connections')
      .values({ tenant_id: tenantId, ...row })
      .onConflict((oc) => oc.column('tenant_id').doUpdateSet(row))
      .execute();
    await audit(trx, by, tenantId, 'connect', site);
    return { site, connectedAt: connectedAt.toISOString() };
  });
}

const connectionOf = async (trx: Trx, tenantId: string): Promise<VisitConnectionView | null> => {
  const r = await trx
    .selectFrom('visit_connections')
    .select(['site', 'connected_at'])
    .where('tenant_id', '=', tenantId)
    .executeTakeFirst();
  return r ? { site: r.site, connectedAt: new Date(r.connected_at).toISOString() } : null;
};

/** The tenant's connection without its key, null inside when it has none; null for an unknown tenant. */
export const getVisitConnection = (
  db: Kysely<Database>,
  tenantId: string
): Promise<{ connection: VisitConnectionView | null } | null> =>
  inSite(db, tenantId, async (trx) => ({ connection: await connectionOf(trx, tenantId) }));

/**
 * Forget the name and the key; the tenant counts nothing from then on. The site in the counter and what it holds stay: the hoster removes
 * those there. Doing it twice changes nothing. Null for an unknown tenant.
 */
export const disconnectVisits = (
  db: Kysely<Database>,
  tenantId: string,
  by: PlatformActor
): Promise<{ connection: null } | null> =>
  inSite(db, tenantId, async (trx) => {
    const was = await connectionOf(trx, tenantId);
    if (was) {
      await trx.deleteFrom('visit_connections').where('tenant_id', '=', tenantId).execute();
      await audit(trx, by, tenantId, 'disconnect', was.site);
    }
    return { connection: null };
  });

/** `ctx.visits` over Postgres, in the tenant's own transaction under RLS. */
export function visitConnection(
  trx: Trx,
  tenantId: string,
  encryptionKey: Buffer | null,
  counter: VisitCounter | undefined
): VisitConnection {
  return {
    async site() {
      const r = await trx
        .selectFrom('visit_connections')
        .select('site')
        .where('tenant_id', '=', tenantId)
        .executeTakeFirst();
      return r?.site ?? null;
    },
    async read(site, period) {
      if (!counter) throw new VisitsUnavailable('no counter is installed');
      if (!encryptionKey)
        throw new VisitsUnavailable('CONNECTION_CREDENTIAL_KEY is not configured');
      const r = await trx
        .selectFrom('visit_connections')
        .select('ciphertext')
        .where('tenant_id', '=', tenantId)
        .where('site', '=', site)
        .executeTakeFirst();
      if (!r) throw new VisitsUnavailable('the connection changed');
      let key: string;
      try {
        key = decryptCredential(r.ciphertext, encryptionKey, tenantId, boundTo(site), ENVELOPE);
      } catch {
        throw new VisitsUnavailable('the stored key does not decrypt');
      }
      return counter.read({ name: site, key }, period);
    },
  };
}
