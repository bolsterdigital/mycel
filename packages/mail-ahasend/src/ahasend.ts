// AhaSend adapter for bulk mail (ADR 010 rules 7 and 8): a newsletter goes out from the account of
// its site (accounts.ts), over the site's own domain (domains.ts), and bounces and complaints are
// read back from that account.
//
// Sending uses no `Idempotency-Key`. AhaSend keeps a key for 24 hours, answers a refused send with
// the same refusal as long as it does (measured on 2027-01-01: a domain whose records came back
// would stay refused), and refuses another body under it, while a retried newsletter is built anew
// with a freshly signed unsubscribe link. An attempt without an outcome is looked up in the listing
// instead, as with TEM (core/mailing/send-attempts.ts).
//
// The daily limit on marketing mail is in no answer of the API, and mail above it waits about a day
// and then expires, so Mycel keeps its own ceiling below it: `MARKETING_DAILY_MAX` until the hoster
// raises `mail.bulk_per_day` for the site (docs/reference/mail.md).

import {
  MailRefusedError,
  normalizeEmail,
  type MailMessage,
  type MailOutcome,
  type MailWindow,
  type Mailer,
  type SendingDomainProvider,
  type SiteMailAccount,
  type SiteMailFeedback,
} from '@mycel/core';
import { AhaSendError, call, list } from './client.js';
import { AhaSendDomains, type AhaSendDomainsConfig } from './domains.js';

/** What AhaSend advises a new account to start with. */
export const MARKETING_DAILY_MAX = 100;

/** The exact reason of a suppression that a reader's complaint made. */
export const COMPLAINT_REASON = 'FBL Complaint Report';

/**
 * How long AhaSend is asked to keep who got which mail, in days: the maximum of its API, for late
 * complaints. The plan decides what it gives: 14 days on 2027-01-01, without an error.
 */
const METADATA_DAYS = 30;

/**
 * The classifications that say the address takes no mail. AhaSend's list is open and the rest is
 * about the mail or the sender (`PolicyRelated`, `AuthenticationFailed`, spam, a full mailbox, no
 * classification at all): a sender on a blocklist gets those for every reader, and counting them
 * would empty the list.
 */
const DEAD_ADDRESS = new Set(['InvalidRecipient', 'BadDomain', 'InactiveMailbox']);

/** The parts of AhaSend's `MessageSummary` read here. */
export interface AhaSendMessage {
  id: string;
  recipient: string;
  created_at: string;
  updated_at?: string | null;
  bounce_classification?: string | null;
}
const isMessage = (row: unknown): row is AhaSendMessage => {
  const r = row as Partial<AhaSendMessage> | null;
  return !!r?.id && !!r.recipient && !!r.created_at;
};

interface Suppression {
  email: string;
  reason: string;
  created_at: string;
}
const isSuppression = (row: unknown): row is Suppression => {
  const r = row as Partial<Suppression> | null;
  return !!r?.email && typeof r.reason === 'string' && !!r.created_at;
};

/**
 * Whether AhaSend took nothing for a reason that waiting or the hoster can mend: the key, the
 * credit, a paused account or domain, too many requests, or DNS records that are gone. A 5xx never
 * counts, nor does any other 4xx: that is about the message.
 */
export const refusesAccount = (status: number, body: string): boolean =>
  [401, 402, 403, 429].includes(status) ||
  (status === 400 && /dns records are not valid/i.test(body));

export function buildSendBody(message: MailMessage): Record<string, unknown> {
  return {
    from: message.from,
    recipients: [message.to],
    ...(message.replyTo && { reply_to: message.replyTo }),
    subject: message.subject,
    text_content: message.text,
    html_content: message.html,
    ...(message.headers && Object.keys(message.headers).length > 0 && { headers: message.headers }),
    // Opens and clicks are not followed (ADR 042); the content is not kept at the provider.
    tracking: { open: false, click: false },
    retention: { metadata: METADATA_DAYS, data: 0 },
  };
}

const range = ({ since, until }: MailWindow) => ({
  from_time: since.toISOString(),
  to_time: until.toISOString(),
});

export class AhaSendMailer implements Mailer, SiteMailFeedback {
  constructor(private readonly config: AhaSendDomainsConfig) {
    if (!config.parent.accountId || !config.parent.apiKey)
      throw new Error('the AhaSend mailer needs an account id and an API key');
  }

  /** The sending domains of one site. */
  domainsOf(tenantId: string): SendingDomainProvider {
    return new AhaSendDomains(this.config, tenantId);
  }

  async send(
    message: MailMessage,
    _key: string,
    tenantId: string
  ): Promise<{ providerId: string }> {
    const account = await this.config.accounts.get(tenantId);
    if (!account) throw new MailRefusedError('this site has no account at AhaSend');
    let answer: { data?: { id?: unknown; error?: unknown }[] };
    try {
      answer = (await call(this.config, account.secret, `${account.accountId}/messages`, {
        method: 'POST',
        body: buildSendBody(message),
      })) as typeof answer;
    } catch (e) {
      if (e instanceof AhaSendError && refusesAccount(e.status, e.body))
        throw new MailRefusedError(e.message);
      throw e;
    }
    const sent = answer.data?.[0];
    if (sent?.error) throw new Error(`AhaSend did not take the mail: ${String(sent.error)}`);
    return { providerId: typeof sent?.id === 'string' ? sent.id : '' };
  }

  async lookup(
    message: MailMessage,
    window: MailWindow,
    tenantId: string
  ): Promise<{ providerIds: string[] } | null> {
    const account = await this.config.accounts.get(tenantId);
    if (!account) return null;
    const found = await this.#messages(account, {
      recipient: message.to.email,
      subject: message.subject,
      ...range(window),
    });
    return found && { providerIds: found.map((m) => m.id) };
  }

  async outcomesOf(tenantId: string, window: MailWindow): Promise<MailOutcome[] | null> {
    const account = await this.config.accounts.get(tenantId);
    if (!account) return [];
    const [bounced, suppressed] = await Promise.all([
      this.#messages(account, { status: 'Bounced', ...range(window) }),
      list(
        this.config,
        account.secret,
        `${account.accountId}/suppressions`,
        range(window),
        isSuppression
      ),
    ]);
    if (!bounced || !suppressed) return null;
    const outcomes: MailOutcome[] = bounced
      .filter((m) => DEAD_ADDRESS.has(m.bounce_classification ?? ''))
      .map((m) => ({
        providerId: m.id,
        kind: 'bounced',
        recipient: m.recipient,
        at: new Date(m.updated_at ?? m.created_at),
      }));
    for (const { email, reason, created_at } of suppressed) {
      if (reason !== COMPLAINT_REASON) continue;
      const mail = await this.#lastBefore(account, email, new Date(created_at));
      if (mail === null) return null;
      if (mail)
        outcomes.push({
          providerId: mail.id,
          kind: 'complained',
          recipient: email,
          at: new Date(created_at),
        });
    }
    return outcomes;
  }

  /**
   * The mail a complaint is counted at: AhaSend names the address and not the mail, so it is the
   * last one this account sent there before the complaint. An estimate. Undefined when AhaSend no
   * longer lists one, null when it cannot say.
   */
  async #lastBefore(
    account: SiteMailAccount,
    email: string,
    at: Date
  ): Promise<AhaSendMessage | undefined | null> {
    const since = new Date(at.getTime() - METADATA_DAYS * 24 * 60 * 60 * 1000);
    const sent = await this.#messages(account, {
      recipient: email,
      ...range({ since, until: at }),
    });
    return (
      sent &&
      sent
        .filter((m) => normalizeEmail(m.recipient) === normalizeEmail(email))
        .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0]
    );
  }

  #messages(account: SiteMailAccount, query: Record<string, string>) {
    return list(this.config, account.secret, `${account.accountId}/messages`, query, isMessage);
  }
}
