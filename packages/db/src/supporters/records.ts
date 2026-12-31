// `ctx.supporterRecords` over Postgres: the rows of one supporter for the per-person export
// (`supporter.record.export`, core supporters/record). This file finds them, as mycel_app under
// forced RLS; the modules' own repositories read them, so a column has one decoder. Whose a
// submission is, and what of a row reaches the file, core decides.
//
// It reads the tenant's submissions and events without an index on an address or a reference: an
// administrator asks this for one person, now and then, as `heldByOthers` in erasures.ts does.
// Rejected: one statement that joins everything into JSON (a second decoder for ten tables), and
// reading outbox and jobs (mycel_app may not, and they hold working copies of the same facts).

import { sql, type Kysely, type RawBuilder } from 'kysely';
import { EDITION_SUBSCRIBER, erasedAddressMatcher, type SupporterRecordReader } from '@mycel/core';
import { connectionIntentsRepository } from '../connections/connection-intents.js';
import { mailchimpReceipts } from '../connections/mailchimp-receipts.js';
import { personalFeedRepository } from '../content/personal-feeds.js';
import { UPPER } from '../erasures.js';
import { submissionRepository } from '../forms.js';
import type { Database } from '../infra/schema.js';
import { toIso } from '../infra/dates.js';
import { mailSendsRepository } from '../mailing.js';
import { paymentRepository } from '../money/repository.js';
import { subscriptionRepository } from '../money/subscriptions.js';

type Trx = Kysely<Database>;

/** The rows behind `ids`, one read each and in that order; a row that is gone is left out. */
async function each<T, R>(ids: readonly T[], read: (id: T) => Promise<R | null>): Promise<R[]> {
  const rows: R[] = [];
  for (const id of ids) {
    const row = await read(id);
    if (row) rows.push(row);
  }
  return rows;
}

export function supporterRecordReader(trx: Trx, tenantId: string): SupporterRecordReader {
  const idsOf = async (query: RawBuilder<{ id: string }>) =>
    (await query.execute(trx)).rows.map((r) => r.id);

  /** Submissions whose values hold an address. SQL narrows; core's matcher decides. */
  async function naming(addresses: readonly string[]): Promise<string[]> {
    const carries = erasedAddressMatcher(new Set(addresses));
    // `translate`, as in erasures.ts: `lower` follows the database's collation. An address without a quote or backslash stands in the JSON as it is. Any other row or address is read.
    const plain = addresses.filter((a) => /^[\x20-\x7e]+$/.test(a) && !/["\\]/.test(a));
    const text = sql`translate(values::text, ${UPPER}, ${UPPER.toLowerCase()})`;
    const { rows } = await sql<{ id: string; values: unknown }>`
      select id, values from form_submissions
      where strpos(values::text, '@') > 0
        and (${plain.length < addresses.length}
             or octet_length(values::text) <> char_length(values::text)
             or exists (select 1 from unnest(${plain}::text[]) a where strpos(${text}, a) > 0))`.execute(
      trx
    );
    return rows.filter((r) => carries(r.values)).map((r) => r.id);
  }

  return {
    async readmittedAt(supporterId) {
      const row = await trx
        .selectFrom('supporter_lifecycles')
        .select('started_at')
        .where('id', '=', supporterId)
        .executeTakeFirst();
      return row ? new Date(row.started_at) : null;
    },

    async submissions(supporterId, addresses) {
      const linked = new Set(
        await idsOf(sql`
          select substr(source_ref, 12) as id from events
            where supporter_id = ${supporterId} and starts_with(source_ref, 'submission:')
          union select submission_id::text from campaign_participations
            where supporter_id = ${supporterId}
          union select submission_id::text from payments
            where supporter_id = ${supporterId} and submission_id is not null`)
      );
      const ids = [...new Set([...linked, ...(await naming(addresses))])];
      const claimed = new Set(
        await idsOf(sql`
          select substr(source_ref, 12) as id from events
            where supporter_id <> ${supporterId}
              and source_ref = any(${ids.map((id) => `submission:${id}`)}::text[])
          union select submission_id::text from campaign_participations
            where supporter_id <> ${supporterId} and submission_id::text = any(${ids}::text[])
          union select submission_id::text from payments
            where supporter_id <> ${supporterId} and submission_id::text = any(${ids}::text[])`)
      );
      // Through the table, so a reference that is no id or whose submission is gone drops out.
      const present = await idsOf(sql`
        select id from form_submissions where id::text = any(${ids}::text[])
        order by created_at, id`);
      const read = submissionRepository(trx, tenantId);
      return (await each(present, (id) => read.findById(id))).map((submission) => ({
        submission,
        linked: linked.has(submission.id),
        claimed: claimed.has(submission.id),
      }));
    },

    async rows(supporterId, submissionIds) {
      const payments = paymentRepository(trx, tenantId);
      const subscriptions = subscriptionRepository(trx, tenantId);
      const intents = connectionIntentsRepository(trx, tenantId);
      const receipts = mailchimpReceipts(trx, tenantId);
      const sends = mailSendsRepository(trx, tenantId);

      const paymentIds = await idsOf(sql`
        select id from payments
        where supporter_id = ${supporterId}
           or (supporter_id is null and submission_id = any(${[...submissionIds]}::uuid[]))
        order by created_at, id`);
      const paid = await each(paymentIds, async (id) => {
        const payment = await payments.get(id);
        return payment && { payment, ledger: await payments.ledger(id) };
      });
      const subscriptionIds = await idsOf(sql`
        select id from subscriptions
        where supporter_id = ${supporterId}
           or (supporter_id is null and id in (
                select subscription_id from payments where id = any(${paymentIds}::uuid[])))
        order by created_at, id`);
      const participations = await trx
        .selectFrom('campaign_participations')
        .selectAll()
        .where('supporter_id', '=', supporterId)
        .orderBy('confirmed_at')
        .orderBy('campaign_id')
        .execute();
      const runs = await trx
        .selectFrom('mail_automation_runs')
        .selectAll()
        .where('supporter_id', '=', supporterId)
        .orderBy('started_at')
        .orderBy('automation_id')
        .execute();
      const sessions = await trx
        .selectFrom('reader_sessions')
        .selectAll()
        .where('supporter_id', '=', supporterId)
        .orderBy('created_at')
        .orderBy('id')
        .execute();
      const transfers = await trx
        .selectFrom('connection_intents as i')
        .leftJoin('connections as c', 'c.id', 'i.connection_id')
        .select(['i.id', 'c.provider'])
        .where('i.supporter_id', '=', supporterId)
        .orderBy('i.created_at')
        .orderBy('i.id')
        .execute();
      return {
        participations: participations.map((p) => ({
          campaignId: p.campaign_id,
          supporterId: p.supporter_id,
          submissionId: p.submission_id,
          confirmedAt: toIso(p.confirmed_at),
          withdrawnAt: toIso(p.withdrawn_at),
        })),
        payments: paid,
        subscriptions: await each(subscriptionIds, async (id) => {
          const subscription = await subscriptions.get(id);
          return subscription && { subscription, ledger: await subscriptions.ledger(id) };
        }),
        mandates: await each(
          await idsOf(sql`
            select id from mandates where supporter_id = ${supporterId} order by created_at, id`),
          (id) => subscriptions.getMandate(id)
        ),
        editionSends: await each(
          await idsOf(sql`
            select key as id from mail_sends
            where subscriber = ${EDITION_SUBSCRIBER} and split_part(key, ':', 2) = ${supporterId}
            order by key collate "C"`),
          (key) => sends.get(key)
        ),
        automationRuns: runs.map((r) => ({
          automationId: r.automation_id,
          supporterId: r.supporter_id,
          startedAt: new Date(r.started_at),
          through: r.through,
        })),
        transfers: await each(transfers, async ({ id, provider }) => {
          const intent = await intents.get(id);
          return intent && { intent, provider, receipt: await receipts.get(id) };
        }),
        sessions: sessions.map((s) => ({
          id: s.id,
          supporterId: s.supporter_id,
          createdAt: new Date(s.created_at),
          expiresAt: new Date(s.expires_at),
          revokedAt: s.revoked_at ? new Date(s.revoked_at) : null,
        })),
        podcastFeeds: await personalFeedRepository(trx, tenantId).ofSupporter(supporterId),
      };
    },
  };
}
