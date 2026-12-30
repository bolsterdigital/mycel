// A demo site: a site definition with the people on it. The runner (`starter/runner.ts`) places the
// site as it does the examples of a new one; what only a demo has comes after it, and only when the
// caller gives what lies outside the use cases: signing a confirmation, draining the outbox, paying
// (`activity.ts`).
// Rejected: supporters in the runner itself. It places sites in production, where nobody may be
// made up who signed or gave.

import type { Invoker } from '../../invoke.js';
import type { Principal } from '../../principal.js';
import {
  placeSite,
  type PlaceOptions,
  type SiteDefinition,
  type SiteSeed,
} from '../../starter/runner.js';
import { seedActivity, type Activity, type SupporterDef } from './activity.js';

export interface DemoDefinition extends SiteDefinition {
  /** The tenant the site goes into, made when it is missing. */
  slug: string;
  name: string;
  /** People who signed, subscribed, gave or read; made only with `SeedOptions.activity`. */
  supporters?: SupporterDef[];
  /** Item keys sent once as a newsletter to the confirmed subscribers of their list. */
  editions?: string[];
}

export interface SeedOptions extends Omit<PlaceOptions, 'resume'> {
  /** What supporters and editions need beyond the use cases; without it the run makes neither. */
  activity?: Activity;
}

export async function seedSite(
  invoker: Invoker,
  principal: Principal,
  site: DemoDefinition,
  { activity, ...options }: SeedOptions
): Promise<SiteSeed> {
  const placed = await placeSite(invoker, principal, site, options);
  if (activity) await seedActivity({ ...placed, invoker, principal, site }, activity);
  return placed;
}
