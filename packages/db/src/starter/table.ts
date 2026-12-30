// The Kysely type of `site_starter` (0119, 0123), beside the repository that reads it, because
// `../infra/schema.ts` is at its size ceiling.

import type { ColumnType } from 'kysely';
import type { StarterPack, StarterState, StarterTopic } from '@mycel/core';
import type { Timestamp } from '../infra/schema.js';

export interface SiteStarterTable {
  tenant_id: string;
  pack: StarterPack;
  locale: string;
  topic: StarterTopic;
  state: StarterState;
  requested_at: Timestamp;
  settled_at: Timestamp | null;
  /** Per first step an ISO moment. */
  steps: ColumnType<Record<string, string>, string | undefined, never>;
}
