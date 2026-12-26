// The result of one campaign (`campaign.result.get`, ADR 044 rules 1 and 2): what it
// counts now against its goal, and how that came about over time. The total is the public count of
// ADR 033 rule 8 (`tally.ts`), so the card, the landing page, the dashboard and this answer show
// one number; the course is the same records by their date.
//
// Two sources, two rights. The total needs `content:read`, as everywhere. The course says when
// people took part, which `supporters:read` guards, and for a fundraiser when money moved, which
// `donations:read` guards; without that right `course` is null and the rest still answers. Numbers
// only: no address, supporter id or payment. A total and a period are different questions: the
// erased people and the starting count have no date, so they are in the total and in `undated`,
// never in a period.
//
// The period is in days of the caller's time zone, both ends included. Without one it is the whole
// course, from the first day something was counted. The steps grow with the period (a day, a week,
// a month), so an answer stays readable and a chart keeps bars wide enough to see.
//
// Rejected: a stored daily count (a second source that an erasure or a refund would have to
// correct), a comparison with the period before (a campaign peaks at its launch, so it would say
// "down" about every campaign), and where people came from (`arrivals.ts`: this answer is also mailed).

import { z } from 'zod';
import { notFound, UseCaseError } from '../errors.js';
import { can } from '../principal.js';
import { defineUseCase } from '../registry.js';
import type { TransactionContext } from '../ports.js';
import { DEFAULT_TIME_ZONE, IanaTimeZone, localDate, startOfLocalDay } from '../util/time-zone.js';
import { exampleId } from '../util/ids.js';
import { CampaignPhase, phaseOf } from './card.js';
import {
  CampaignGoal,
  CampaignKind,
  percentOf,
  Raised,
  visibleTarget,
  type Campaign,
} from './model.js';
import { courseSpan, courseSteps, tallyOf, undatedOf } from './tally.js';
import './ports.js';

const DAY_MS = 86_400_000;
/** The longest period one request may ask for, in days: ten years. */
export const RESULT_MAX_DAYS = 3_660;
/** Up to this many days the course is per day; up to `WEEKS_UP_TO` per week; beyond, per month. */
const DAYS_UP_TO = 92;
const WEEKS_UP_TO = 550;

const Count = z.number().int().nonnegative();
/** A calendar day, `YYYY-MM-DD`; a date that does not exist is refused. */
const Day = z.string().date();

/** Minor units. `net` can be negative: a period can return more than it received. */
const Money = z.object({
  net: z.number().int(),
  returned: Count,
  currency: z.string().regex(/^[A-Z]{3}$/),
});

const Counted = z.object({
  /** People who took part and still count, by their confirmation; a fundraiser's paid gifts. */
  participants: Count,
  /** A fundraiser only: paid minus returned, each by its own moment, and what was returned. */
  money: Money.nullable(),
});

export const CampaignCourse = Counted.extend({
  /** The first and last day of the period, both included, in `timeZone`. */
  from: Day,
  until: Day,
  timeZone: z.string(),
  /** How long a step is; the first and last can be shorter. Weeks start on Monday. */
  step: z.enum(['day', 'week', 'month']),
  /** The whole period without gaps, oldest first. */
  steps: z.array(Counted.extend({ from: Day, until: Day })),
  /** People in the total without a date: a starting count and erased people. In no period. */
  undated: Count,
});
export type CampaignCourse = z.infer<typeof CampaignCourse>;

export const CampaignResult = z.object({
  campaignId: z.string().guid(),
  kind: CampaignKind,
  /** The campaign's page, which holds its title (ADR 033 rule 1). */
  landingItemId: z.string().guid(),
  phase: CampaignPhase,
  /** The total now, as the public count: people, or a fundraiser's paid gifts. */
  participants: Count,
  /** A fundraiser only: what its paid gifts add up to. */
  raised: Raised.nullable(),
  goal: CampaignGoal.nullable(),
  /** The share of the target reached, in whole percents rounded down; null without a goal. */
  goalPercent: Count.nullable(),
  /** The goal the site shows now: the current milestone, or the target. */
  shownTarget: z.number().int().positive().nullable(),
  /** Null without the right to its source: `supporters:read`, or `donations:read` for money. */
  course: CampaignCourse.nullable(),
});
export type CampaignResult = z.infer<typeof CampaignResult>;

/** `date` moved by `days` on the calendar. */
const shift = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
const daysBetween = (from: string, until: string) =>
  Math.round((Date.parse(until) - Date.parse(from)) / DAY_MS) + 1;

/** The day after the step that holds `date` ends. */
function nextStep(date: string, step: CampaignCourse['step']): string {
  if (step === 'day') return shift(date, 1);
  const at = new Date(`${date}T00:00:00Z`);
  // Sunday is 0: Monday moves seven days on, Sunday one.
  if (step === 'week') return shift(date, 7 - ((at.getUTCDay() + 6) % 7));
  return new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 1))
    .toISOString()
    .slice(0, 10);
}

/** The period cut into steps: every step's first day, and the day after the period. */
export function courseDays(from: string, until: string) {
  const days = daysBetween(from, until);
  const step = days <= DAYS_UP_TO ? 'day' : days <= WEEKS_UP_TO ? 'week' : 'month';
  const end = shift(until, 1);
  const starts: string[] = [];
  for (let day = from; day < end; day = nextStep(day, step)) starts.push(day);
  return { step, starts, end } as const;
}

const refusePeriod = (why: 'order' | 'too-long') => {
  const message = `campaign.result.period.${why}`;
  return new UseCaseError('invalid_input', message, [{ path: 'from', message }]);
};

async function courseOf(
  ctx: TransactionContext,
  campaign: Campaign,
  period: { from?: string | undefined; until?: string | undefined },
  timeZone: string
): Promise<CampaignCourse> {
  const today = localDate(ctx.clock.now(), timeZone);
  let { from, until } = period;
  if (!from) {
    const span = await courseSpan(ctx, campaign);
    // The whole course of a campaign that is over ends with its last act, not with a year of
    // empty steps up to today.
    if (span && !until && phaseOf(campaign, ctx.clock.now()) === 'closed')
      until = localDate(span.last, timeZone);
    until ??= today;
    from = span ? localDate(span.first, timeZone) : until;
    if (from > until) from = until;
  }
  until ??= today;
  // A period someone asked for has an order and a limit; the whole course is as long as it is.
  if (from > until) throw refusePeriod('order');
  if ((period.from || period.until) && daysBetween(from, until) > RESULT_MAX_DAYS)
    throw refusePeriod('too-long');

  const { step, starts, end } = courseDays(from, until);
  const bounds = [...starts, end].map((d) => startOfLocalDay(d, timeZone));
  const counted = await courseSteps(ctx, campaign, bounds);
  const sum = (f: (c: (typeof counted)[number]) => number) => counted.reduce((n, c) => n + f(c), 0);
  const currency = counted[0]?.money?.currency;
  return {
    from,
    until,
    timeZone,
    step,
    participants: sum((c) => c.participants),
    money: currency
      ? {
          net: sum((c) => c.money?.net ?? 0),
          returned: sum((c) => c.money?.returned ?? 0),
          currency,
        }
      : null,
    steps: counted.map((c, i) => ({
      from: starts[i]!,
      until: shift(starts[i + 1] ?? end, -1),
      ...c,
    })),
    undated: undatedOf(campaign),
  };
}

/** The answer of `campaign.result.get`, for core code that mails the same figures. */
export async function campaignResultOf(
  ctx: TransactionContext,
  campaign: Campaign,
  period: { from?: string | undefined; until?: string | undefined },
  timeZone: string
): Promise<CampaignResult> {
  const tally = await tallyOf(ctx, campaign);
  const count = tally.raised?.amount ?? tally.participants;
  const source = campaign.kind === 'fundraiser' ? 'donations:read' : 'supporters:read';
  return {
    campaignId: campaign.id,
    kind: campaign.kind,
    landingItemId: campaign.landingItemId,
    phase: phaseOf(campaign, ctx.clock.now()),
    ...tally,
    goal: campaign.goal,
    goalPercent: campaign.goal ? percentOf(count, campaign.goal.target) : null,
    shownTarget: visibleTarget(campaign.goal, count),
    course: can(ctx.principal, source) ? await courseOf(ctx, campaign, period, timeZone) : null,
  };
}

export const getCampaignResult = defineUseCase({
  name: 'campaign.result.get',
  kind: 'query',
  requires: 'content:read',
  description:
    "Read the result of one campaign: the total now (the public count: people, or a fundraiser's paid gifts and money in minor units), its goal, and with `supporters:read` (a fundraiser: `donations:read`) its course over a period, per day, week or month. `from` and `until` are days, both included; without `from` the period starts at the first act, so leaving both out gives the whole course. `undated` people (a starting count, erased people) are in the total and in no period. `course` is null without the right to it. Numbers only, no names or addresses.",
  input: z
    .object({
      campaignId: z.string().guid(),
      from: Day.optional(),
      until: Day.optional(),
      timeZone: IanaTimeZone.default(DEFAULT_TIME_ZONE),
    })
    .strict(),
  output: CampaignResult,
  examples: [
    { input: { campaignId: exampleId(0xc1) } },
    { input: { campaignId: exampleId(0xc1), from: '2026-11-01', until: '2026-11-30' } },
  ],
  async handler(ctx, { campaignId, timeZone, ...period }) {
    const campaign = await ctx.campaigns.get(campaignId);
    if (!campaign) throw notFound('campaign');
    return campaignResultOf(ctx, campaign, period, timeZone);
  },
});
