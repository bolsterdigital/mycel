// Kysely implementation of the transactional mail intent port, under the tenant's RLS context.

import { sql, type Kysely, type Selectable } from 'kysely';
import {
  Actor,
  EmailSite,
  storedActor,
  type MailArchive,
  type MailArchivesRepository,
  type MailAutomation,
  type MailAutomationsRepository,
  type MailEdition,
  type MailEditionSummary,
  type MailEditionsRepository,
  type MailFollow,
  type MailFollowAnnouncement,
  type MailFollowSkip,
  type MailFollowsRepository,
  type MailImage,
  type MailImageKey,
  type MailImagesRepository,
  type MailSend,
  type MailSendsRepository,
} from '@mycel/core';
import type { Database } from './infra/schema.js';
import { advisoryLock } from './infra/roles.js';

type Trx = Kysely<Database>;

/** Addresses belong to one tenant and survive the page they originally named. */
export function mailArchivesRepository(trx: Trx, tenantId: string): MailArchivesRepository {
  const row = (a: Selectable<Database['mail_archives']>): MailArchive => ({
    list: a.list,
    locale: a.locale,
    slug: a.slug,
    pageId: a.page_id,
  });
  return {
    async site() {
      const site = await trx
        .selectFrom('tenant_directory')
        .select(['slug', 'default_locale', 'locales'])
        .where('id', '=', tenantId)
        .executeTakeFirstOrThrow();
      return { slug: site.slug, defaultLocale: site.default_locale, locales: site.locales };
    },
    async forList(list) {
      return (
        await trx.selectFrom('mail_archives').selectAll().where('list', '=', list).execute()
      ).map(row);
    },
    async forPage(pageId) {
      return (
        await trx.selectFrom('mail_archives').selectAll().where('page_id', '=', pageId).execute()
      ).map(row);
    },
    async bySlug(slug) {
      const found = await trx
        .selectFrom('mail_archives')
        .selectAll()
        .where('slug', '=', slug)
        .executeTakeFirst();
      return found ? row(found) : null;
    },
    async insert(archive) {
      const inserted = await trx
        .insertInto('mail_archives')
        .values({
          tenant_id: tenantId,
          list: archive.list,
          locale: archive.locale,
          slug: archive.slug,
          page_id: archive.pageId,
        })
        .onConflict((conflict) => conflict.doNothing())
        .executeTakeFirst();
      return inserted.numInsertedOrUpdatedRows === 1n;
    },
    async setPage(list, pageId) {
      await trx
        .updateTable('mail_archives')
        .set({ page_id: pageId })
        .where('list', '=', list)
        .execute();
    },
    lock: () => advisoryLock(trx, 'mail-archives', tenantId),
  };
}

/** Images drawn for a mail (0107): `mycel_app` may add and read a row, never change or remove one. */
export function mailImagesRepository(trx: Trx, tenantId: string): MailImagesRepository {
  const image = (r: Selectable<Database['mail_images']>): MailImage => ({
    id: r.id,
    itemId: r.item_id,
    revisionId: r.revision_id,
    locale: r.locale,
    blockId: r.block_id,
    fingerprint: r.fingerprint,
    checksum: r.checksum,
    width: r.width,
    height: r.height,
    alt: r.alt,
    createdAt: new Date(r.created_at),
  });
  const found = (r: Selectable<Database['mail_images']> | undefined) => (r ? image(r) : null);
  return {
    async get(id) {
      return found(
        await trx.selectFrom('mail_images').selectAll().where('id', '=', id).executeTakeFirst()
      );
    },
    async find(key: MailImageKey) {
      return found(
        await trx
          .selectFrom('mail_images')
          .selectAll()
          .where('item_id', '=', key.itemId)
          .where('revision_id', '=', key.revisionId)
          .where('locale', '=', key.locale)
          .where('block_id', '=', key.blockId)
          .where('fingerprint', '=', key.fingerprint)
          .executeTakeFirst()
      );
    },
    async insert(row) {
      const inserted = await trx
        .insertInto('mail_images')
        .values({
          tenant_id: tenantId,
          id: row.id,
          item_id: row.itemId,
          revision_id: row.revisionId,
          locale: row.locale,
          block_id: row.blockId,
          fingerprint: row.fingerprint,
          checksum: row.checksum,
          width: row.width,
          height: row.height,
          alt: row.alt,
          created_at: row.createdAt,
        })
        .onConflict((conflict) => conflict.doNothing())
        .executeTakeFirst();
      return inserted.numInsertedOrUpdatedRows === 1n;
    },
  };
}

/** Intent rows for transactional mail (ADR 019 rule 6); `sendOnce` in the core has the protocol. */
export function mailSendsRepository(trx: Trx, tenantId: string): MailSendsRepository {
  const toMailSend = (row: Selectable<Database['mail_sends']>): MailSend => ({
    key: row.key,
    subscriber: row.subscriber,
    eventId: row.event_id,
    attemptedAt: row.attempted_at ? new Date(row.attempted_at) : null,
    claimedUntil: row.claimed_until ? new Date(row.claimed_until) : null,
    attempts: row.attempts,
    sentAt: row.sent_at ? new Date(row.sent_at) : null,
    abandonedAt: row.abandoned_at ? new Date(row.abandoned_at) : null,
    refusedAt: row.refused_at ? new Date(row.refused_at) : null,
    refusedSince: row.refused_since ? new Date(row.refused_since) : null,
    providerId: row.provider_id,
    lastError: row.last_error,
    correlation: row.correlation,
    outcome: row.outcome,
  });
  return {
    async get(key) {
      const row = await trx
        .selectFrom('mail_sends')
        .selectAll()
        .where('key', '=', key)
        .executeTakeFirst();
      return row ? toMailSend(row) : null;
    },
    // One statement (0013): Postgres serialises the conflict update on the primary key, so of
    // two callers that read the same `attempted_at`, exactly one gets the row back. A brand-new
    // key is the same case: the second insert waits for the first, then finds `attempted_at` set
    // where it expected null.
    async claim(intent, { at, until, expected }) {
      const { rows } = await sql<Selectable<Database['mail_sends']>>`
        insert into mail_sends
          (tenant_id, key, subscriber, event_id, attempted_at, claimed_until, attempts, correlation)
        values (${tenantId}, ${intent.key}, ${intent.subscriber}, ${intent.eventId}, ${at},
                ${until}, 1, ${intent.correlation})
        on conflict (tenant_id, key) do update set
          attempted_at = excluded.attempted_at,
          claimed_until = excluded.claimed_until,
          attempts = mail_sends.attempts + 1,
          refused_at = null,
          correlation = excluded.correlation
        where mail_sends.sent_at is null
          and mail_sends.abandoned_at is null
          and (mail_sends.claimed_until is null or mail_sends.claimed_until <= excluded.attempted_at)
          and mail_sends.attempted_at is not distinct from ${expected}::timestamptz
        returning *`.execute(trx);
      return rows[0] ? toMailSend(rows[0]) : null;
    },
    async sent(key, at, providerId) {
      await trx
        .updateTable('mail_sends')
        .set({ sent_at: at, provider_id: providerId })
        .where('key', '=', key)
        .execute();
    },
    async failed(key, error, at) {
      await trx
        .updateTable('mail_sends')
        .set({ last_error: error.slice(0, 1000), claimed_until: at })
        .where('key', '=', key)
        .execute();
    },
    async refused(key, error, at) {
      await trx
        .updateTable('mail_sends')
        .set({
          last_error: error.slice(0, 1000),
          claimed_until: at,
          refused_at: at,
          refused_since: sql`coalesce(refused_since, ${at}::timestamptz)`,
          attempts: sql`greatest(attempts - 1, 0)`,
        })
        .where('key', '=', key)
        .execute();
    },
    // Rows another call is opening are its own: skipped, not waited for. Materialized, because a
    // subquery in the join may run once per row, and each run would lock `limit` rows more.
    async reopen(limit, at) {
      const { rows } = await sql<Selectable<Database['mail_sends']>>`
        with given_up as materialized (
          select key from mail_sends
          where tenant_id = ${tenantId} and abandoned_at is not null and sent_at is null
          order by abandoned_at limit ${limit} for update skip locked
        )
        update mail_sends m set
          abandoned_at = null,
          attempts = 0,
          refused_since = case when m.refused_at is null then null else ${at}::timestamptz end
        from given_up
        where m.tenant_id = ${tenantId} and m.key = given_up.key
        returning m.*`.execute(trx);
      return rows.map(toMailSend);
    },
    async waiting() {
      const { rows } = await sql<{ n: string; since: Date | null; last_error: string | null }>`
        select count(*) as n, min(refused_since) as since,
          (array_agg(last_error order by refused_at desc))[1] as last_error
        from mail_sends
        where tenant_id = ${tenantId}
          and refused_at is not null and sent_at is null and abandoned_at is null`.execute(trx);
      const row = rows[0]!;
      return {
        count: Number(row.n),
        since: row.since && new Date(row.since),
        lastError: row.last_error,
      };
    },
    async abandon(key, at, unsent = false) {
      await trx
        .updateTable('mail_sends')
        .set({
          abandoned_at: at,
          ...(unsent && {
            refused_at: sql`coalesce(refused_at, ${at}::timestamptz)`,
            refused_since: sql`coalesce(refused_since, ${at}::timestamptz)`,
          }),
        })
        .where('key', '=', key)
        .where('sent_at', 'is', null)
        .where('abandoned_at', 'is', null)
        .execute();
    },
    async siblings(correlation, { since, until }) {
      const rows = await trx
        .selectFrom('mail_sends')
        .selectAll()
        .where('tenant_id', '=', tenantId)
        .where('correlation', '=', correlation)
        .where('attempted_at', '>=', since)
        .where('attempted_at', '<=', until)
        .execute();
      return rows.map(toMailSend);
    },
    async unresolved(now) {
      const rows = await trx
        .selectFrom('mail_sends')
        .selectAll()
        .where('tenant_id', '=', tenantId)
        .where('attempted_at', 'is not', null)
        .where('sent_at', 'is', null)
        .where((eb) => eb.or([eb('claimed_until', 'is', null), eb('claimed_until', '<=', now)]))
        .where((eb) => eb.or([eb('refused_at', 'is', null), eb('abandoned_at', 'is not', null)]))
        .orderBy('attempted_at')
        .execute();
      return rows.map(toMailSend);
    },
    async daily(since, now, zone) {
      // One pass: each row lands on the day of the moment that decided its state. The zone is a
      // bound parameter, never spliced; Postgres refuses a name it does not know.
      const { rows } = await sql<{ day: string; sent: number; unknown: number; abandoned: number }>`
        with decided as (
          select
            case
              when sent_at is not null then 'sent'
              when abandoned_at is not null then 'abandoned'
              else 'unknown'
            end as state,
            coalesce(sent_at, abandoned_at, attempted_at) as at
          from mail_sends
          where tenant_id = ${tenantId}
            and (sent_at is not null or abandoned_at is not null
              or (attempted_at is not null and refused_at is null
                and (claimed_until is null or claimed_until <= ${now})))
        )
        select
          to_char((at at time zone ${zone})::date, 'YYYY-MM-DD') as day,
          count(*) filter (where state = 'sent')::int as sent,
          count(*) filter (where state = 'unknown')::int as unknown,
          count(*) filter (where state = 'abandoned')::int as abandoned
        from decided
        where at >= ${since}
        group by 1
        order by 1
      `.execute(trx);
      return rows;
    },
    async withoutOutcome(providerIds) {
      if (!providerIds.length) return [];
      const { rows } = await sql<{ provider_id: string }>`
        select provider_id from mail_sends
        where tenant_id = ${tenantId} and provider_id = any(${[...providerIds]}::text[])
          and outcome is null`.execute(trx);
      return rows.map((r) => r.provider_id);
    },
    // One conditional statement: of two readings of the same outcome, one gets the row.
    async recordOutcome(providerId, kind, at) {
      const row = await trx
        .updateTable('mail_sends')
        .set({ outcome: kind, outcome_at: at })
        .where('tenant_id', '=', tenantId)
        .where('provider_id', '=', providerId)
        .where('outcome', 'is', null)
        .returningAll()
        .executeTakeFirst();
      return row ? toMailSend(row) : null;
    },
    async attemptedSince(subscriber, since) {
      const row = await trx
        .selectFrom('mail_sends')
        .select(sql<string>`count(*)`.as('n'))
        .where('tenant_id', '=', tenantId)
        .where('subscriber', '=', subscriber)
        .where('attempted_at', '>=', since)
        .executeTakeFirstOrThrow();
      return Number(row.n);
    },
  };
}

/**
 * Editions as they were sent (0070): one row per locale, inserted together. `mycel_app` may
 * move `delivered_through` and `completed_at` and nothing else, so no method here can change
 * what was sent.
 */
export function mailEditionsRepository(trx: Trx, tenantId: string): MailEditionsRepository {
  return {
    async schedule(itemId) {
      const row = await trx
        .selectFrom('mail_edition_schedules')
        .selectAll()
        .where('item_id', '=', itemId)
        .executeTakeFirst();
      return row
        ? {
            id: row.id,
            itemId: row.item_id,
            at: new Date(row.run_at),
            locales: row.locales,
            site: EmailSite.parse(row.site),
            actor: Actor.parse(row.actor),
            failure: row.failure,
          }
        : null;
    },
    async setSchedule(schedule) {
      const values = {
        id: schedule.id,
        run_at: schedule.at,
        locales: schedule.locales,
        site: JSON.stringify(schedule.site),
        actor: JSON.stringify(storedActor(schedule.actor)),
        failure: schedule.failure,
      };
      await trx
        .insertInto('mail_edition_schedules')
        .values({ tenant_id: tenantId, item_id: schedule.itemId, ...values })
        .onConflict((oc) => oc.columns(['tenant_id', 'item_id']).doUpdateSet(values))
        .execute();
    },
    async clearSchedule(itemId) {
      await trx.deleteFrom('mail_edition_schedules').where('item_id', '=', itemId).execute();
    },
    async insert(edition) {
      await trx
        .insertInto('mail_editions')
        .values(
          edition.locales.map((l) => ({
            tenant_id: tenantId,
            id: edition.id,
            locale: l.locale,
            item_id: edition.itemId,
            revision_id: l.revisionId,
            list: edition.list,
            subject: l.subject,
            html: l.html,
            text: l.text,
            recipients: edition.recipients,
            skipped: edition.skipped,
            sent_at: edition.sentAt,
          }))
        )
        .execute();
    },
    exists: async (id) =>
      (await trx
        .selectFrom('mail_editions')
        .select('id')
        .where('id', '=', id)
        .limit(1)
        .executeTakeFirst()) !== undefined,
    async get(id) {
      const rows = await trx
        .selectFrom('mail_editions')
        .selectAll()
        .where('id', '=', id)
        .orderBy('locale')
        .execute();
      const first = rows[0];
      if (!first) return null;
      const edition: MailEdition = {
        id: first.id,
        itemId: first.item_id,
        list: first.list,
        recipients: first.recipients,
        skipped: first.skipped,
        sentAt: new Date(first.sent_at),
        deliveredThrough: first.delivered_through,
        completedAt: first.completed_at ? new Date(first.completed_at) : null,
        locales: rows.map((r) => ({
          locale: r.locale,
          revisionId: r.revision_id,
          subject: r.subject,
          html: r.html,
          text: r.text,
        })),
      };
      return edition;
    },
    async forItem(itemId) {
      // Index `mail_editions_item`; the mail itself stays in the table.
      const rows = await trx
        .selectFrom('mail_editions')
        .select([
          'id',
          'list',
          'recipients',
          'skipped',
          'sent_at',
          'completed_at',
          'locale',
          'subject',
        ])
        .where('item_id', '=', itemId)
        .orderBy('sent_at', 'desc')
        .orderBy('id', 'desc')
        .orderBy('locale')
        .execute();
      const editions = new Map<string, MailEditionSummary>();
      for (const r of rows) {
        const known = editions.get(r.id);
        if (known) known.locales.push({ locale: r.locale, subject: r.subject });
        else
          editions.set(r.id, {
            id: r.id,
            itemId,
            list: r.list,
            recipients: r.recipients,
            skipped: r.skipped,
            sentAt: new Date(r.sent_at),
            completedAt: r.completed_at ? new Date(r.completed_at) : null,
            locales: [{ locale: r.locale, subject: r.subject }],
          });
      }
      return [...editions.values()];
    },
    async previous(list, locale, excludeItemId) {
      const row = await trx
        .selectFrom('mail_editions as e')
        .innerJoin('content_items as i', 'i.id', 'e.item_id')
        .select(['e.item_id as itemId', 'e.revision_id as revisionId'])
        .where('i.profile', '=', 'edition')
        .where('e.list', '=', list)
        .where('e.locale', '=', locale)
        .where('e.item_id', '!=', excludeItemId)
        .orderBy('e.sent_at', 'desc')
        .orderBy('e.id', 'desc')
        .limit(1)
        .executeTakeFirst();
      return row ?? null;
    },
    async advance(id, supporterId) {
      await trx
        .updateTable('mail_editions')
        .set({ delivered_through: supporterId })
        .where('id', '=', id)
        .execute();
    },
    async complete(id, at) {
      await trx
        .updateTable('mail_editions')
        .set({ completed_at: at })
        .where('id', '=', id)
        .where('completed_at', 'is', null)
        .execute();
    },
  };
}

/**
 * Welcome series (0082): one per list, steps replaced whole on save, one run per person. `start`
 * and `advance` are single conditional statements, so two workers on one event or one job
 * agree on who goes first.
 */
export function mailAutomationsRepository(trx: Trx, tenantId: string): MailAutomationsRepository {
  const load = async (
    rows: Selectable<Database['mail_automations']>[]
  ): Promise<MailAutomation[]> => {
    if (!rows.length) return [];
    const steps = await trx
      .selectFrom('mail_automation_steps')
      .selectAll()
      .where(
        'automation_id',
        'in',
        rows.map((r) => r.id)
      )
      .orderBy('position')
      .execute();
    return rows.map((r) => ({
      id: r.id,
      list: r.list,
      enabled: r.enabled,
      createdAt: new Date(r.created_at),
      updatedAt: new Date(r.updated_at),
      steps: steps
        .filter((s) => s.automation_id === r.id)
        .map((s) => ({ itemId: s.item_id, delayDays: s.delay_days })),
    }));
  };
  const one = async (column: 'id' | 'list', value: string) =>
    (
      await load(
        await trx.selectFrom('mail_automations').selectAll().where(column, '=', value).execute()
      )
    )[0] ?? null;
  return {
    list: async () =>
      load(await trx.selectFrom('mail_automations').selectAll().orderBy('list').execute()),
    get: (id) => one('id', id),
    forList: (list) => one('list', list),
    async save(a) {
      await trx
        .insertInto('mail_automations')
        .values({
          tenant_id: tenantId,
          id: a.id,
          list: a.list,
          enabled: a.enabled,
          created_at: a.createdAt,
          updated_at: a.updatedAt,
        })
        .onConflict((oc) =>
          oc
            .columns(['tenant_id', 'id'])
            .doUpdateSet({ enabled: a.enabled, updated_at: a.updatedAt })
        )
        .execute();
      await trx.deleteFrom('mail_automation_steps').where('automation_id', '=', a.id).execute();
      if (a.steps.length)
        await trx
          .insertInto('mail_automation_steps')
          .values(
            a.steps.map((step, position) => ({
              tenant_id: tenantId,
              automation_id: a.id,
              position,
              item_id: step.itemId,
              delay_days: step.delayDays,
            }))
          )
          .execute();
    },
    async start(automationId, supporterId, at) {
      const rows = await trx
        .insertInto('mail_automation_runs')
        .values({
          tenant_id: tenantId,
          automation_id: automationId,
          supporter_id: supporterId,
          started_at: at,
        })
        .onConflict((oc) => oc.doNothing())
        .returning('supporter_id')
        .execute();
      return rows.length === 1;
    },
    async run(automationId, supporterId) {
      const row = await trx
        .selectFrom('mail_automation_runs')
        .selectAll()
        .where('automation_id', '=', automationId)
        .where('supporter_id', '=', supporterId)
        .executeTakeFirst();
      return row
        ? {
            automationId: row.automation_id,
            supporterId: row.supporter_id,
            startedAt: new Date(row.started_at),
            through: row.through,
          }
        : null;
    },
    async advance(automationId, supporterId, through) {
      const result = await trx
        .updateTable('mail_automation_runs')
        .set({ through })
        .where('automation_id', '=', automationId)
        .where('supporter_id', '=', supporterId)
        .where('through', '<', through)
        .executeTakeFirst();
      return Number(result.numUpdatedRows) === 1;
    },
    async reach(automationId) {
      const { rows } = await sql<{ started: string; reached: number[] | null }>`
        select count(*)::text as started,
               (select array_agg(n order by p) from (
                  select s.position as p,
                         count(r.supporter_id) filter (where r.through >= s.position)::int as n
                  from mail_automation_steps s
                  left join mail_automation_runs r on r.automation_id = s.automation_id
                  where s.automation_id = ${automationId}
                  group by s.position) x) as reached
        from mail_automation_runs where automation_id = ${automationId}`.execute(trx);
      const row = rows[0];
      return { started: Number(row?.started ?? 0), reached: row?.reached ?? [] };
    },
  };
}

/** Following a section by mail (0097): one follow per section, one announcement per article. */
export function mailFollowsRepository(trx: Trx, tenantId: string): MailFollowsRepository {
  const toFollow = (r: Selectable<Database['mail_follows']>): MailFollow => ({
    sectionId: r.section_id,
    formId: r.form_id,
    enabled: r.enabled,
    enabledSince: r.enabled_since ? new Date(r.enabled_since) : null,
    updatedAt: new Date(r.updated_at),
  });
  const toAnnouncement = (
    r: Selectable<Database['mail_follow_announcements']>
  ): MailFollowAnnouncement => ({
    itemId: r.item_id,
    sectionId: r.section_id,
    editionId: r.edition_id,
    skipped: r.skipped as MailFollowSkip | null,
    announcedAt: new Date(r.announced_at),
  });
  return {
    list: async () =>
      (await trx.selectFrom('mail_follows').selectAll().orderBy('section_id').execute()).map(
        toFollow
      ),
    async get(sectionId) {
      const row = await trx
        .selectFrom('mail_follows')
        .selectAll()
        .where('section_id', '=', sectionId)
        .executeTakeFirst();
      return row ? toFollow(row) : null;
    },
    async save(f) {
      await trx
        .insertInto('mail_follows')
        .values({
          tenant_id: tenantId,
          section_id: f.sectionId,
          form_id: f.formId,
          enabled: f.enabled,
          enabled_since: f.enabledSince,
          updated_at: f.updatedAt,
        })
        .onConflict((oc) =>
          oc.columns(['tenant_id', 'section_id']).doUpdateSet({
            form_id: f.formId,
            enabled: f.enabled,
            enabled_since: f.enabledSince,
            updated_at: f.updatedAt,
          })
        )
        .execute();
    },
    async announce(a) {
      const inserted = await trx
        .insertInto('mail_follow_announcements')
        .values({
          tenant_id: tenantId,
          item_id: a.itemId,
          section_id: a.sectionId,
          edition_id: a.editionId,
          skipped: a.skipped,
          announced_at: a.announcedAt,
        })
        .onConflict((oc) => oc.columns(['tenant_id', 'item_id']).doNothing())
        .returning('item_id')
        .executeTakeFirst();
      return !!inserted;
    },
    async latest(sectionId) {
      const row = await trx
        .selectFrom('mail_follow_announcements')
        .selectAll()
        .where('section_id', '=', sectionId)
        .orderBy('announced_at', 'desc')
        .limit(1)
        .executeTakeFirst();
      return row ? toAnnouncement(row) : null;
    },
  };
}
