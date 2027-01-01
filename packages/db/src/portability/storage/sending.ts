// What a site sends its bulk mail with (0111, 0131): a part of the catalog in `../storage.ts`,
// which says what the fields mean. Nothing here is about a person.

import type { StorageEntry } from '../storage.js';

export const SENDING_STORAGE = {
  // A domain name and the DNS records the mail provider asks for (0111).
  sending_domains: {
    category: 'mail',
    owner: 'tenant',
    copies: [],
    retention: { kind: 'kept', why: 'until the site removes its sending domain' },
  },
  // The site's account at the provider of bulk mail and its encrypted key (0131).
  mail_accounts: {
    category: 'mail',
    owner: 'tenant',
    copies: [],
    retention: { kind: 'kept', why: 'as long as the site: its next sending domain uses it again' },
  },
} satisfies Record<string, StorageEntry>;
