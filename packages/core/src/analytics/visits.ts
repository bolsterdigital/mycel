// The visits the outside counter saw, read back per site (ADR 044 rules 9 and 10). The platform
// connects a site to its own site in the counter, with a read-only key that reads nothing else
// (`packages/db/src/analytics/visit-connections.ts`). What is here: the rule that a site reads only a
// name of its own, and the one use case; the port is in `ports.ts`.
//
// The use case takes no site name and never sees the key. It compares the connected name with the
// tenant's hostnames at every read, because a domain can leave the site after the connection was
// made. Every way of not knowing is said with a reason and never as zero.
//
// The numbers are an estimate: anyone can post a count to the counter, and blockers lower it. So
// nothing but this use case reads the port, and no goal, milestone or public number may.
//
// Rejected: a row in `connections` (a site's administrator lists those and sets their keys), a
// site name as input (one mistake would show a site another's visits), a total for the period
// built from the days (somebody who came on two days would be two people), and a copy of the
// counts in Mycel's database (a second truth to keep and to erase).

import { z } from 'zod';
import { UseCaseError } from '../errors.js';
import type { TransactionContext } from '../ports.js';
import { defineUseCase } from '../registry.js';
import '../tenants/ports.js';
import type { HostnameRecord } from '../tenants/ports.js';
import { DEFAULT_TIME_ZONE, localDate } from '../util/time-zone.js';
import { ArrivalClass } from './arrival.js';
import { PlausibleDomain } from './model.js';
import { VisitsUnavailable, type VisitPeriod } from './ports.js';
import { isOwnSite } from './own-site.js';

/** What the platform sends to connect a site: the name in the counter and a key that reads it. */
export const VisitConnectionInput = z
  .object({
    site: PlausibleDomain,
    // One line of visible characters: it goes into a request header as it is.
    key: z.string().regex(/^[\x21-\x7e]{16,256}$/, 'analytics.visits.key-invalid'),
  })
  .strict();
export type VisitConnectionInput = z.infer<typeof VisitConnectionInput>;

/** Refuses to connect a tenant to a site that is not named after a hostname of its own. */
export function requireOwnVisitSite(
  site: string,
  hostnames: readonly Pick<HostnameRecord, 'hostname' | 'kind' | 'verifiedAt'>[]
): void {
  if (!isOwnSite(site, hostnames))
    throw new UseCaseError(
      'invalid_input',
      'the site in the counter must be named after a hostname of this tenant: its platform address or a verified domain',
      [{ path: 'site', message: 'analytics.domain.not-own' }]
    );
}

/** `direct` is never reported (ADR 044 rule 8): a row of it would say zero for "we do not know". */
const REPORTED = ArrivalClass.exclude(['direct']);

const Count = z.number().int().nonnegative();
const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const SiteVisits = z.discriminatedUnion('available', [
  z.object({
    available: z.literal(false),
    from: Day,
    to: Day,
    /**
     * `not-connected`: the host has not connected this site. `not-own-site`: the connected name
     * is no longer a hostname of this site. `no-answer`: the counter did not answer.
     */
    reason: z.enum(['not-connected', 'not-own-site', 'no-answer']),
  }),
  z.object({
    available: z.literal(true),
    from: Day,
    to: Day,
    days: z.array(z.object({ day: Day, visitors: Count })),
    pages: z.array(z.object({ path: z.string(), visitors: Count })),
    /** Every class a pageview reports, in a fixed order, then `none`: direct or not given. */
    classes: z.array(z.object({ class: z.enum([...REPORTED.options, 'none']), visitors: Count })),
  }),
]);
export type SiteVisits = z.infer<typeof SiteVisits>;

/** The last `days` days up to and including today. */
function periodOf(now: Date, days: number): VisitPeriod {
  const to = localDate(now, DEFAULT_TIME_ZONE);
  const first = new Date(`${to}T00:00:00Z`);
  first.setUTCDate(first.getUTCDate() - (days - 1));
  return { from: first.toISOString().slice(0, 10), to };
}

async function visitsOf(ctx: TransactionContext, period: VisitPeriod): Promise<SiteVisits> {
  const site = await ctx.visits.site();
  if (site === null) return { available: false, ...period, reason: 'not-connected' };
  if (!isOwnSite(site, await ctx.hostnames.list()))
    return { available: false, ...period, reason: 'not-own-site' };
  try {
    const { days, pages, classes } = await ctx.visits.read(site, period);
    return {
      available: true,
      ...period,
      days,
      pages,
      classes: [
        ...REPORTED.options.map((c) => ({ class: c, visitors: classes.get(c) ?? 0 })),
        { class: 'none' as const, visitors: classes.get(null) ?? 0 },
      ],
    };
  } catch (error) {
    if (!(error instanceof VisitsUnavailable)) throw error;
    ctx.log.warn('visits: no answer from the counter', { reason: error.message });
    return { available: false, ...period, reason: 'no-answer' };
  }
}

export const getSiteVisits = defineUseCase({
  name: 'analytics.visit.get',
  kind: 'query',
  description:
    "Read how many people visited this site's public pages in the last `days` days, today included: per day, per page (the fifty most visited) and per class of how they arrived, `none` for visits that came directly or reported no class. An estimate by an outside counter, never an exact number: anyone can post a count, and blockers lower it. Somebody who came on two days counts on both, so the days do not add up to a number of people. `available: false` with a `reason` when the host has not connected the site (`not-connected`), the connected name is no longer this site's (`not-own-site`) or the counter did not answer (`no-answer`); that is not zero.",
  requires: 'tenant:admin',
  input: z.object({ days: z.coerce.number().int().min(1).max(366).default(30) }).strict(),
  output: SiteVisits,
  examples: [{ input: {} }, { input: { days: 7 } }],
  handler: (ctx, { days }) => visitsOf(ctx, periodOf(ctx.clock.now(), days)),
});
