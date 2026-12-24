// The closing report: the final result of a campaign, mailed to the team the morning after it
// closed (ADR 044 rule 1). `reportClosings` looks at what is closed now, once an hour per
// site, and puts each result in one outbox event with the day it was read; the subscriber mails
// that snapshot. So every recipient and every retry states the same figures, and the mail says of
// which day they are. The figures are `campaignResultOf`, the answer of the admin and the tool.
//
// The next morning, so the last day counts in full and a campaign closed by mistake and reopened
// the same day is no news. Once per closing: the row in `result_mails` and the event commit
// together, and a campaign that takes part again loses its row. What closed more than a week ago
// is marked without a mail, so a new installation, an import or a site that was suspended does not
// send a pile of old reports; neither does a campaign that counted nothing.
//
// Rejected: a job planned by `campaign.close` and by every change of the window (planning, moving
// and withdrawing it in four use cases, and nothing for campaigns that existed before), and
// reading the figures when each mail is made (two members would get two numbers).

import { z } from 'zod';
import { phaseOf } from '../campaigns/card.js';
import type { Campaign } from '../campaigns/model.js';
import { campaignResultOf, CampaignResult } from '../campaigns/result.js';
import '../campaigns/ports.js';
import '../content/ports.js';
import { active } from '../entitlements/guards.js';
import type { TransactionContext } from '../ports.js';
import { grants } from '../principal.js';
import '../theme/ports.js';
import { IanaTimeZone, localDate, wallClock } from '../util/time-zone.js';
import { renderClosingMail } from './closing-mail.js';
import {
  resultMailSource,
  resultMailSubscriber,
  type ResultMailDeps,
  type ResultMailKind,
} from './deliver.js';
import { NEWS_FOR_MS } from './model.js';
import './ports.js';

export const CAMPAIGN_CLOSING_REPORTED = 'campaign.closing.reported';
export const CLOSING_MAIL_SUBSCRIBER = 'campaign.closing.mail';

/** The hour of the site's day from which a report goes out. */
const FROM_HOUR = 8;
const PAGE = 100;

export const ClosingReport = z.object({
  /** The landing page's title per locale; empty when the page is in the trash. */
  title: z.record(z.string(), z.string()),
  /** The day the figures were read, in the site's time zone. */
  day: z.string().date(),
  timeZone: IanaTimeZone,
  result: CampaignResult,
});
export type ClosingReport = z.infer<typeof ClosingReport>;

/**
 * When a closed campaign closed. Its window's end when that came first; otherwise the last write,
 * which is the closing or archiving itself (the row keeps no moment of its own for closing).
 */
function closedAt({ participation, archivedAt, updatedAt }: Campaign, now: Date): Date {
  const end = participation.closesAt ? new Date(participation.closesAt) : null;
  const written = new Date(updatedAt);
  if (!end || end > now) return written;
  const byHand = participation.state === 'closed' || archivedAt !== null;
  return byHand && written < end ? written : end;
}

/** Report every campaign of this site that closed before today and was not reported yet. */
export async function reportClosings(ctx: TransactionContext): Promise<number> {
  if (!active(ctx.principal)) return 0;
  const { timeZone } = (await ctx.siteSettings.general()).value;
  const now = ctx.clock.now();
  const today = localDate(now, timeZone);
  const morning = Number(wallClock(now, timeZone).slice(11, 13)) >= FROM_HOUR;
  const recorded = await ctx.resultMails.recorded('closing');
  let reported = 0;
  for (const archived of [false, true])
    for (let offset = 0; ; offset += PAGE) {
      const campaigns = await ctx.campaigns.list({ archived }, offset, PAGE);
      for (const campaign of campaigns)
        if (phaseOf(campaign, now) !== 'closed') {
          if (recorded.has(campaign.id)) await ctx.resultMails.forget('closing', campaign.id);
        } else if (morning && !recorded.has(campaign.id)) {
          const at = closedAt(campaign, now);
          if (localDate(at, timeZone) >= today) continue;
          if (!(await ctx.resultMails.record('closing', campaign.id, now))) continue;
          if (now.getTime() - at.getTime() > NEWS_FOR_MS) continue;
          if (await publishReport(ctx, campaign, today, timeZone)) reported++;
        }
      if (campaigns.length < PAGE) break;
    }
  return reported;
}

async function publishReport(
  ctx: TransactionContext,
  campaign: Campaign,
  day: string,
  timeZone: string
): Promise<boolean> {
  const result = await campaignResultOf(ctx, campaign, {}, timeZone);
  if (result.participants <= campaign.startingCount) return false;
  const item = await ctx.content.get(campaign.landingItemId);
  const report: ClosingReport = { title: item?.title ?? {}, day, timeZone, result };
  await ctx.events.publish({
    id: ctx.ids.next(),
    tenantId: ctx.principal.tenantId,
    type: CAMPAIGN_CLOSING_REPORTED,
    occurredAt: ctx.clock.now(),
    actor: ctx.principal.actor,
    props: { ...report },
  });
  return true;
}

/**
 * The mail of a report. The course is left out without the right to its source (rule 2), as on the
 * screen.
 */
const CLOSING_MAIL: ResultMailKind<ClosingReport> = {
  mail: 'closing',
  subscriber: CLOSING_MAIL_SUBSCRIBER,
  event: CAMPAIGN_CLOSING_REPORTED,
  report: ClosingReport,
  render(report, recipient) {
    const { result } = report;
    const source = result.kind === 'fundraiser' ? 'donations:read' : 'supporters:read';
    return renderClosingMail({
      ...recipient,
      report: grants(recipient.capabilities, source)
        ? report
        : { ...report, result: { ...result, course: null } },
      resultUrl: recipient.admin(`/campaigns/${result.campaignId}/result`),
    });
  },
};

export const closingMailSource = (deps: ResultMailDeps) => resultMailSource(CLOSING_MAIL, deps);
export const closingMailSubscriber = (deps: ResultMailDeps) =>
  resultMailSubscriber(CLOSING_MAIL, deps);
