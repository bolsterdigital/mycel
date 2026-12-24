// `ctx.resultMails` (0108): which result mails were made, and what a member switched off on their
// own membership row. `record` is one `on conflict do nothing`: of two workers the second waits for
// the first and then finds the row. Rejected: reading before writing, which lets both through.
import type { Kysely } from 'kysely';
import { ResultMail, type ResultMailsRepository } from '@mycel/core';
import type { Database } from '../infra/schema.js';

export function resultMailsRepository(
  trx: Kysely<Database>,
  tenantId: string
): ResultMailsRepository {
  return {
    async record(mail, subject, at) {
      const row = await trx
        .insertInto('result_mails')
        .values({ tenant_id: tenantId, mail, subject, made_at: at })
        .onConflict((oc) => oc.doNothing())
        .returning('subject')
        .executeTakeFirst();
      return row !== undefined;
    },
    async forget(mail, subject) {
      await trx
        .deleteFrom('result_mails')
        .where('mail', '=', mail)
        .where('subject', '=', subject)
        .execute();
    },
    async recorded(mail) {
      const rows = await trx
        .selectFrom('result_mails')
        .select('subject')
        .where('mail', '=', mail)
        .execute();
      return new Set(rows.map((r) => r.subject));
    },
    async off(operatorId) {
      const row = await trx
        .selectFrom('tenant_memberships')
        .select('result_mails_off')
        .where('operator_id', '=', operatorId)
        .executeTakeFirst();
      // A mail this version does not know (written by a newer one) is no choice here.
      return row ? ResultMail.options.filter((m) => row.result_mails_off.includes(m)) : null;
    },
    async setOff(operatorId, mails) {
      const result = await trx
        .updateTable('tenant_memberships')
        .set({ result_mails_off: [...mails] })
        .where('operator_id', '=', operatorId)
        .executeTakeFirst();
      return result.numUpdatedRows === 1n;
    },
  };
}
