// Tenant-owned assistance state. The advisory lock covers quota counting plus insert in one
// transaction; counting before insert without it would admit concurrent requests past the cap.

import { sql, type Kysely, type Selectable } from 'kysely';
import type {
  AssistRepository,
  AssistSettings,
  AssistSuggestion,
  SuggestionTarget,
} from '@mycel/core';
import type { Timestamp, Database } from './infra/schema.js';
import { advisoryLock } from './infra/roles.js';

/** The rows of assistance, part of the schema in infra/schema.ts. */
export interface AssistTables {
  assist_settings: {
    tenant_id: string;
    enabled: boolean;
    allow_restricted: boolean;
    consented_provider: string | null;
    consented_by: string | null;
    consented_at: Timestamp | null;
    vision_provider: string | null;
    vision_consented_by: string | null;
    vision_consented_at: Timestamp | null;
  };
  assist_suggestions: {
    id: string;
    tenant_id: string;
    item_id: string | null;
    base_revision_id: string | null;
    person_id: string | null;
    task: 'alt' | 'translate' | 'lead' | 'headline' | 'section' | 'framing';
    block_id: string;
    source_block_ids: string[];
    locale: string;
    status: 'pending' | 'ready' | 'failed' | 'accepted' | 'dismissed';
    value: string | null;
    failure: 'unavailable' | 'timeout' | 'rejected' | 'invalid-output' | null;
    provider: string;
    requested_by: string | null;
    model: string | null;
    created_at: Timestamp;
    updated_at: Timestamp;
  };
  assist_usage: {
    tenant_id: string;
    month: string;
    count: number;
  };
}

const empty: AssistSettings = {
  enabled: false,
  allowRestricted: false,
  consentedProvider: null,
  consentedBy: null,
  consentedAt: null,
  vision: null,
};
type Row = Selectable<Database['assist_suggestions']>;
const date = (value: Date | string) => new Date(value);
/** The check `assist_suggestions_target` keeps exactly one of the two. */
const target = (r: Row): SuggestionTarget =>
  r.person_id === null
    ? { itemId: r.item_id!, baseRevisionId: r.base_revision_id!, personId: null }
    : { itemId: null, baseRevisionId: null, personId: r.person_id };
const suggestion = (r: Row): AssistSuggestion => ({
  id: r.id,
  ...target(r),
  task: r.task,
  blockId: r.block_id,
  sourceBlockIds: r.source_block_ids,
  locale: r.locale,
  status: r.status,
  value: r.value,
  failure: r.failure,
  provider: r.provider,
  requestedBy: r.requested_by,
  model: r.model,
  createdAt: date(r.created_at),
  updatedAt: date(r.updated_at),
});

export function assistRepository(trx: Kysely<Database>, tenantId: string): AssistRepository {
  return {
    async settings() {
      const r = await trx
        .selectFrom('assist_settings')
        .selectAll()
        .where('tenant_id', '=', tenantId)
        .executeTakeFirst();
      return r
        ? {
            enabled: r.enabled,
            allowRestricted: r.allow_restricted,
            consentedProvider: r.consented_provider,
            consentedBy: r.consented_by,
            consentedAt: r.consented_at ? date(r.consented_at) : null,
            vision:
              r.vision_provider !== null && r.vision_consented_at !== null
                ? {
                    provider: r.vision_provider,
                    by: r.vision_consented_by,
                    at: date(r.vision_consented_at),
                  }
                : null,
          }
        : { ...empty };
    },
    async saveSettings(s) {
      await trx
        .insertInto('assist_settings')
        .values({
          tenant_id: tenantId,
          enabled: s.enabled,
          allow_restricted: s.allowRestricted,
          consented_provider: s.consentedProvider,
          consented_by: s.consentedBy,
          consented_at: s.consentedAt,
        })
        .onConflict((oc) =>
          oc.column('tenant_id').doUpdateSet({
            enabled: s.enabled,
            allow_restricted: s.allowRestricted,
            consented_provider: s.consentedProvider,
            consented_by: s.consentedBy,
            consented_at: s.consentedAt,
          })
        )
        .execute();
    },
    async saveVisionConsent(consent) {
      const columns = {
        vision_provider: consent?.provider ?? null,
        vision_consented_by: consent?.by ?? null,
        vision_consented_at: consent?.at ?? null,
      };
      await trx
        .insertInto('assist_settings')
        .values({ tenant_id: tenantId, enabled: false, allow_restricted: false, ...columns })
        .onConflict((oc) => oc.column('tenant_id').doUpdateSet(columns))
        .execute();
    },
    async lockQuota() {
      await advisoryLock(trx, 'assist', tenantId);
    },
    async countSince(since) {
      const month = since.toISOString().slice(0, 7) + '-01';
      const row = await trx
        .selectFrom('assist_usage')
        .select('count')
        .where('tenant_id', '=', tenantId)
        .where('month', '=', month)
        .executeTakeFirst();
      return row?.count ?? 0;
    },
    async pendingCount(since) {
      const row = await trx
        .selectFrom('assist_suggestions')
        .select(sql<string>`count(*)`.as('n'))
        .where('tenant_id', '=', tenantId)
        .where('status', '=', 'pending')
        .where('created_at', '>=', since)
        .executeTakeFirstOrThrow();
      return Number(row.n);
    },
    async countByOperatorSince(operatorId, since) {
      const row = await trx
        .selectFrom('assist_suggestions')
        .select(sql<string>`count(*)`.as('n'))
        .where('tenant_id', '=', tenantId)
        .where('requested_by', '=', operatorId)
        .where('created_at', '>=', since)
        .executeTakeFirstOrThrow();
      return Number(row.n);
    },
    async insert(s) {
      await trx
        .insertInto('assist_suggestions')
        .values({
          id: s.id,
          tenant_id: tenantId,
          item_id: s.itemId,
          base_revision_id: s.baseRevisionId,
          person_id: s.personId,
          task: s.task,
          block_id: s.blockId,
          source_block_ids: s.sourceBlockIds,
          locale: s.locale,
          status: s.status,
          value: s.value,
          failure: s.failure,
          provider: s.provider,
          requested_by: s.requestedBy,
          model: s.model,
          created_at: s.createdAt,
          updated_at: s.updatedAt,
        })
        .execute();
      const month = s.createdAt.toISOString().slice(0, 7) + '-01';
      await trx
        .insertInto('assist_usage')
        .values({ tenant_id: tenantId, month, count: 1 })
        .onConflict((oc) =>
          oc.columns(['tenant_id', 'month']).doUpdateSet({ count: sql`assist_usage.count + 1` })
        )
        .execute();
    },
    async get(id) {
      const r = await trx
        .selectFrom('assist_suggestions')
        .selectAll()
        .where('id', '=', id)
        .executeTakeFirst();
      return r ? suggestion(r) : null;
    },
    async list(itemId) {
      return (
        await trx
          .selectFrom('assist_suggestions')
          .selectAll()
          .where('item_id', '=', itemId)
          .orderBy('created_at', 'desc')
          .limit(100)
          .execute()
      ).map(suggestion);
    },
    async complete(id, patch) {
      const r = await trx
        .updateTable('assist_suggestions')
        .set({
          status: patch.status,
          value: patch.value,
          failure: patch.failure,
          model: patch.model,
          updated_at: patch.updatedAt,
        })
        .where('id', '=', id)
        .where('status', '=', 'pending')
        .returning('id')
        .executeTakeFirst();
      return !!r;
    },
    async decide(id, status, at) {
      const r = await trx
        .updateTable('assist_suggestions')
        .set({ status, value: null, updated_at: at })
        .where('id', '=', id)
        .where('status', 'in', status === 'dismissed' ? ['ready', 'failed', 'pending'] : ['ready'])
        .returning('id')
        .executeTakeFirst();
      return !!r;
    },
    async deleteBefore(before) {
      const rows = await trx
        .deleteFrom('assist_suggestions')
        .where('created_at', '<', before)
        .returning('id')
        .execute();
      const month = before.toISOString().slice(0, 7) + '-01';
      await trx.deleteFrom('assist_usage').where('month', '<', month).execute();
      return rows.length;
    },
  };
}
