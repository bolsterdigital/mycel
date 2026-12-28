// The Kysely type of `sections`, beside the code that reads it: `../infra/schema.ts` names it, as it
// does the announcement bars', and stays under its size ceiling.
import type { Json, Timestamp } from '../infra/schema.js';

export interface SectionTable {
  id: string;
  tenant_id: string;
  slug: string;
  title: Json<Record<string, string>>;
  description: Json<Record<string, string>> | null;
  sort_order: number;
  image_id: string | null;
  image_placement: Json<unknown> | null;
  links: Json<unknown[]>;
  /** The podcast settings (0115), null for a section that never had one. */
  podcast: Json<unknown> | null;
  created_at: Timestamp;
  updated_at: Timestamp;
}
