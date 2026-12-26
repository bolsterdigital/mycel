// A site's sending domain over Postgres (migration 0111): one row per tenant under RLS, in the
// use case's own transaction as mycel_app. The domain is unique over the installation; an insert
// that meets another site's row does nothing and returns false, and RLS keeps that row invisible,
// so nothing here could say whose it is (the pattern of `hostnameRepository`).

import type { Kysely, Selectable, Updateable } from 'kysely';
import {
  SendingDomainRecord,
  type SendingDomainKey,
  type SendingDomainRepository,
  type SendingDomainRow,
} from '@mycel/core';
import type { Database } from '../infra/schema.js';

const date = (v: Date | string | null): Date | null => (v === null ? null : new Date(v));

const toRow = (r: Selectable<Database['sending_domains']>): SendingDomainRow => ({
  domain: r.domain,
  providerRef: r.provider_ref,
  records: SendingDomainRecord.array().parse(r.records),
  verifiedAt: date(r.verified_at),
  lastCheckedAt: date(r.last_checked_at),
  checkFailures: r.check_failures,
  firstBulkAt: date(r.first_bulk_at),
  createdAt: new Date(r.created_at),
});

export function sendingDomainRepository(
  trx: Kysely<Database>,
  tenantId: string
): SendingDomainRepository {
  // RLS scopes every statement to this tenant's one row. What a check writes also names the
  // registration it checked: under read committed an update sees a row committed meanwhile, which
  // may be another domain or the same one registered again.
  const change = async (
    of: SendingDomainKey,
    values: Updateable<Database['sending_domains']>
  ): Promise<boolean> => {
    const r = await trx
      .updateTable('sending_domains')
      .set(values)
      .where('domain', '=', of.domain)
      .where('created_at', '=', of.createdAt)
      .executeTakeFirst();
    return r.numUpdatedRows > 0n;
  };
  return {
    async get() {
      const r = await trx.selectFrom('sending_domains').selectAll().executeTakeFirst();
      return r ? toRow(r) : null;
    },
    async insert({ domain, createdAt }) {
      // Either unique constraint may refuse: this tenant's own row, or the domain at another site.
      const r = await trx
        .insertInto('sending_domains')
        .values({ tenant_id: tenantId, domain, created_at: createdAt })
        .onConflict((oc) => oc.doNothing())
        .executeTakeFirst();
      return (r.numInsertedOrUpdatedRows ?? 0n) > 0n;
    },
    saveState: (of, { providerRef, records }) =>
      change(of, { provider_ref: providerRef, records: JSON.stringify(records) }),
    setVerified: (of, at) => change(of, { verified_at: at }),
    recordCheck: (of, at, failures) =>
      change(of, { last_checked_at: at, check_failures: failures }),
    async startWarmUp(at) {
      await trx
        .updateTable('sending_domains')
        .set({ first_bulk_at: at })
        .where('first_bulk_at', 'is', null)
        .execute();
    },
    async remove() {
      const r = await trx.deleteFrom('sending_domains').executeTakeFirst();
      return r.numDeletedRows > 0n;
    },
  };
}
