// The one row of `site_starter` (0119, 0123, 0129) over Postgres, in the tenant's transaction under RLS.
// Asking and settling are conditional writes, so of two requests at the same moment one puts the
// site in the queue, and of two runs that finish the same wait one finds the row. A first step gets
// its moment in one statement in which the moment that is there wins, so of two readers that find
// the same step the later one changes nothing. A site that a key of the hoster filled has no row
// until such a moment: until then its record follows from who sent its first page.

import { sql, type Kysely } from 'kysely';
import {
  FirstStep,
  HOSTER,
  STARTER_SENDER,
  type FirstStepMoments,
  type StarterExample,
  type StarterRecord,
  type StarterRepository,
} from '@mycel/core';
import type { Database } from '../infra/schema.js';

/** The actor of a revision the starter sent, as `content_revisions.actor` holds it. */
const SENDER = { kind: 'system', job: STARTER_SENDER };

/** Who a key the hoster issued is made by, as `api_keys.created_by` holds it. */
const HOSTER_KEY = sql`k.created_by @> ${JSON.stringify(HOSTER)}::jsonb`;

/** Whether a key of the hoster sent revision `r`, by itself or as an agent. */
const SENT_BY_HOSTER = sql`exists (
  select 1 from api_keys k
  where k.tenant_id = r.tenant_id and k.id::text = r.actor->>'keyId' and ${HOSTER_KEY}
)`;

/** A step this version does not know (kept by a newer one) is no step here. */
const momentsOf = (steps: Record<string, string>): FirstStepMoments =>
  Object.fromEntries(
    FirstStep.options.flatMap((step) => (steps[step] ? [[step, new Date(steps[step])]] : []))
  );

export function starterRepository(trx: Kysely<Database>, tenantId: string): StarterRepository {
  /** The site as its first page tells it: null unless a key of the hoster sent that page. */
  const filledByHoster = async (): Promise<StarterRecord | null> => {
    // Nearly every site has no such key, and then nothing of its content is read.
    const { rows } = await sql<{ at: Date; locale: string }>`
      with first_item as (
        select i.tenant_id, i.id, i.created_at, i.default_locale from content_items i
        where exists (select 1 from api_keys k where k.tenant_id = i.tenant_id and ${HOSTER_KEY})
          and not exists (
            select 1 from mail_archives a where a.tenant_id = i.tenant_id and a.page_id = i.id
          )
        order by i.created_at, i.id limit 1
      )
      select f.created_at as at, f.default_locale as locale
      from first_item f
      cross join lateral (
        select c.tenant_id, c.actor from content_revisions c
        where c.tenant_id = f.tenant_id and c.item_id = f.id order by c.id limit 1
      ) r
      where ${SENT_BY_HOSTER}`.execute(trx);
    const [first] = rows;
    if (!first) return null;
    const { at, locale } = first;
    return {
      ...{ pack: 'hoster', locale, topic: null, state: 'placed', steps: {} },
      ...{ requestedAt: at, settledAt: at },
    };
  };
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
        : filledByHoster();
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
      // A site without such a time, which is nearly every one, reads none of its content.
      const { rows } = await sql<StarterExample>`
        with filled as (
          select '-infinity'::timestamptz as since, s.settled_at as until from site_starter s
          where s.tenant_id = ${tenantId} and s.settled_at is not null
          union all
          select k.created_at, k.expires_at from api_keys k
          where k.tenant_id = ${tenantId} and ${HOSTER_KEY}
        )
        select i.id, i.type, i.slug, i.title, i.default_locale as "defaultLocale"
        from content_items i
        where i.deleted_at is null
          and exists (select 1 from filled)
          and not exists (select 1 from site_starter s where s.state = 'queued')
          and exists (select 1 from filled f where i.created_at between f.since and f.until)
          and not exists (
            select 1 from content_revisions r
            where r.tenant_id = i.tenant_id and r.item_id = i.id
              and not (r.actor @> ${JSON.stringify(SENDER)}::jsonb)
              and not ${SENT_BY_HOSTER}
          )
          and not exists (
            select 1 from mail_archives a where a.tenant_id = i.tenant_id and a.page_id = i.id
          )
        order by i.created_at, i.id`.execute(trx);
      return rows;
    },
    async keepSteps(steps, at) {
      const found = JSON.stringify(Object.fromEntries(steps.map((step) => [step, at])));
      const keep = async () =>
        (
          await sql<{ steps: Record<string, string> }>`
            update site_starter set steps = ${found}::jsonb || steps
            where state = 'placed' returning steps`.execute(trx)
        ).rows[0];
      let kept = await keep();
      const filled = kept ? null : await this.get();
      if (filled?.pack === 'hoster') {
        const { pack, locale, topic, state, requestedAt, settledAt } = filled;
        await trx
          .insertInto('site_starter')
          .values({
            ...{ tenant_id: tenantId, pack, locale, topic, state },
            ...{ requested_at: requestedAt, settled_at: settledAt },
          })
          .onConflict((oc) => oc.column('tenant_id').doNothing())
          .execute();
        kept = await keep();
      }
      return momentsOf(kept?.steps ?? {});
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
