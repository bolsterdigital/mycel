// The storage catalog entry of a site's settings row (0026), spread into `STORAGE` in
// `../storage.ts`, which holds the rules of the catalog. Apart so that file stays under its size
// ceiling; the conformance suites read the merged `STORAGE`, so nothing is checked less.

import type { Copy, StorageEntry } from '../storage.js';

/** Text an editor typed into one setting, which may name anyone. */
const TYPED = (field: string, useCase: string): Copy => ({
  field,
  subject: 'anyone',
  route: {
    kind: 'use-case',
    useCases: [useCase],
    does: 'the tenant edits or removes the text',
  },
});

export const SITE_STORAGE = {
  site_settings: {
    category: 'site',
    owner: 'tenant',
    copies: [
      TYPED('chrome', 'site.chrome.update'),
      TYPED('general', 'site.general.update'),
      TYPED('mail_sender', 'mailing.sender.update'),
      TYPED('paywall', 'site.paywall.update'),
    ],
    retention: { kind: 'kept', why: 'part of the site while the tenant exists' },
  },
} as const satisfies Record<string, StorageEntry>;
