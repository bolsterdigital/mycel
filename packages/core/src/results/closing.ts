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
import type { ConfirmationMailDeps } from '../mailing/confirmation.js';
import { recipientIntentKey, sendOnce, type MailSource } from '../mailing/send-attempts.js';
import '../operators/ports.js';
import type { OperatorPreferences } from '../operators/preferences.js';
import type { Subscriber, TransactionContext } from '../ports.js';
import { grants, systemPrincipal } from '../principal.js';
import '../theme/ports.js';
import { IanaTimeZone, localDate, wallClock } from '../util/time-zone.js';
import { renderClosingMail } from './closing-mail.js';
import './ports.js';

export const CAMPAIGN_CLOSING_REPORTED = 'campaign.closing.reported';
export const CLOSING_MAIL_SUBSCRIBER = 'campaign.closing.mail';

/** The hour of the site's day from which a report goes out. */
const FROM_HOUR = 8;
/** What closed longer ago than this is marked without a mail. */
const NEWS_FOR_MS = 7 * 24 * 60 * 60 * 1000;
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

export type ClosingMailDeps = ConfirmationMailDeps & {
  /** The recipient's language; `operators` is no tenant data, so no use case can read it. */
  preferencesOf(operatorId: string): Promise<OperatorPreferences>;
};

/**
 * One member's mail for a report, or null when they get none: no verified address, no right to
 * read the campaign, no longer a member, or switched off. Read when the mail is made, so a change
 * between the report and the mail counts. The course is left out without the right to its source
 * (rule 2), as on the screen.
 */
export function closingMailSource(deps: ClosingMailDeps): MailSource {
  return async (event, key) => {
    const prefix = `${CLOSING_MAIL_SUBSCRIBER}:`;
    const suffix = `:${event.id}`;
    if (!key?.startsWith(prefix) || !key.endsWith(suffix)) return null;
    const operatorId = key.slice(prefix.length, key.length - suffix.length);
    const parsed = ClosingReport.safeParse(event.props);
    if (!parsed.success) return null;
    if (deps.access && (await deps.access(event.tenantId)).status === 'suspended') return null;
    const system = systemPrincipal(event.tenantId, CLOSING_MAIL_SUBSCRIBER);
    const inbox = await deps.uow.run(system, async (ctx) => {
      const off = await ctx.resultMails.off(operatorId);
      return off && !off.includes('closing') ? ctx.members.verifiedInbox(operatorId) : null;
    });
    if (!inbox || !grants(inbox.capabilities, 'content:read')) return null;
    const tenant = await deps.tenants.findById(event.tenantId);
    if (!tenant) throw new Error(`tenant ${event.tenantId} not found`);
    const { result } = parsed.data;
    const source = result.kind === 'fundraiser' ? 'donations:read' : 'supporters:read';
    const admin = (path: string) =>
      new URL(`/admin/${tenant.slug}${path}`, deps.platform.platformOrigin).href;
    return renderClosingMail({
      report: grants(inbox.capabilities, source)
        ? parsed.data
        : { ...parsed.data, result: { ...result, course: null } },
      locale: (await deps.preferencesOf(operatorId)).uiLocale ?? tenant.defaultLocale,
      defaultLocale: tenant.defaultLocale,
      tenantName: tenant.name,
      resultUrl: admin(`/campaigns/${result.campaignId}/result`),
      settingsUrl: admin('/profiel'),
      from: deps.from,
      to: inbox.email,
    });
  };
}

/** Mails a report to every member who gets it, each with an intent of their own (`sendOnce`). */
export function closingMailSubscriber(deps: ClosingMailDeps): Subscriber {
  const source = closingMailSource(deps);
  return {
    name: CLOSING_MAIL_SUBSCRIBER,
    types: [CAMPAIGN_CLOSING_REPORTED],
    async handle(event) {
      const system = systemPrincipal(event.tenantId, CLOSING_MAIL_SUBSCRIBER);
      const members = await deps.uow.run(system, (ctx) => ctx.members.list());
      for (const { operatorId } of members) {
        const key = recipientIntentKey(CLOSING_MAIL_SUBSCRIBER, operatorId, event.id);
        const message = await source(event, key);
        if (message) await sendOnce(deps, event, CLOSING_MAIL_SUBSCRIBER, message, key);
      }
    },
  };
}
