// How a result mail gets from its outbox event to the team: one mail per member who may read it,
// each with an intent of its own (`sendOnce`). What differs per mail is its event, its schema and
// its words, so a mail is one `ResultMailKind` and the rules about who gets it are stated once.
// Everything about the recipient is read when the mail is made, so a change between the report and
// the mail counts.
//
// Rejected: this per mail (the checks of who may read what would drift apart).

import type { z } from 'zod';
import type { ConfirmationMailDeps } from '../mailing/confirmation.js';
import type { MailAddress, MailMessage } from '../mailing/ports.js';
import { recipientIntentKey, sendOnce, type MailSource } from '../mailing/send-attempts.js';
import '../operators/ports.js';
import type { OperatorPreferences } from '../operators/preferences.js';
import type { Subscriber } from '../ports.js';
import { grants, systemPrincipal, type Capability } from '../principal.js';
import { siteAdminUrl } from '../tenants/url.js';
import type { ResultMail } from './model.js';
import './ports.js';

export type ResultMailDeps = ConfirmationMailDeps & {
  /** The recipient's language; `operators` is no tenant data, so no use case can read it. */
  preferencesOf(operatorId: string): Promise<OperatorPreferences>;
};

/** What a mail knows about the member it goes to and the site it comes from. */
export interface ResultMailRecipient {
  /** The rights of this member: a figure from a guarded source is left out without its right. */
  capabilities: readonly Capability[];
  locale: string;
  defaultLocale: string;
  tenantName: string;
  /** An address in the admin of this site. */
  admin(path: string): string;
  /** Where this member switches the mail off. */
  settingsUrl: string;
  from: MailAddress;
  to: string;
}

export interface ResultMailKind<Report> {
  /** The choice on the member's profile that switches it off. */
  mail: ResultMail;
  /** The subscriber's name, also the prefix of its intents. */
  subscriber: string;
  /** The outbox event, whose props are the report. */
  event: string;
  report: z.ZodType<Report>;
  /** Null when nothing in the report is for this member. */
  render(report: Report, recipient: ResultMailRecipient): MailMessage | null;
}

/**
 * One member's mail for a report, or null when they get none: no verified address, no right to
 * read content, no longer a member, switched off, or nothing in it that they may read.
 */
export function resultMailSource<Report>(
  { mail, subscriber, report, render }: ResultMailKind<Report>,
  deps: ResultMailDeps
): MailSource {
  return async (event, key) => {
    const prefix = `${subscriber}:`;
    const suffix = `:${event.id}`;
    if (!key?.startsWith(prefix) || !key.endsWith(suffix)) return null;
    const operatorId = key.slice(prefix.length, key.length - suffix.length);
    const parsed = report.safeParse(event.props);
    if (!parsed.success) return null;
    if (deps.access && (await deps.access(event.tenantId)).status === 'suspended') return null;
    const inbox = await deps.uow.run(systemPrincipal(event.tenantId, subscriber), async (ctx) => {
      const off = await ctx.resultMails.off(operatorId);
      return off && !off.includes(mail) ? ctx.members.verifiedInbox(operatorId) : null;
    });
    if (!inbox || !grants(inbox.capabilities, 'content:read')) return null;
    const tenant = await deps.tenants.findById(event.tenantId);
    if (!tenant) throw new Error(`tenant ${event.tenantId} not found`);
    const admin = (path: string) => `${siteAdminUrl(deps.platform, tenant.slug)}${path}`;
    return render(parsed.data, {
      capabilities: inbox.capabilities,
      locale: (await deps.preferencesOf(operatorId)).uiLocale ?? tenant.defaultLocale,
      defaultLocale: tenant.defaultLocale,
      tenantName: tenant.name,
      admin,
      settingsUrl: admin('/profiel'),
      from: deps.from,
      to: inbox.email,
    });
  };
}

/** Mails a report to every member who gets it. */
export function resultMailSubscriber<Report>(
  kind: ResultMailKind<Report>,
  deps: ResultMailDeps
): Subscriber {
  const source = resultMailSource(kind, deps);
  return {
    name: kind.subscriber,
    types: [kind.event],
    async handle(event) {
      const system = systemPrincipal(event.tenantId, kind.subscriber);
      const members = await deps.uow.run(system, (ctx) => ctx.members.list());
      for (const { operatorId } of members) {
        const key = recipientIntentKey(kind.subscriber, operatorId, event.id);
        const message = await source(event, key);
        if (message) await sendOnce(deps, event, kind.subscriber, message, key);
      }
    },
  };
}
