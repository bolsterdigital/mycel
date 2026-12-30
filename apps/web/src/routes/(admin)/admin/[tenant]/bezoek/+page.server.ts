// The visits of a site, read back from the outside counter (ADR 044 rules 9 and 10): one
// `analytics.visit.get` for the chosen period, and the measurement setting for whether the site
// reports how a visitor arrived. The period is in the address, so it works without JavaScript and
// the dashboard can ask for the same page (`static/_admin/visits-brief.js`).
// The use case waits for the counter inside its transaction, up to four seconds: this screen may
// wait for it, the dashboard may not, which is why the numbers live here and not in its load.
// Rejected: a free number of days (three periods answer the question and keep the address
// guessable), and a second endpoint for the dashboard (a second read path beside the page).
import { useCases } from '@mycel/core';
import { loaded } from '#lib/server/admin/admin-actions.js';
import { runtime } from '#lib/server/runtime.js';
import type { PageServerLoad } from './$types';

const PERIODS = [7, 30, 90] as const;

export const load: PageServerLoad = async ({ parent, locals, url }) => {
  await parent();
  const principal = locals.principal!;
  const { invoker } = runtime();
  const asked = Number(url.searchParams.get('days'));
  const days = PERIODS.find((p) => p === asked) ?? 30;
  const settings = await loaded(invoker.run(useCases.getAnalyticsSettings, principal, {}));
  return {
    days,
    periods: PERIODS,
    // Without arrivals a pageview reports no class and every visit is `none`: that says nothing.
    arrivals: settings.value.arrivals,
    visits: await loaded(invoker.run(useCases.getSiteVisits, principal, { days })),
  };
};
