// The one row of `site_starter` (0119, 0123) over Postgres, in the tenant's transaction under RLS.
// Asking and settling are conditional writes, so of two requests at the same moment one puts the
// site in the queue, and of two runs that finish the same wait one finds the row. A first step gets
// its moment in one statement in which the moment that is there wins, so of two readers that find
// the same step the later one changes nothing.

import { sql, type Kysely } from 'kysely';
import {
  FirstStep,
  STARTER_SENDER,
  type FirstStepMoments,
  type StarterExample,
  type StarterRepository,
} from '@mycel/core';
import type { Database } from '../infra/schema.js';

/** The actor of a revision the starter sent, as `content_revisions.actor` holds it. */
const SENDER = { kind: 'system', job: STARTER_SENDER };

/** A step this version does not know (kept by a newer one) is no step here. */
const momentsOf = (steps: Record<string, string>): FirstStepMoments =>
  Object.fromEntries(
    FirstStep.options.flatMap((step) => (steps[step] ? [[step, new Date(steps[step])]] : []))
  );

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
            steps: momentsOf(r.steps),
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
      const r = await trx
        .insertInto('site_starter')
        .values({ tenant_id: tenantId, ...asked })
        .onConflict((oc) =>
          oc.column('tenant_id').doUpdateSet(asked).where('site_starter.state', '=', 'failed')
        )
        .executeTakeFirst();
      return (r.numInsertedOrUpdatedRows ?? 0n) > 0n;
    },
    async settle(state, at) {
      const r = await trx
        .updateTable('site_starter')
        .set({ state, settled_at: at })
        .where('state', '=', 'queued')
        .executeTakeFirst();
      return r.numUpdatedRows > 0n;
    },
    async examples() {
      // The date comes first: it leaves a handful of items to look into, however large the site.
      const { rows } = await sql<StarterExample>`
        select i.id, i.type, i.slug, i.title, i.default_locale as "defaultLocale"
        from site_starter s
        join content_items i on i.tenant_id = s.tenant_id and i.created_at <= s.settled_at
        where i.deleted_at is null
          and not exists (
            select 1 from content_revisions r
            where r.tenant_id = i.tenant_id and r.item_id = i.id
              and not (r.actor @> ${JSON.stringify(SENDER)}::jsonb)
          )
          and not exists (
            select 1 from mail_archives a where a.tenant_id = i.tenant_id and a.page_id = i.id
          )
        order by i.created_at, i.id`.execute(trx);
      return rows;
    },
    async keepSteps(steps, at) {
      const found = JSON.stringify(Object.fromEntries(steps.map((step) => [step, at])));
      const { rows } = await sql<{ steps: Record<string, string> }>`
        update site_starter set steps = ${found}::jsonb || steps
        where state = 'placed' returning steps`.execute(trx);
      return momentsOf(rows[0]?.steps ?? {});
    },
    async stepsHidden(operatorId) {
      const r = await trx
        .selectFrom('tenant_memberships')
        .select('first_steps_hidden')
        .where('operator_id', '=', operatorId)
        .executeTakeFirst();
      return r?.first_steps_hidden ?? null;
    },
    async hideSteps(operatorId, hidden) {
      const r = await trx
        .updateTable('tenant_memberships')
        .set({ first_steps_hidden: hidden })
        .where('operator_id', '=', operatorId)
        .executeTakeFirst();
      return r.numUpdatedRows > 0n;
    },
  };
}
