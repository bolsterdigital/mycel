// Kysely implementations of the form and submission ports. Each takes the transaction handle that
// `withTenant` opened, so every query runs under the tenant's RLS context. Rows carry tenant_id
// explicitly on insert; the policy's WITH CHECK rejects any mismatch.

import { sql, type Selectable, type Kysely } from 'kysely';
import {
  FormMailSettings,
  FormFeedState,
  EMPTY_FORM_MAIL,
  parseFormDefinition,
  type FormRepository,
  type SubmissionRepository,
  storedActorJson,
} from '@mycel/core';
import type { Database } from './infra/schema.js';

type Trx = Kysely<Database>;

export function formRepository(trx: Trx, tenantId: string): FormRepository {
  return {
    async lock(id) {
      const row = await trx
        .selectFrom('forms')
        .select('definition')
        .where('id', '=', id)
        .forUpdate()
        .executeTakeFirst();
      return row ? parseFormDefinition(row.definition) : null;
    },
    async list() {
      const rows = await trx
        .selectFrom('forms')
        .select(['definition', 'updated_at'])
        .orderBy('id')
        .execute();
      return rows.map((row) => ({
        ...parseFormDefinition(row.definition),
        updatedAt: row.updated_at,
      }));
    },
    async save(base, value) {
      // Compare against the canonical legacy parse while the row is locked, not raw JSON order.
      const row = await trx
        .selectFrom('forms')
        .select('definition')
        .where('id', '=', base.id)
        .forUpdate()
        .executeTakeFirst();
      if (!row || JSON.stringify(parseFormDefinition(row.definition)) !== JSON.stringify(base))
        return false;
      await trx
        .updateTable('forms')
        .set({ definition: JSON.stringify(value), updated_at: sql<Date>`statement_timestamp()` })
        .where('id', '=', base.id)
        .execute();
      return true;
    },
    async findById(id) {
      const row = await trx
        .selectFrom('forms')
        .select('definition')
        .where('id', '=', id)
        .executeTakeFirst();
      return row ? parseFormDefinition(row.definition) : null;
    },
    async insert(form) {
      await trx
        .insertInto('forms')
        .values({
          id: form.id,
          tenant_id: tenantId,
          definition: JSON.stringify(parseFormDefinition(form)),
        })
        .execute();
    },
  };
}

function readSubmission(row: Selectable<Database['form_submissions']>) {
  return {
    id: row.id,
    formId: row.form_id,
    values: row.values,
    locale: row.locale,
    pageUrl: row.page_url,
    ipHash: row.ip_hash,
    createdAt: new Date(row.created_at),
    confirmedAt: row.confirmed_at ? new Date(row.confirmed_at) : null,
    participationConfirmedAt: row.participation_confirmed_at
      ? new Date(row.participation_confirmed_at)
      : null,
    list: row.list,
    consentTextVersion: row.consent_text_version,
    evaluation: row.evaluation,
    nameConsent: row.name_consent,
  };
}

export function submissionRepository(trx: Trx, tenantId: string): SubmissionRepository {
  return {
    async page({ formId, status, from, until, q }, { after, limit }) {
      let query = trx.selectFrom('form_submissions').where('form_id', '=', formId);
      if (from) query = query.where('created_at', '>=', new Date(from));
      if (until) query = query.where('created_at', '<', new Date(until));
      if (status)
        query = query.where(
          sql<boolean>`(confirmed_at is not null or participation_confirmed_at is not null) = ${status === 'confirmed'}`
        );
      if (q)
        query = query.where(sql<boolean>`starts_with(lower(values ->> coalesce(
        jsonb_path_query_first(evaluation, '$.definition.fields[*] ? (@.type == "email")')->>'name', 'email')), lower(${q}))`);
      const count = await query
        .select((eb) => eb.fn.countAll().as('total'))
        .executeTakeFirstOrThrow();
      if (after)
        query = query.where((eb) =>
          eb.or([
            eb('created_at', '<', new Date(after.createdAt)),
            eb.and([eb('created_at', '=', new Date(after.createdAt)), eb('id', '>', after.id)]),
          ])
        );
      const rows = await query
        .selectAll()
        .orderBy('created_at', 'desc')
        .orderBy('id')
        .limit(limit)
        .execute();
      return { rows: rows.map(readSubmission), total: Number(count.total) };
    },
    async insert(s) {
      await trx
        .insertInto('form_submissions')
        .values({
          id: s.id,
          tenant_id: tenantId,
          form_id: s.formId,
          values: JSON.stringify(s.values),
          locale: s.locale,
          page_url: s.pageUrl,
          ip_hash: s.ipHash,
          created_at: s.createdAt,
          confirmed_at: s.confirmedAt,
          participation_confirmed_at: s.participationConfirmedAt ?? null,
          list: s.list,
          consent_text_version: s.consentTextVersion,
          evaluation: s.evaluation ? JSON.stringify(s.evaluation) : null,
          name_consent: s.nameConsent ? JSON.stringify(s.nameConsent) : null,
        })
        .execute();
    },
    async findById(id) {
      const row = await trx
        .selectFrom('form_submissions')
        .selectAll()
        .where('id', '=', id)
        .executeTakeFirst();
      if (!row) return null;
      return readSubmission(row);
    },
    async findByFeedBusinessId(id) {
      const row = await trx
        .selectFrom('form_submissions')
        .select('id')
        .where(
          sql<boolean>`evaluation->'feedActions' @> ${JSON.stringify([{ businessId: id }])}::jsonb`
        )
        .executeTakeFirst();
      return row ? submissionRepository(trx, tenantId).findById(row.id) : null;
    },
    async confirm(id, at) {
      // One conditional update: the first click sets it, every later click matches no row.
      const row = await trx
        .updateTable('form_submissions')
        .set({ confirmed_at: at })
        .where('id', '=', id)
        .where('confirmed_at', 'is', null)
        .returning('id')
        .executeTakeFirst();
      return row !== undefined;
    },
    async confirmParticipation(id, at) {
      // The same conditional update on the signature's own column (0052).
      const row = await trx
        .updateTable('form_submissions')
        .set({ participation_confirmed_at: at })
        .where('id', '=', id)
        .where('participation_confirmed_at', 'is', null)
        .returning('id')
        .executeTakeFirst();
      return row !== undefined;
    },
    async withdrawNameConsent(id) {
      const row = await trx
        .updateTable('form_submissions')
        .set({ name_consent: null })
        .where('id', '=', id)
        .where('name_consent', 'is not', null)
        .returning('id')
        .executeTakeFirst();
      return row !== undefined;
    },
  };
}

export function formMailRepository(
  trx: Trx,
  tenantId: string
): import('@mycel/core').FormMailRepository {
  return {
    async get() {
      const row = await trx
        .selectFrom('form_mail_settings')
        .selectAll()
        .where('tenant_id', '=', tenantId)
        .executeTakeFirst();
      return row
        ? { version: row.version, value: FormMailSettings.parse(row.value) }
        : structuredClone(EMPTY_FORM_MAIL);
    },
    async save(baseVersion, value) {
      const change = { version: baseVersion + 1, value: JSON.stringify(value) };
      const row =
        baseVersion === 0
          ? await trx
              .insertInto('form_mail_settings')
              .values({ tenant_id: tenantId, ...change })
              .onConflict((oc) => oc.column('tenant_id').doNothing())
              .returning('version')
              .executeTakeFirst()
          : await trx
              .updateTable('form_mail_settings')
              .set(change)
              .where('tenant_id', '=', tenantId)
              .where('version', '=', baseVersion)
              .returning('version')
              .executeTakeFirst();
      return row ? { version: row.version, value } : null;
    },
    async reserveBudget(month, count, max) {
      if (count > max) return false;
      const row = await trx
        .insertInto('form_mail_budget')
        .values({ tenant_id: tenantId, month, used: count })
        .onConflict((oc) =>
          oc
            .column('tenant_id')
            .doUpdateSet({
              month,
              used: sql`case when form_mail_budget.month = ${month} then form_mail_budget.used + ${count} else ${count} end`,
            })
            .where(
              sql<boolean>`form_mail_budget.month <> ${month} or form_mail_budget.used + ${count} <= ${max}`
            )
        )
        .returning('used')
        .executeTakeFirst();
      return !!row;
    },
  };
}

export function formFeedRepository(
  trx: Trx,
  tenantId: string
): import('@mycel/core').FormFeedRepository {
  return {
    async get() {
      const row = await trx
        .selectFrom('form_feed_settings')
        .selectAll()
        .where('tenant_id', '=', tenantId)
        .executeTakeFirst();
      return row
        ? FormFeedState.parse({ version: row.version, value: row.value, actor: row.actor })
        : { version: 0, value: { feeds: [] }, actor: null };
    },
    async save(baseVersion, value, actor) {
      const change = {
        version: baseVersion + 1,
        value: JSON.stringify(value),
        actor: JSON.stringify(storedActorJson(actor)),
      };
      const row =
        baseVersion === 0
          ? await trx
              .insertInto('form_feed_settings')
              .values({ tenant_id: tenantId, ...change })
              .onConflict((oc) => oc.column('tenant_id').doNothing())
              .returning('version')
              .executeTakeFirst()
          : await trx
              .updateTable('form_feed_settings')
              .set(change)
              .where('tenant_id', '=', tenantId)
              .where('version', '=', baseVersion)
              .returning('version')
              .executeTakeFirst();
      return row ? { version: row.version, value, actor } : null;
    },
  };
}
