// The milestone: a mail to the team within the hour after a campaign's count reached a milestone or
// the goal itself (ADR 044 rule 1). `reportMilestones` looks once an hour per site at what each
// campaign counts, which is the public count of ADR 033 rule 8 and never a visit (ADR 044 rule 10),
// and puts the step and `campaignResultOf` in one outbox event; the subscriber mails that snapshot.
//
// Once per step: the row `<campaign>:<step>` in `result_mails` and the event commit together and
// the row stays, so a count that drops and climbs again is no second mail. A run that finds
// several steps reached reports the highest and marks the others: the mail states the count,
// so the lower ones say nothing more.
//
// No old steps. A step is news when the count of a week ago was still under it, which the dates of
// the acts say: what was reached before this mail existed, during a long suspension or by an
// import with its own dates is marked without a mail, and so is a step under the starting count,
// which has no date and counts as old. A step an editor puts under the count was reached by
// nobody; `settleMovedSteps` marks it in the same transaction as the change.
//
// Rejected: looking at every confirmed act (each signature would wait for the count of all
// others), marking everything the first run finds (a campaign that starts well in its first
// hour would lose its first step), and one mail per step in the same run.

import { z } from 'zod';
import { phaseOf } from '../campaigns/card.js';
import type { Campaign, CampaignGoal, Tally } from '../campaigns/model.js';
import { campaignResultOf, CampaignResult } from '../campaigns/result.js';
import { courseSteps, tallies, tallyOf } from '../campaigns/tally.js';
import '../campaigns/ports.js';
import '../content/ports.js';
import { active } from '../entitlements/guards.js';
import type { TransactionContext } from '../ports.js';
import '../theme/ports.js';
import { IanaTimeZone, localDate } from '../util/time-zone.js';
import {
  resultMailSource,
  resultMailSubscriber,
  type ResultMailDeps,
  type ResultMailKind,
} from './deliver.js';
import { renderMilestoneMail } from './milestone-mail.js';
import { NEWS_FOR_MS } from './model.js';
import './ports.js';

export const CAMPAIGN_MILESTONE_REACHED = 'campaign.milestone.reached';
export const MILESTONE_MAIL_SUBSCRIBER = 'campaign.milestone.mail';

const PAGE = 100;

export const MilestoneReport = z.object({
  /** The landing page's title per locale; empty when the page is in the trash. */
  title: z.record(z.string(), z.string()),
  /** The day the figures were read, in the site's time zone. */
  day: z.string().date(),
  timeZone: IanaTimeZone,
  /** The step that was reached, in the unit of the goal. */
  step: z.number().int().positive(),
  /** The first step above the count; null when the goal itself is reached. */
  next: z.number().int().positive().nullable(),
  /** Without its course, which has a right of its own and is not in this mail. */
  result: CampaignResult.extend({ course: z.null() }),
});
export type MilestoneReport = z.infer<typeof MilestoneReport>;

/** What a goal is measured against: money for a fundraiser, else people. */
const countOf = ({ raised, participants }: Tally): number => raised?.amount ?? participants;
const stepsOf = (goal: CampaignGoal | null): number[] =>
  goal ? [...goal.milestones, goal.target] : [];
const reachedBy = (goal: CampaignGoal | null, count: number): number[] =>
  stepsOf(goal).filter((step) => step <= count);

const subjectOf = (campaign: Campaign, step: number) => `${campaign.id}:${step}`;

/** What the campaign counts of the acts of the last week, in the unit of its goal. */
async function countedLately(ctx: TransactionContext, campaign: Campaign, now: Date) {
  // The last bound is not included, and an act of this very moment is.
  const week = [new Date(now.getTime() - NEWS_FOR_MS), new Date(now.getTime() + 1)];
  const [lately] = await courseSteps(ctx, campaign, week);
  return lately?.money?.net ?? lately?.participants ?? 0;
}

/** Report the highest step each campaign of this site reached and that was not reported yet. */
export async function reportMilestones(ctx: TransactionContext): Promise<number> {
  if (!active(ctx.principal)) return 0;
  const now = ctx.clock.now();
  const recorded = await ctx.resultMails.recorded('milestone');
  let reported = 0;
  for (let offset = 0; ; offset += PAGE) {
    const campaigns = await ctx.campaigns.list({ archived: false }, offset, PAGE);
    // Nobody took part yet in one that never opened, and its goal is still being written.
    const watched = campaigns.filter((c) => c.goal && phaseOf(c, now) !== 'upcoming');
    const counted = await tallies(ctx, watched);
    for (const campaign of watched) {
      const count = countOf(counted.get(campaign.id)!);
      const steps = reachedBy(campaign.goal, count).filter(
        (step) => !recorded.has(subjectOf(campaign, step))
      );
      const highest = steps.at(-1);
      if (highest === undefined) continue;
      let first = false;
      for (const step of steps)
        first = await ctx.resultMails.record('milestone', subjectOf(campaign, step), now);
      // `first` is about the highest now: another worker that marked it also reports it.
      if (!first || count - (await countedLately(ctx, campaign, now)) >= highest) continue;
      await publishReport(ctx, campaign, highest);
      reported++;
    }
    if (campaigns.length < PAGE) break;
  }
  return reported;
}

async function publishReport(ctx: TransactionContext, campaign: Campaign, step: number) {
  const { timeZone } = (await ctx.siteSettings.general()).value;
  const result = await campaignResultOf(ctx, campaign, {}, timeZone);
  const item = await ctx.content.get(campaign.landingItemId);
  const report: MilestoneReport = {
    title: item?.title ?? {},
    day: localDate(ctx.clock.now(), timeZone),
    timeZone,
    step,
    next: stepsOf(campaign.goal).find((s) => s > countOf(result)) ?? null,
    result: { ...result, course: null },
  };
  await ctx.events.publish({
    id: ctx.ids.next(),
    tenantId: ctx.principal.tenantId,
    type: CAMPAIGN_MILESTONE_REACHED,
    occurredAt: ctx.clock.now(),
    actor: ctx.principal.actor,
    props: { ...report },
  });
}

/**
 * Mark the steps that a change of the goal or the starting count puts under the count. A step the
 * count had already reached before the change stays for the next run to report.
 */
export async function settleMovedSteps(
  ctx: TransactionContext,
  before: Campaign,
  after: Campaign
): Promise<void> {
  if (phaseOf(after, ctx.clock.now()) === 'upcoming') return;
  const earned = new Set(reachedBy(before.goal, countOf(await tallyOf(ctx, before))));
  for (const step of reachedBy(after.goal, countOf(await tallyOf(ctx, after))))
    if (!earned.has(step))
      await ctx.resultMails.record('milestone', subjectOf(after, step), ctx.clock.now());
}

const MILESTONE_MAIL: ResultMailKind<MilestoneReport> = {
  mail: 'milestone',
  subscriber: MILESTONE_MAIL_SUBSCRIBER,
  event: CAMPAIGN_MILESTONE_REACHED,
  report: MilestoneReport,
  render: (report, recipient) =>
    renderMilestoneMail({
      ...recipient,
      report,
      resultUrl: recipient.admin(`/campaigns/${report.result.campaignId}/result`),
    }),
};

export const milestoneMailSource = (deps: ResultMailDeps) => resultMailSource(MILESTONE_MAIL, deps);
export const milestoneMailSubscriber = (deps: ResultMailDeps) =>
  resultMailSubscriber(MILESTONE_MAIL, deps);
