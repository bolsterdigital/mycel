// Development mailer: prints the message instead of sending it, so the double opt-in link can be
// followed from the terminal, and with `spoolDir` set also writes each message as JSON so a test
// can follow it (the e2e signup flow). Never selected in production: compose refuses
// MAILER=console and MAIL_SPOOL_DIR there. `lookup` lists what it printed for the recipient and
// subject in the window, so the send-once protocol behaves here as it does against a provider.
// An address that starts with `bounce+` bounces and one that starts with `complaint+` reports the
// mail, so what follows from that can be tried without a provider.
//
// It also pretends to manage sending domains (`SendingDomainProvider`), so a site's own domain
// can be set up and tried without a provider: a new domain has no record yet and every record is
// found at the first check. A domain that starts with `pending.` never finds one, and one that
// starts with `nodmarc.` finds all but its DMARC policy. The answer follows from the name alone,
// because the web process registers and the worker checks, each with its own mailer.

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  normalizeEmail,
  type MailFeedback,
  type MailMessage,
  type MailOutcome,
  type MailWindow,
  type Mailer,
  type ProviderDomain,
  type SendingDomainProvider,
  type SendingDomainRecord,
} from '@mycel/core';

export interface SpooledMail extends MailMessage {
  key: string;
  sentAt: string;
}

const REF = 'console:';

/** The records a real provider would ask for, found or not as the domain's name says. */
function simulatedDomain(domain: string, checked: boolean): ProviderDomain {
  const record = (
    type: SendingDomainRecord['type'],
    name: string,
    value: string,
    purpose: SendingDomainRecord['purpose']
  ): SendingDomainRecord => ({
    type,
    name: `${name}.${domain}`,
    value,
    purpose,
    required: purpose !== 'dmarc',
    found:
      checked &&
      !domain.startsWith('pending.') &&
      !(purpose === 'dmarc' && domain.startsWith('nodmarc.')),
  });
  const records = [
    record('CNAME', 'mycel1._domainkey', 'mycel1.dkim.console.invalid', 'dkim'),
    record('CNAME', 'mycel2._domainkey', 'mycel2.dkim.console.invalid', 'dkim'),
    record('CNAME', 'bounces', 'bounces.console.invalid', 'return_path'),
    record('TXT', '_dmarc', 'v=DMARC1; p=none', 'dmarc'),
  ];
  return {
    ref: `${REF}${domain}`,
    usable: records.every((r) => !r.required || r.found),
    records,
  };
}

export class ConsoleMailer implements Mailer, MailFeedback, SendingDomainProvider {
  #n = 0;
  readonly #sent: { key: string; to: string; subject: string; at: Date; providerId: string }[] = [];

  constructor(
    private readonly log: (line: string) => void = (l) => console.log(l),
    private readonly spoolDir?: string
  ) {
    if (spoolDir) mkdirSync(spoolDir, { recursive: true });
  }

  async send(message: MailMessage, key: string): Promise<{ providerId: string }> {
    this.#n += 1;
    const id = `console-${this.#n}`;
    this.log(
      [
        `--- mail ${id} (${message.stream}) key=${key} ---`,
        `From: ${message.from.name ? `${message.from.name} <${message.from.email}>` : message.from.email}`,
        ...(message.replyTo ? [`Reply-To: ${message.replyTo.email}`] : []),
        `To: ${message.to.email}`,
        `Subject: ${message.subject}`,
        '',
        message.text,
        '--- end mail ---',
      ].join('\n')
    );
    if (this.spoolDir) {
      const spooled: SpooledMail = { ...message, key, sentAt: new Date().toISOString() };
      const file = `${Date.now()}-${String(this.#n).padStart(4, '0')}.json`;
      writeFileSync(join(this.spoolDir, file), JSON.stringify(spooled, null, 2));
    }
    const to = normalizeEmail(message.to.email);
    this.#sent.push({ key, to, subject: message.subject, at: new Date(), providerId: id });
    return { providerId: id };
  }

  async outcomes({ since, until }: MailWindow): Promise<MailOutcome[]> {
    return this.#sent
      .filter((m) => m.at >= since && m.at <= until)
      .flatMap((m) => {
        const kind = m.to.startsWith('bounce+')
          ? 'bounced'
          : m.to.startsWith('complaint+')
            ? 'complained'
            : null;
        return kind ? [{ providerId: m.providerId, kind, recipient: m.to, at: m.at }] : [];
      });
  }

  async register(domain: string): Promise<ProviderDomain> {
    return simulatedDomain(domain, false);
  }

  async check(ref: string): Promise<ProviderDomain | null> {
    return ref.startsWith(REF) ? simulatedDomain(ref.slice(REF.length), true) : null;
  }

  async remove(): Promise<void> {}

  async lookup(message: MailMessage, { since, until }: MailWindow) {
    const to = normalizeEmail(message.to.email);
    const ids = this.#sent
      .filter((m) => m.to === to && m.subject === message.subject && m.at >= since && m.at <= until)
      .map((m) => m.providerId);
    return { providerIds: ids };
  }
}
