// The Kysely types of `site_visibility` and `site_passes` (0117, 0137, ADR 047), beside the repository
// that reads them, because `../infra/schema.ts` is at its size ceiling.

import type { SiteVisibility } from '@mycel/core';
import type { Generated } from 'kysely';
import type { Timestamp } from '../infra/schema.js';

export interface SiteVisibilityTable {
  tenant_id: string;
  visibility: SiteVisibility;
  updated_at: Timestamp;
}

export interface SitePassTable {
  id: string;
  tenant_id: string;
  operator_id: string;
  state_hash: string;
  code_hash: string;
  token_hash: string | null;
  created_at: Timestamp;
  expires_at: Timestamp;
  bar_hidden: Generated<boolean>;
}
