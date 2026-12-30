// The privacy boundary of optional measurement (docs/reference/analytics.md): one setting per
// site, which says to which Plausible site its public pageviews are counted. Plausible is the only
// provider; the setting names a Plausible site, never a URL Mycel fetches or puts in a CSP.
// Nothing but a pageview goes there: what people do on the site is counted from Mycel's own
// records (ADR 044 rules 1 and 3).
// Rejected: a server event per accepted signup (built and removed again: a second, lower number
// for a fact the database holds exactly), and a script URL or tag snippet as the setting (a tenant
// would then choose what runs on the public site, which is the reviewed managed-integration route
// of ADR 022 and 024).

import { z } from 'zod';

/**
 * A Plausible site identifier, such as `example.org` or `campaign.example.org`: lower-case
 * labels of letters, digits and inner hyphens joined by dots, at least two labels, at most 253
 * characters. No scheme, port, path, query, user info or whitespace, so the value can never be
 * read as a place to fetch from. Surrounding whitespace is trimmed and upper case is folded before
 * the check, so a pasted `Example.org ` is accepted as `example.org`.
 */
export const PlausibleDomain = z
  .string()
  .trim()
  .toLowerCase()
  .max(253)
  .regex(
    /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/,
    'analytics.domain.invalid'
  );

/**
 * The one Plausible installation every site counts to: the EU-hosted instance of the platform.
 * It is a reviewed constant, not a setting, because it is the only third-party origin the public
 * pages may contact (`connect-src` in apps/web/vite.config.ts, which must name exactly this) and a
 * tenant must never choose where its visitors' browsers send requests. An installation that runs
 * its own Plausible changes this constant and the CSP together, in review.
 */
export const PLAUSIBLE_ORIGIN = 'https://analytics.dreamkit.eu';
/** Plausible's collection endpoint on that origin (Events API). */
export const PLAUSIBLE_EVENT_ENDPOINT = `${PLAUSIBLE_ORIGIN}/api/event`;

/**
 * What a site decides about measurement, both off by default:
 * - `plausibleDomain`: the Plausible site its counts go to, or null for none. Null stops the
 *   pageview script of the site from the next request on; it does not erase what Plausible
 *   already holds.
 * - `arrivals`: whether an act keeps how the visitor reached the page (ADR 044 rules 4 to 7,
 *   `arrival.ts`), and whether a counted pageview reports that class (rule 8). Off, nothing is derived, sent or stored from the next request on; what was
 *   stored stays and still counts.
 */
export const AnalyticsSettings = z
  .object({ plausibleDomain: PlausibleDomain.nullable(), arrivals: z.boolean() })
  .strict();
export type AnalyticsSettings = z.infer<typeof AnalyticsSettings>;
export const DEFAULT_ANALYTICS: AnalyticsSettings = { plausibleDomain: null, arrivals: false };
/** As stored: a setting saved before `arrivals` existed keeps its Plausible site and reads as off. */
export const StoredAnalyticsSettings = AnalyticsSettings.extend({
  arrivals: z.boolean().default(false),
});
