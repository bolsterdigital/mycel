// The counter of a campaign in the unit of its kind (ADR 033 rule 8), for the views and the card
// alike: people from the participation rows (plus the anonymous erased ones and the starting
// count, MY-288), or for a fundraiser the paid payments that name it, summed in the tenant
// currency. Read from the rows each time, never kept as a running number, so a rebuild cannot
// disagree with what a page showed.
// `courseSteps` is the same count over time (ADR 044 rule 1): the active participations by their
// confirmation, or a fundraiser's ledger entries by their moment. What has no date, the erased and
// the starting count, is in the total and never here; `undatedOf` says how many that are.
// Rejected: a fundraiser counted through participation rows (a gift is no signature to confirm or
// withdraw) and a sum kept on the campaign row (a second record of money beside the ledger).
import type { TransactionContext } from '../ports.js';
import { SUPPORTED_CURRENCIES } from '../money/model.js';
import '../analytics/ports.js';
import '../money/ports.js';
import { addMovement, type PeriodTotals } from '../money/reporting/summary.js';
import type { Campaign, Tally } from './model.js';
import type { CourseSpan } from './ports.js';
import './ports.js';

/** The tenant's one currency (ADR 005 rule 8) until a tenant chooses its own. */
const CURRENCY = SUPPORTED_CURRENCIES[0]!;

/** The people in the total whose participation has no date: erased ones and the starting count. */
export const undatedOf = (campaign: Campaign): number =>
  campaign.erasedCount + campaign.startingCount;

export async function tallies(
  ctx: TransactionContext,
  campaigns: readonly Campaign[]
): Promise<Map<string, Tally>> {
  const people = campaigns.filter((c) => c.kind !== 'fundraiser').map((c) => c.id);
  const funds = campaigns.filter((c) => c.kind === 'fundraiser').map((c) => c.id);
  const active = people.length ? await ctx.campaigns.activeCounts(people) : new Map();
  const raised = funds.length ? await ctx.payments.raised(funds, CURRENCY) : new Map();
  return new Map(
    campaigns.map((c): [string, Tally] => {
      if (c.kind !== 'fundraiser')
        return [c.id, { participants: (active.get(c.id) ?? 0) + undatedOf(c), raised: null }];
      const sum = raised.get(c.id) ?? { amount: 0, gifts: 0 };
      return [
        c.id,
        { participants: sum.gifts, raised: { amount: sum.amount, currency: CURRENCY } },
      ];
    })
  );
}

export const tallyOf = async (ctx: TransactionContext, campaign: Campaign): Promise<Tally> =>
  (await tallies(ctx, [campaign])).get(campaign.id)!;

/** The latest acts in the count since `from`, newest first: when, and for a fundraiser how much. */
export const recentActs = async (
  ctx: TransactionContext,
  campaign: Campaign,
  from: Date,
  limit: number
): Promise<{ at: Date; amount: number | null }[]> =>
  campaign.kind === 'fundraiser'
    ? ctx.payments.recentlyRaised(campaign.id, CURRENCY, from, limit)
    : (await ctx.campaigns.recentParticipations(campaign.id, from, limit)).map((at) => ({
        at,
        amount: null,
      }));

/** How many of the acts in the count have each class of arrival, in the unit of the kind. */
export const arrivalCountsOf = (ctx: TransactionContext, campaign: Campaign) =>
  campaign.kind === 'fundraiser'
    ? ctx.arrivals.giftCounts(campaign.id, CURRENCY)
    : ctx.arrivals.participationCounts(campaign.id);

/** What a campaign counted in one step of its course: people, or gifts with their money. */
export interface CourseStep {
  participants: number;
  /** A fundraiser only: paid minus returned in the step, and what was returned. */
  money: { net: number; returned: number; currency: string } | null;
}

/** The first and last moment the campaign counted something, or null before the first. */
export const courseSpan = (
  ctx: TransactionContext,
  campaign: Campaign
): Promise<CourseSpan | null> =>
  campaign.kind === 'fundraiser'
    ? ctx.payments.campaignSpan(campaign.id, CURRENCY)
    : ctx.campaigns.participationSpan(campaign.id);

/** What the campaign counted between each two of `bounds`, in the unit of its kind. */
export async function courseSteps(
  ctx: TransactionContext,
  campaign: Campaign,
  bounds: readonly Date[]
): Promise<CourseStep[]> {
  if (campaign.kind !== 'fundraiser')
    return (await ctx.campaigns.participationSteps(campaign.id, bounds)).map((participants) => ({
      participants,
      money: null,
    }));
  const steps = bounds.slice(1).map((): PeriodTotals => ({ net: 0, returned: 0, gifts: 0 }));
  for (const m of await ctx.payments.campaignMovements(campaign.id, CURRENCY, bounds))
    addMovement(steps[m.step]!, m);
  return steps.map(({ net, returned, gifts }) => ({
    participants: gifts,
    money: { net, returned, currency: CURRENCY },
  }));
}
