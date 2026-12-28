// The Kysely type of `site_announcements` (0113, ADR 045), beside the repository that reads it.
// Rejected: written out in `../infra/schema.ts` with the older tables, which is at its size ceiling;
// it names this type, so `Database` still lists every table.

import type { Announcement } from '@mycel/core';
import type { Json, Timestamp } from '../infra/schema.js';

export interface AnnouncementTable {
  tenant_id: string;
  id: string;
  target_item_id: string | null;
  target_href: string | null;
  texts: Json<Pick<Announcement, 'label' | 'text' | 'action'>>;
  starts_at: Timestamp | null;
  ends_at: Timestamp | null;
  published_at: Timestamp | null;
  version: number;
  created_at: Timestamp;
  updated_at: Timestamp;
}
