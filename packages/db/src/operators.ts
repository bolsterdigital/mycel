// Operators, memberships and API keys over Postgres (TODO #7, migration 0007). Two halves:
//
// * The repositories run in a use case's tenant transaction as mycel_app, like the other
//   repositories in this package: memberships and keys under RLS, operators only through the
//   `member_read` policy and the `operator_for_invite` function.
// * `createIdentityStore` answers authentication before a tenant context exists. Each call is one
//   transaction that switches to `mycel_auth` through `asRole`, the pattern of
//   `drainOutbox` (mycel_worker) and `sweepRateLimits` (mycel_janitor). Its connection is the
//   `mycel_authenticator` login, which can do nothing but enter that role.

import { sql, type Kysely } from 'kysely';
import {
  type AttentionReads,
  Actor,
  DEFAULT_ACCESS,
  TenantStatus,
  effectiveEntitlements,
  normalizeEmail,
  type ApiKeyRepository,
  type ApiKeySummary,
  type Capability,
  type Clock,
  type IdentityStore,
  type KeyCapability,
  type Member,
  type MembershipRepository,
  type Operator,
  type OperatorRepository,
  DEFAULT_OPERATOR_PREFERENCES,
  OperatorPreferences,
  storedActor,
} from '@mycel/core';
import type { Database } from './infra/schema.js';
import { advisoryLock, asRole } from './infra/roles.js';
import { toIso } from './infra/dates.js';

type Trx = Kysely<Database>;

export function operatorRepository(trx: Trx): OperatorRepository {
  return {
    async forInvite(email, newId) {
      const { rows } = await sql<{ id: string | null }>`
        select operator_for_invite(${email}, ${newId}::uuid) as id`.execute(trx);
      const id = rows[0]?.id ?? null;
      return id === null ? 'ambiguous' : { id };
    },
  };
}

export function membershipRepository(trx: Trx, tenantId: string): MembershipRepository {
  // Operators are visible to mycel_app exactly when they are members of this tenant (0007).
  const members = () =>
    trx
      .selectFrom('tenant_memberships as m')
      .innerJoin('operators as o', 'o.id', 'm.operator_id')
      .select([
        'm.operator_id',
        'm.capabilities',
        'm.created_at',
        'o.email',
        'o.name',
        'o.last_login_at',
      ]);
  const toMember = (r: {
    operator_id: string;
    capabilities: string[];
    created_at: Date | string;
    email: string;
    name: string | null;
    last_login_at: Date | string | null;
  }): Member => ({
    operatorId: r.operator_id,
    email: r.email,
    name: r.name,
    capabilities: r.capabilities as Capability[],
    pending: r.last_login_at === null,
    lastLoginAt: toIso(r.last_login_at),
    invitedAt: new Date(r.created_at).toISOString(),
  });
  return {
    async lock() {
      await advisoryLock(trx, 'members', tenantId);
    },
    async lockCapabilities(operatorId) {
      const row = await trx
        .selectFrom('tenant_memberships')
        .select('capabilities')
        .where('operator_id', '=', operatorId)
        .forUpdate()
        .executeTakeFirst();
      return (row?.capabilities as Capability[] | undefined) ?? null;
    },
    async list() {
      return (await members().orderBy('o.email').orderBy('m.operator_id').execute()).map(toMember);
    },
    async get(operatorId) {
      const r = await members().where('m.operator_id', '=', operatorId).executeTakeFirst();
      return r ? toMember(r) : null;
    },
    async verifiedInbox(operatorId) {
      const row = await members()
        .where('m.operator_id', '=', operatorId)
        .where('o.email_verified_at', 'is not', null)
        .executeTakeFirst();
      return row ? { email: row.email, capabilities: row.capabilities as Capability[] } : null;
    },
    async findByEmail(email) {
      const r = await members().where('o.email', '=', email).executeTakeFirst();
      return r ? toMember(r) : null;
    },
    async insert(operatorId, capabilities, at) {
      await trx
        .insertInto('tenant_memberships')
        .values({ tenant_id: tenantId, operator_id: operatorId, capabilities, created_at: at })
        .execute();
    },
    async update(operatorId, capabilities) {
      const r = await trx
        .updateTable('tenant_memberships')
        .set({ capabilities })
        .where('operator_id', '=', operatorId)
        .executeTakeFirst();
      return r.numUpdatedRows > 0n;
    },
    async remove(operatorId) {
      const r = await trx
        .deleteFrom('tenant_memberships')
        .where('operator_id', '=', operatorId)
        .executeTakeFirst();
      return r.numDeletedRows > 0n;
    },
  };
}

/**
 * `ctx.attentionReads` (0034): the moment on the operator's own membership row, moved
 * forward only (`greatest`), so a stale tab cannot make read notifications new again.
 */
export function attentionReadsRepository(trx: Trx): AttentionReads {
  return {
    async seenAt(operatorId) {
      const r = await trx
        .selectFrom('tenant_memberships')
        .select('attention_seen_at')
        .where('operator_id', '=', operatorId)
        .executeTakeFirst();
      return r?.attention_seen_at ? new Date(r.attention_seen_at) : null;
    },
    async markSeen(operatorId, at) {
      const r = await trx
        .updateTable('tenant_memberships')
        .set({ attention_seen_at: sql`greatest(attention_seen_at, ${at}::timestamptz)` })
        .where('operator_id', '=', operatorId)
        .returning('attention_seen_at')
        .executeTakeFirst();
      return r?.attention_seen_at ? new Date(r.attention_seen_at) : null;
    },
  };
}

export function apiKeyRepository(trx: Trx, tenantId: string): ApiKeyRepository {
  const columns = [
    'id',
    'name',
    'prefix',
    'capabilities',
    'created_by',
    'created_at',
    'last_used_at',
    'expires_at',
    'revoked_at',
  ] as const;
  const toSummary = (r: {
    id: string;
    name: string;
    prefix: string;
    capabilities: string[];
    created_by: unknown;
    created_at: Date | string;
    last_used_at: Date | string | null;
    expires_at: Date | string | null;
    revoked_at: Date | string | null;
  }): ApiKeySummary => ({
    id: r.id,
    name: r.name,
    prefix: r.prefix,
    capabilities: r.capabilities as KeyCapability[],
    createdBy: Actor.parse(r.created_by),
    createdAt: new Date(r.created_at).toISOString(),
    lastUsedAt: toIso(r.last_used_at),
    expiresAt: toIso(r.expires_at),
    revokedAt: toIso(r.revoked_at),
  });
  return {
    async lockActive(id, at) {
      const row = await trx
        .selectFrom('api_keys')
        .select('capabilities')
        .where('id', '=', id)
        .where('revoked_at', 'is', null)
        .where((eb) => eb.or([eb('expires_at', 'is', null), eb('expires_at', '>', at)]))
        .forUpdate()
        .executeTakeFirst();
      return (row?.capabilities as Capability[] | undefined) ?? null;
    },
    async list() {
      return (await trx.selectFrom('api_keys').select(columns).orderBy('id', 'desc').execute()).map(
        toSummary
      );
    },
    async insert(key) {
      await trx
        .insertInto('api_keys')
        .values({
          id: key.id,
          tenant_id: tenantId,
          name: key.name,
          prefix: key.prefix,
          key_hash: key.keyHash,
          capabilities: key.capabilities,
          created_by: JSON.stringify(storedActor(key.createdBy)),
          created_at: key.createdAt,
          expires_at: key.expiresAt,
        })
        .execute();
    },
    async revoke(id, at) {
      const r = await trx
        .updateTable('api_keys')
        .set({ revoked_at: at })
        .where('id', '=', id)
        .where('revoked_at', 'is', null)
        .executeTakeFirst();
      return r.numUpdatedRows > 0n;
    },
    async createdBy(operatorId) {
      return (
        await trx
          .selectFrom('api_keys')
          .select(columns)
          .where('revoked_at', 'is', null)
          .where(
            sql<boolean>`created_by @> ${JSON.stringify({ kind: 'operator', operatorId })}::jsonb`
          )
          .execute()
      ).map(toSummary);
    },
    async touch(id, at) {
      await trx
        .updateTable('api_keys')
        .set({ last_used_at: at })
        .where('id', '=', id)
        .where((eb) =>
          eb.or([
            eb('last_used_at', 'is', null),
            eb('last_used_at', '<', sql<Date>`${at}::timestamptz - interval '1 minute'`),
          ])
        )
        .execute();
    },
  };
}

interface OperatorRow {
  id: string;
  email: string;
  name: string | null;
  email_verified_at: Date | string | null;
  last_login_at: Date | string | null;
}

const toOperator = (r: OperatorRow): Operator => ({
  id: r.id,
  email: r.email,
  name: r.name,
  emailVerifiedAt: toIso(r.email_verified_at),
  lastLoginAt: toIso(r.last_login_at),
});

/**
 * Authentication-time reads and the login write, as `mycel_auth`. `authDb` connects as
 * `mycel_authenticator` (AUTH_DATABASE_URL); the operator connection works too and is what the
 * database tests use, because it is also a member of mycel_auth (0007).
 */
export function createIdentityStore(
  authDb: Kysely<Database>,
  clock: Clock = { now: () => new Date() }
): IdentityStore {
  const returning = ['id', 'email', 'name', 'email_verified_at', 'last_login_at'] as const;

  const accountOf: IdentityStore['accountOf'] = (operatorId) =>
    asRole(authDb, 'mycel_auth', async (trx) => {
      const r = await trx
        .selectFrom('operators')
        .select(['ui_locale', 'time_zone', 'date_format'])
        .where('id', '=', operatorId)
        .executeTakeFirst();
      if (!r) return null;
      // A zone the runtime stopped knowing (a tzdata update) falls back rather than locking the
      // operator out of every admin page.
      const parsed = OperatorPreferences.safeParse({
        uiLocale: r.ui_locale,
        timeZone: r.time_zone,
        dateFormat: r.date_format,
      });
      return { preferences: parsed.success ? parsed.data : { ...DEFAULT_OPERATOR_PREFERENCES } };
    });

  return {
    login(claims) {
      const email = normalizeEmail(claims.email);
      const name = claims.name ?? null;
      return asRole(authDb, 'mycel_auth', async (trx) => {
        /** A subject that logged in before, with what the provider says about it now. */
        const loginKnown = async () => {
          const known = await trx
            .selectFrom('operators')
            .select(['id', 'email', 'email_verified_at'])
            .where('issuer', '=', claims.issuer)
            .where('subject', '=', claims.subject)
            .forUpdate()
            .executeTakeFirst();
          if (known) {
            // Verification belongs to an address: a changed or unverified address loses it.
            const verifiedAt = !claims.emailVerified
              ? null
              : known.email === email && known.email_verified_at
                ? known.email_verified_at
                : sql<Date>`now()`;
            const row = await trx
              .updateTable('operators')
              .set({
                email,
                name: name ?? sql<string | null>`name`,
                email_verified_at: verifiedAt,
                last_login_at: sql<Date>`now()`,
              })
              .where('id', '=', known.id)
              .returning(returning)
              .executeTakeFirstOrThrow();
            return toOperator(row);
          }
          return null;
        };
        const operator = await loginKnown();
        if (operator) return operator;
        if (claims.emailVerified) {
          // A verified address claims its pending invitation. FOR UPDATE: of two first logins
          // racing for one invitation, the second finds it linked.
          const claimed = await trx
            .updateTable('operators')
            .set({
              issuer: claims.issuer,
              subject: claims.subject,
              email_verified_at: sql<Date>`now()`,
              name,
              last_login_at: sql<Date>`now()`,
            })
            .where(
              'id',
              '=',
              trx
                .selectFrom('operators')
                .select('id')
                .where('subject', 'is', null)
                .where('email', '=', email)
                .forUpdate()
            )
            .where('subject', 'is', null)
            .returning(returning)
            .executeTakeFirst();
          if (claimed) return toOperator(claimed);
          // Linked meanwhile, perhaps by this same subject in a second tab: then it is known now.
          const linked = await loginKnown();
          if (linked) return linked;
        }
        // Nobody invited this identity: no row, so no address of someone who never gets a site.
        return null;
      });
    },

    membershipsOf(operatorId) {
      return asRole(authDb, 'mycel_auth', async (trx) =>
        (
          await trx
            .selectFrom('tenant_memberships as m')
            .innerJoin('tenants as t', 't.id', 'm.tenant_id')
            .select(['m.tenant_id', 't.slug', 't.name', 'm.capabilities'])
            .where('m.operator_id', '=', operatorId)
            .orderBy('t.slug')
            .execute()
        ).map((r) => ({
          tenantId: r.tenant_id,
          slug: r.slug,
          name: r.name,
          capabilities: r.capabilities as Capability[],
        }))
      );
    },

    // One statement on both halves of the identity, so no read by subject alone exists.
    sitesOf({ issuer, subject }) {
      return asRole(authDb, 'mycel_auth', async (trx) =>
        (
          await trx
            .selectFrom('operators as o')
            .innerJoin('tenant_memberships as m', 'm.operator_id', 'o.id')
            .innerJoin('tenants as t', 't.id', 'm.tenant_id')
            .select(['t.id', 't.slug', 't.name', 't.status'])
            .where('o.issuer', '=', issuer)
            .where('o.subject', '=', subject)
            .orderBy('t.slug')
            .execute()
        ).map((r) => ({
          tenantId: r.id,
          slug: r.slug,
          name: r.name,
          status: TenantStatus.parse(r.status),
        }))
      );
    },

    apiKeyByHash(hash) {
      return asRole(authDb, 'mycel_auth', async (trx) => {
        const r = await trx
          .selectFrom('api_keys')
          .select(['id', 'tenant_id', 'capabilities', 'created_by', 'expires_at', 'revoked_at'])
          .where('key_hash', '=', hash)
          .executeTakeFirst();
        return r
          ? {
              id: r.id,
              tenantId: r.tenant_id,
              capabilities: r.capabilities as KeyCapability[],
              createdBy: Actor.parse(r.created_by),
              expiresAt: r.expires_at === null ? null : new Date(r.expires_at),
              revokedAt: r.revoked_at === null ? null : new Date(r.revoked_at),
            }
          : null;
      });
    },

    tenantAccess(tenantId) {
      return asRole(authDb, 'mycel_auth', async (trx) => {
        const r = await trx
          .selectFrom('tenants as t')
          .leftJoin('site_visibility as v', 'v.tenant_id', 't.id')
          .select(['t.entitlements', 't.status', 'v.visibility'])
          .where('t.id', '=', tenantId)
          .executeTakeFirst();
        return r
          ? {
              entitlements: effectiveEntitlements(r.entitlements),
              status: TenantStatus.parse(r.status),
              visibility: r.visibility ?? 'public',
            }
          : DEFAULT_ACCESS;
      });
    },

    // One statement: the upsert is atomic per (key, window), so two processes on two pools
    // count into the same row and neither can read a stale total.
    loginAttempt(key, { max, windowSeconds }) {
      const windowMs = windowSeconds * 1000;
      const windowStart = new Date(Math.floor(clock.now().getTime() / windowMs) * windowMs);
      return asRole(authDb, 'mycel_auth', async (trx) => {
        const row = await trx
          .insertInto('login_attempts')
          .values({ key, window_start: windowStart, hits: 1 })
          .onConflict((oc) =>
            oc.columns(['key', 'window_start']).doUpdateSet({ hits: sql`login_attempts.hits + 1` })
          )
          .returning('hits')
          .executeTakeFirstOrThrow();
        return row.hits <= max;
      });
    },

    async preferencesOf(operatorId) {
      return (await accountOf(operatorId))?.preferences ?? { ...DEFAULT_OPERATOR_PREFERENCES };
    },

    accountOf,

    async setPreferences(operatorId, preferences) {
      await asRole(authDb, 'mycel_auth', (trx) =>
        trx
          .updateTable('operators')
          .set({
            ui_locale: preferences.uiLocale,
            time_zone: preferences.timeZone,
            date_format: preferences.dateFormat,
          })
          .where('id', '=', operatorId)
          .execute()
      );
    },
  };
}
