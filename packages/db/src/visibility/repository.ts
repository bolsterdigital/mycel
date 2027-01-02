// A site's visibility and its view passes over Postgres (0117, 0137, ADR 047), in the tenant's
// transaction under RLS. Redeeming a code is one conditional update, so of two requests with the
// same code one finds the row. The two lookups that run before a tenant context exists are not
// here: `createSiteDirectory` and `tenantAccess` join the setting to what they already read.

import type { Kysely } from 'kysely';
import type { SitePassRepository, SiteVisibilityRepository } from '@mycel/core';
import type { Database } from '../infra/schema.js';

export function siteVisibilityRepository(
  trx: Kysely<Database>,
  tenantId: string
): SiteVisibilityRepository {
  return {
    async get() {
      const r = await trx.selectFrom('site_visibility').select('visibility').executeTakeFirst();
      return r?.visibility ?? 'public';
    },
    async set(visibility, at) {
      await trx
        .insertInto('site_visibility')
        .values({ tenant_id: tenantId, visibility, updated_at: at })
        .onConflict((oc) => oc.column('tenant_id').doUpdateSet({ visibility, updated_at: at }))
        .execute();
    },
  };
}

export function sitePassRepository(trx: Kysely<Database>, tenantId: string): SitePassRepository {
  return {
    async insert(p) {
      await trx
        .insertInto('site_passes')
        .values({
          id: p.id,
          tenant_id: tenantId,
          operator_id: p.operatorId,
          state_hash: p.stateHash,
          code_hash: p.codeHash,
          token_hash: null,
          created_at: p.createdAt,
          expires_at: p.expiresAt,
        })
        .execute();
    },
    async prune(operatorId, keep) {
      await trx
        .deleteFrom('site_passes')
        .where('operator_id', '=', operatorId)
        .where('id', 'not in', (eb) =>
          eb
            .selectFrom('site_passes')
            .select('id')
            .where('operator_id', '=', operatorId)
            .orderBy('created_at', 'desc')
            .orderBy('id', 'desc')
            .limit(keep)
        )
        .execute();
    },
    async redeem({ codeHash, stateHash }, { tokenHash, at, expiresAt }) {
      const r = await trx
        .updateTable('site_passes')
        .set({ token_hash: tokenHash, expires_at: expiresAt })
        .where('code_hash', '=', codeHash)
        .where('state_hash', '=', stateHash)
        .where('token_hash', 'is', null)
        .where('expires_at', '>', at)
        .executeTakeFirst();
      return r.numUpdatedRows > 0n;
    },
    async standing(tokenHash, at) {
      const r = await trx
        .selectFrom('site_passes')
        .select('bar_hidden')
        .where('token_hash', '=', tokenHash)
        .where('expires_at', '>', at)
        .executeTakeFirst();
      return r ? { barHidden: r.bar_hidden } : null;
    },
    async setBarHidden(tokenHash, barHidden, at) {
      await trx
        .updateTable('site_passes')
        .set({ bar_hidden: barHidden })
        .where('token_hash', '=', tokenHash)
        .where('expires_at', '>', at)
        .execute();
    },
  };
}
