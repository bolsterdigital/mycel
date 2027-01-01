// Two providers behind one `Mailer` (ADR 010 rule 7): bulk mail through the one whose terms allow
// newsletters, every other mail through the installation's own. The stream on the message decides,
// for a send and for the lookup after it alike, so an attempt is always looked up where it was made.
// Rejected: a second mailer in every delivery's dependencies (a retry, `mail.reconcile`, would have
// to know which of the two its mail once took).

import type { MailMessage, MailWindow, Mailer } from '../ports.js';

export class SplitMailer implements Mailer {
  constructor(
    private readonly transactional: Mailer,
    private readonly bulk: Mailer
  ) {}

  #of(message: MailMessage): Mailer {
    return message.stream === 'bulk' ? this.bulk : this.transactional;
  }

  send(message: MailMessage, key: string, tenantId: string) {
    return this.#of(message).send(message, key, tenantId);
  }

  lookup(message: MailMessage, window: MailWindow, tenantId: string) {
    return this.#of(message).lookup(message, window, tenantId);
  }
}
