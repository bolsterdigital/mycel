// The privacy boundary of optional measurement (docs/reference/analytics.md): one setting per
// site, which says whether its public pageviews are counted. Plausible is the only provider. Under
// which name they count is not in the setting: that is the connection the host made (`visits.ts`,
// ADR 044 rule 9).
// Nothing but a pageview goes there: what people do on the site is counted from Mycel's own
// records (ADR 044 rules 1 and 3).
// Rejected: a server event per accepted signup (built and removed again: a second, lower number
// for a fact the database holds exactly), the Plausible site typed by the site's administrator (how
// it was: a name that did not exist in the counter lost every visit without a word), and a script URL or tag snippet as the setting (a tenant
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
 * - `visits`: whether the pageviews of its public pages are counted. They count under the name the
 *   host connected, so on without a connection counts nothing (`measuredSite`). Off stops the
 *   pageview script from the next request on; it does not erase what Plausible already holds.
 * - `arrivals`: whether an act keeps how the visitor reached the page (ADR 044 rules 4 to 7,
 *   `arrival.ts`), and whether a counted pageview reports that class (rule 8). Off, nothing is
 *   derived, sent or stored from the next request on; what was stored stays and still counts.
 */
export const AnalyticsSettings = z.object({ visits: z.boolean(), arrivals: z.boolean() }).strict();
export type AnalyticsSettings = z.infer<typeof AnalyticsSettings>;
export const DEFAULT_ANALYTICS: AnalyticsSettings = { visits: false, arrivals: false };
/**
 * As stored, or as an older export holds it. Until 2026-12-31 the setting was the Plausible site
 * itself, null for off: a name reads as on, and the name is not used. A value saved before
 * `arrivals` existed reads as off for it.
 */
export const StoredAnalyticsSettings = z.union([
  AnalyticsSettings,
  z
    .object({ plausibleDomain: PlausibleDomain.nullable(), arrivals: z.boolean().default(false) })
    .strict()
    .transform(({ plausibleDomain, arrivals }) => ({ visits: plausibleDomain !== null, arrivals })),
]);
