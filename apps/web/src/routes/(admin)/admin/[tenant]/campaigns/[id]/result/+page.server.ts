// The result of one campaign (`campaign.result.get`, ADR 044 rules 1 and 2): what it counts
// against its goal and how that came about over a period. The use case decides who sees the
// course: a member without the right to its source gets the total and a sentence instead. The
// period is a link in the address (`?period=30`), so it works without JavaScript and can be shared;
// anything else in it is the whole campaign.
import { can, localDate, pickAny, useCases } from '@mycel/core';
import { loaded } from '#lib/server/admin/admin-actions.js';
import { runtime } from '#lib/server/runtime.js';
import { RESULT_PERIODS } from '#lib/admin/campaigns/result-periods.js';
import type { PageServerLoad } from './$types';

const DAY_MS = 86_400_000;

export const load: PageServerLoad = async ({ parent, locals, url, params }) => {
  const { tenant, locale, timeZone } = await parent();
  const principal = locals.principal!;
  const run = runtime().invoker;
  const period = RESULT_PERIODS.find((days) => String(days) === url.searchParams.get('period'));
  // Today counts as one of the days, so thirty days start twenty-nine back on the calendar.
  const today = Date.parse(localDate(new Date(), timeZone));
  const from = period && new Date(today - (period - 1) * DAY_MS).toISOString().slice(0, 10);
  const result = await loaded(
    run.run(useCases.getCampaignResult, principal, {
      campaignId: params.id,
      timeZone,
      ...(from ? { from } : {}),
    })
  );
  const arrivals = await loaded(
    run.run(useCases.getCampaignArrivals, principal, { campaignId: params.id })
  );
  // A page in the trash: the result still shows, under its kind.
  const landing = await run
    .run(useCases.getItem, principal, { itemId: result.landingItemId })
    .then(({ item }) => pickAny(item.title, locale, tenant.defaultLocale) ?? item.slug)
    .catch(() => null);
  return {
    result,
    // Nothing to say while the site records none and never had enough of them.
    arrivals:
      arrivals.status === 'shown' || (arrivals.status === 'few' && arrivals.recording)
        ? arrivals
        : null,
    landing,
    period: period ?? null,
    showParticipants: result.kind !== 'fundraiser' && can(principal, 'supporters:read'),
  };
};
