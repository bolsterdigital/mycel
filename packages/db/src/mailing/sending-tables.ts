// The tables behind a site's bulk mail (0111, 0131), next to the repositories that read them
// (`sending-domains.ts`, `mail-accounts.ts`). Kept out of `infra/schema.ts` because that file is
// at its size.

import type { ColumnType, Generated } from 'kysely';
import type { SendingDomainRecord } from '@mycel/core';
import type { Timestamp } from '../infra/schema.js';

/** A site's sending domain for bulk mail, at most one per tenant (0111). */
export interface SendingDomainTable {
  tenant_id: string;
  domain: string;
  provider_ref: string | null;
  records: ColumnType<SendingDomainRecord[], string | undefined, string>;
  verified_at: Timestamp | null;
  last_checked_at: Timestamp | null;
  check_failures: Generated<number>;
  first_bulk_at: Timestamp | null;
  created_at: Timestamp;
}

/** A site's own account at the provider of bulk mail, its key encrypted (0131). */
export interface MailAccountTable {
  tenant_id: string;
  account_id: string;
  ciphertext: string;
  created_at: Generated<Timestamp>;
}
