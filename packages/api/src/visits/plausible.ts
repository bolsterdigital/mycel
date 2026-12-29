// The visit counter over Plausible's Stats API (ADR 044 rules 8 and 9): three questions about one
// site with that site's own read-only key. A key reads its whole team, so the platform gives every
// site a team of its own; a key asked about another site answers 401.
//
// Measured on Community Edition 3.2.1 (2026-12-29). The class a pageview reported as `utm_source`
// comes back letter for letter under `visit:utm_source`. `visit:source` is not that: it names known
// sources its own way, and turns `tagged` into `Tagged`. A day without a visitor is absent from the
// answer, and a period's days are those of the site's own time zone in Plausible.
//
// The three run together under one deadline, because a use case waits for them inside its
// transaction. One missing answer makes all of it unavailable: half an answer reads as a whole one.
//
// Rejected: an origin from the settings or the environment (`PLAUSIBLE_ORIGIN` is reviewed
// together with the Content-Security-Policy), following a redirect (the key would go along), and
// the v1 endpoints (three shapes for what one query answers).

import { z } from 'zod';
import {
  ArrivalClass,
  PLAUSIBLE_ORIGIN,
  VISIT_PAGES,
  VisitsUnavailable,
  type VisitCounter,
  type VisitPeriod,
} from '@mycel/core';

export const VISITS_DEADLINE_MS = 4000;

const Answer = z.object({
  results: z.array(
    z.object({
      metrics: z.tuple([z.number().int().nonnegative()]),
      dimensions: z.tuple([z.string()]),
    })
  ),
});

/** Every day from the first to the last, both included. */
function daysOf({ from, to }: VisitPeriod): string[] {
  const days: string[] = [];
  for (const at = new Date(`${from}T00:00:00Z`); ; at.setUTCDate(at.getUTCDate() + 1)) {
    const day = at.toISOString().slice(0, 10);
    if (day > to) return days;
    days.push(day);
  }
}

export function plausibleVisits(
  request: typeof fetch = fetch,
  deadlineMs = VISITS_DEADLINE_MS
): VisitCounter {
  return {
    async read(site, period) {
      const signal = AbortSignal.timeout(deadlineMs);
      const ask = async (dimension: string, limit: number) => {
        let status: number;
        let body: unknown;
        try {
          const response = await request(`${PLAUSIBLE_ORIGIN}/api/v2/query`, {
            method: 'POST',
            headers: { authorization: `Bearer ${site.key}`, 'content-type': 'application/json' },
            body: JSON.stringify({
              site_id: site.name,
              metrics: ['visitors'],
              date_range: [period.from, period.to],
              dimensions: [dimension],
              pagination: { limit, offset: 0 },
            }),
            redirect: 'error',
            signal,
          });
          status = response.status;
          body = response.ok ? await response.json() : null;
        } catch {
          // The cause can name the request; the log needs only that there was no answer.
          throw new VisitsUnavailable(
            signal.aborted ? 'the counter took too long' : 'the counter could not be read'
          );
        }
        if (body === null) throw new VisitsUnavailable(`the counter answered ${status}`);
        const answer = Answer.safeParse(body);
        if (!answer.success) throw new VisitsUnavailable('the counter answered in another shape');
        return answer.data.results.map((r) => [r.dimensions[0], r.metrics[0]] as const);
      };
      const [perDay, perPage, perSource] = await Promise.all([
        ask('time:day', 1000),
        ask('event:page', VISIT_PAGES),
        ask('visit:utm_source', 1000),
      ]);
      const seen = new Map(perDay);
      const classes = new Map<ArrivalClass | null, number>();
      for (const [source, visitors] of perSource) {
        // Anyone can post a count with any source; only a class Mycel reports is one.
        const known = ArrivalClass.safeParse(source);
        const name = known.success ? known.data : null;
        classes.set(name, (classes.get(name) ?? 0) + visitors);
      }
      return {
        days: daysOf(period).map((day) => ({ day, visitors: seen.get(day) ?? 0 })),
        pages: perPage.map(([path, visitors]) => ({ path, visitors })),
        classes,
      };
    },
  };
}
