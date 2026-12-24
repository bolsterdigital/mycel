// The month report: what came in and what went in the month before, per campaign, list and stream of
// money, mailed to the team on the first morning of the month (ADR 044 rule 1). `reportMonth` looks
// once an hour per site and puts the figures in one outbox event with the day they were read; the
// subscriber mails that snapshot, so every recipient and every retry states the same.
//
// The figures are the answers the admin and the tools give, asked for the calendar month in the
// site's time zone: `campaignResultOf` for a campaign, `peoplePerList` for a list,
// `donationSummaryOf` for money. A total beside them is of the day of the report and labelled so.
//
// Once per month: the row `month` and `YYYY-MM` in `result_mails` commits with the event. A month in
// which nothing happened gets the row and no event, so it is looked at once. After a week the month
// is no news and stays unreported; that needs no row, because the date alone says it.
//
// Each figure goes only to who may read its source: a campaign's month and the lists to
// `supporters:read`, a fundraiser's month and the money to `donations:read`. A member for whom
// nothing is left gets no mail.
//
// Rejected: `supporter.activity.get` for the lists (its window is 30 days, not a month), a
// comparison with the month before (a campaign peaks at its launch and would read as a decline ever
// after), and the totals alone for who may read content only (they say nothing about the month).

import { z } from 'zod';
import type { Campaign } from '../campaigns/model.js';
import { campaignResultOf, CampaignResult } from '../campaigns/result.js';
import '../campaigns/ports.js';
import '../content/ports.js';
import { active } from '../entitlements/guards.js';
import { Currency } from '../money/model.js';
import '../money/ports.js';
import { donationSummaryOf, type DonationSummary } from '../money/reporting/summary.js';
import type { TransactionContext } from '../ports.js';
import { grants, type Capability } from '../principal.js';
import { peoplePerList } from '../supporters/activity.js';
import '../supporters/ports.js';
import '../theme/ports.js';
import { IanaTimeZone, localDate, monthStart, startOfLocalDay } from '../util/time-zone.js';
import {
  resultMailSource,
  resultMailSubscriber,
  type ResultMailDeps,
  type ResultMailKind,
} from './deliver.js';
import { NEWS_FOR_MS, isMorning } from './model.js';
import { renderMonthMail } from './month-mail.js';
import './ports.js';

export const MONTH_REPORTED = 'tenant.month.reported';
export const MONTH_MAIL_SUBSCRIBER = 'tenant.month.mail';

const PAGE = 100;

const Count = z.number().int().nonnegative();
const Subscriptions = z.object({ started: Count, stopped: Count, running: Count });

export const MonthReport = z.object({
  /** The month reported, `YYYY-MM`. */
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  /** The day the figures were read, in the site's time zone; totals are of this day. */
  day: z.string().date(),
  timeZone: IanaTimeZone,
  /** Campaigns that counted something or gave money back in the month; `course` is the month. */
  campaigns: z.array(
    z.object({
      /** The landing page's title per locale; empty when the page is in the trash. */
      title: z.record(z.string(), z.string()),
      result: CampaignResult,
    })
  ),
  /** Lists with a join or leave in the month, and their confirmed members now. */
  lists: z.array(z.object({ list: z.string(), joined: Count, left: Count, members: Count })),
  money: z.object({
    /** Per currency with money in the month: paid minus returned, what was returned, payments. */
    received: z.array(
      z.object({ currency: Currency, net: z.number().int(), returned: Count, gifts: Count })
    ),
    donations: Subscriptions,
    memberships: Subscriptions,
  }),
});
export type MonthReport = z.infer<typeof MonthReport>;

/** Report the month before this one, once, from its first morning up to a week after it ended. */
export async function reportMonth(ctx: TransactionContext): Promise<number> {
  if (!active(ctx.principal)) return 0;
  const { timeZone } = (await ctx.siteSettings.general()).value;
  const now = ctx.clock.now();
  const day = localDate(now, timeZone);
  const next = monthStart(day, 0);
  const end = startOfLocalDay(next, timeZone);
  if (!isMorning(now, timeZone) || now.getTime() - end.getTime() > NEWS_FOR_MS) return 0;
  const first = monthStart(day, -1);
  const month = first.slice(0, 7);
  if (!(await ctx.resultMails.record('month', month, now))) return 0;

  // The ports include their last moment, and midnight belongs to the next month.
  const last = new Date(end.getTime() - 1);
  const report: MonthReport = {
    month,
    day,
    timeZone,
    campaigns: await campaignsOf(ctx, first, localDate(last, timeZone), timeZone),
    lists: await listsOf(ctx, startOfLocalDay(first, timeZone), last),
    money: moneyOf(await donationSummaryOf(ctx, last, timeZone)),
  };
  if (isEmpty(report)) return 0;
  await ctx.events.publish({
    id: ctx.ids.next(),
    tenantId: ctx.principal.tenantId,
    type: MONTH_REPORTED,
    occurredAt: now,
    actor: ctx.principal.actor,
    props: { ...report },
  });
  return 1;
}

/** Every campaign that counted something in the month, also one that closed or was archived since. */
async function campaignsOf(ctx: TransactionContext, from: string, until: string, zone: string) {
  const found: MonthReport['campaigns'] = [];
  const look = async (campaign: Campaign) => {
    const result = await campaignResultOf(ctx, campaign, { from, until }, zone);
    if (!result.course?.participants && !result.course?.money?.returned) return;
    const item = await ctx.content.get(campaign.landingItemId);
    found.push({ title: item?.title ?? {}, result });
  };
  for (const archived of [false, true])
    for (let offset = 0; ; offset += PAGE) {
      const campaigns = await ctx.campaigns.list({ archived }, offset, PAGE);
      for (const campaign of campaigns) await look(campaign);
      if (campaigns.length < PAGE) break;
    }
  return found.sort(
    (a, b) =>
      b.result.course!.participants - a.result.course!.participants ||
      a.result.campaignId.localeCompare(b.result.campaignId)
  );
}

async function listsOf(ctx: TransactionContext, from: Date, until: Date) {
  const rows: MonthReport['lists'] = [];
  for (const [list, { joined, left }] of peoplePerList(
    await ctx.supporters.listChanges(from, until)
  ))
    rows.push({
      list,
      joined: joined.size,
      left: left.size,
      members: await ctx.supporters.countMembers(list),
    });
  return rows.sort((a, b) => b.joined - a.joined || a.list.localeCompare(b.list));
}

/** The month of a summary that ends with it. */
function moneyOf({ currencies, activity, running }: DonationSummary): MonthReport['money'] {
  const subscriptions = ({
    started,
    stopped,
  }: DonationSummary['activity']['month']['donation']) => ({
    started,
    stopped: Object.values(stopped).reduce((n, count) => n + count, 0),
  });
  return {
    received: currencies
      .filter(({ month }) => month.gifts || month.returned)
      .map(({ currency, month }) => ({ currency, ...month })),
    donations: { ...subscriptions(activity.month.donation), running: running.donations },
    memberships: { ...subscriptions(activity.month.membership), running: running.memberships },
  };
}

const moved = ({ started, stopped }: z.infer<typeof Subscriptions>) => started + stopped > 0;

const isEmpty = ({ campaigns, lists, money }: MonthReport): boolean =>
  !campaigns.length &&
  !lists.length &&
  !money.received.length &&
  !moved(money.donations) &&
  !moved(money.memberships);

/** The report as this member may read it: what comes from a source they have no right to is out. */
export function monthFor(report: MonthReport, capabilities: readonly Capability[]): MonthReport {
  const people = grants(capabilities, 'supporters:read');
  const money = grants(capabilities, 'donations:read');
  const none = { started: 0, stopped: 0, running: 0 };
  return {
    ...report,
    campaigns: report.campaigns.filter(({ result }) =>
      result.kind === 'fundraiser' ? money : people
    ),
    lists: people ? report.lists : [],
    money: money ? report.money : { received: [], donations: none, memberships: none },
  };
}

const MONTH_MAIL: ResultMailKind<MonthReport> = {
  mail: 'month',
  subscriber: MONTH_MAIL_SUBSCRIBER,
  event: MONTH_REPORTED,
  report: MonthReport,
  render(whole, recipient) {
    const report = monthFor(whole, recipient.capabilities);
    if (isEmpty(report)) return null;
    return renderMonthMail({ ...recipient, report, resultUrl: recipient.admin('') });
  },
};

export const monthMailSource = (deps: ResultMailDeps) => resultMailSource(MONTH_MAIL, deps);
export const monthMailSubscriber = (deps: ResultMailDeps) => resultMailSubscriber(MONTH_MAIL, deps);
