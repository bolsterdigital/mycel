// The one row of `site_starter` (0119) over Postgres, in the tenant's transaction under RLS.
// Settling is a conditional update, so of two runs that finish the same wait one finds the row.

import type { Kysely } from 'kysely';
import type { StarterRepository } from '@mycel/core';
import type { Database } from '../infra/schema.js';

export function starterRepository(trx: Kysely<Database>, tenantId: string): StarterRepository {
  return {
    async get() {
      const r = await trx.selectFrom('site_starter').selectAll().executeTakeFirst();
      return r
        ? {
            pack: r.pack,
            locale: r.locale,
            topic: r.topic,
            state: r.state,
            requestedAt: r.requested_at,
            settledAt: r.settled_at,
          }
        : null;
    },
    async request({ pack, locale, topic }, at) {
      const asked = {
        pack,
        locale,
        topic,
        state: 'queued' as const,
        requested_at: at,
        settled_at: null,
      };
      await trx
        .insertInto('site_starter')
        .values({ tenant_id: tenantId, ...asked })
        .onConflict((oc) => oc.column('tenant_id').doUpdateSet(asked))
        .execute();
    },
    async settle(state, at) {
      const r = await trx
        .updateTable('site_starter')
        .set({ state, settled_at: at })
        .where('state', '=', 'queued')
        .executeTakeFirst();
      return r.numUpdatedRows > 0n;
    },
  };
}
