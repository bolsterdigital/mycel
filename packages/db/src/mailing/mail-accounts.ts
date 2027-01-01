// Each site's account at the provider of bulk mail (migration 0131): `SiteMailAccounts` over
// Postgres, the key encrypted like a connection's credential and read by the mail adapter only. No
// use case sees it, so nothing of it can reach a front, an export or an MCP tool.
//
// Every call is its own short transaction as mycel_app under the tenant's RLS context (the port
// says why). One that runs inside a use case takes a second connection of the pool for that moment;
// that happens where a site sets up its sending domain, not where it sends.

import type { Kysely } from 'kysely';
import type { SiteMailAccount, SiteMailAccounts } from '@mycel/core';
import { credentialKey, decryptCredential, encryptCredential } from '../connections/connections.js';
import { enterTenant } from '../infra/roles.js';
import type { Database } from '../infra/schema.js';

/** The envelope version in the associated data; a key is replaced, never versioned. */
const ENVELOPE = 1;

export function createSiteMailAccounts(
  db: Kysely<Database>,
  credentialKeyHex: string
): SiteMailAccounts {
  const key = credentialKey(credentialKeyHex);
  const as = <T>(tenantId: string, fn: (trx: Kysely<Database>) => Promise<T>): Promise<T> =>
    db.transaction().execute(async (trx) => {
      await enterTenant(trx, tenantId);
      return fn(trx);
    });
  return {
    get: (tenantId) =>
      as(tenantId, async (trx): Promise<SiteMailAccount | null> => {
        const row = await trx
          .selectFrom('mail_accounts')
          .select(['account_id', 'ciphertext'])
          .executeTakeFirst();
        if (!row) return null;
        return {
          accountId: row.account_id,
          secret: decryptCredential(row.ciphertext, key, tenantId, row.account_id, ENVELOPE),
        };
      }),
    save: (tenantId, { accountId, secret }) =>
      as(tenantId, async (trx) => {
        const ciphertext = encryptCredential(secret, key, tenantId, accountId, ENVELOPE);
        await trx
          .insertInto('mail_accounts')
          .values({ tenant_id: tenantId, account_id: accountId, ciphertext })
          .onConflict((c) =>
            c.column('tenant_id').doUpdateSet({ account_id: accountId, ciphertext })
          )
          .execute();
      }),
  };
}
