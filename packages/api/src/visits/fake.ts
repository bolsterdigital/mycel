// A visit counter that answers without a network (`VISIT_COUNTER=fake`, refused in production):
// for the e2e runner and a development stack, which have no Plausible to ask. The same key and
// period always give the same counts, so a screen can be compared with what the fixture knows.
//
// The key says how the counter behaves, because the key is the one thing a fixture sets through
// the real connection: one that contains `no-answer` is refused like a counter that is down, and
// one that contains `slow` answers after a wait, for the proof that a page does not wait for it.
//
// Rejected: a recorded-answer server on a port, as Mailchimp has (`PLAUSIBLE_ORIGIN` is a
// constant on purpose, so there is no address to point at it), and random counts (a test could
// not say what the screen must show).

import {
  ArrivalClass,
  VisitsUnavailable,
  type VisitCounter,
  type VisitCounts,
  type VisitPeriod,
} from '@mycel/core';

export const FAKE_VISITS_SLOW_MS = 1500;

const PAGES = ['/', '/nieuws', '/doe-mee', '/over-ons', '/contact'];

/** A day's visitors: fixed per date, different from its neighbours, never zero. */
const visitorsOn = (day: string) =>
  10 + ((Number(day.slice(8)) * 7 + Number(day.slice(5, 7))) % 40);

/** What the fake answers for a period; exported so a test can name the numbers it expects. */
export function fakeVisitCounts({ from, to }: VisitPeriod): VisitCounts {
  const days: VisitCounts['days'] = [];
  for (const at = new Date(`${from}T00:00:00Z`); ; at.setUTCDate(at.getUTCDate() + 1)) {
    const day = at.toISOString().slice(0, 10);
    if (day > to) break;
    days.push({ day, visitors: visitorsOn(day) });
  }
  const classes = new Map<ArrivalClass | null, number>(
    ArrivalClass.options.map((c, i) => [c, 3 + i * 2])
  );
  classes.set(null, 17);
  return {
    days,
    pages: PAGES.map((path, i) => ({ path, visitors: 40 - i * 7 })),
    classes,
  };
}

export function fakeVisits(slowMs = FAKE_VISITS_SLOW_MS): VisitCounter {
  return {
    async read(site, period) {
      if (site.key.includes('no-answer')) throw new VisitsUnavailable('the fake counter is down');
      if (site.key.includes('slow')) await new Promise((done) => setTimeout(done, slowMs));
      return fakeVisitCounts(period);
    },
  };
}
