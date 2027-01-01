// A provider that refuses one mail for the account's sake refuses the next thousand too. After a
// few refusals in a row this mailer stops asking for a while and answers with the same refusal, so
// a full quota with a long queue costs a call per pause instead of one per waiting mail. The mail
// itself waits in its own `mail.reconcile` job (../send-attempts.ts); a refusal costs it no attempt,
// so an answer without a call is safe.
//
// A worker sends several mails side by side (MAIL_WORKERS), so calls under way when a pause begins
// come back refused after it. They say nothing new and do not lengthen it.
//
// In memory, per process: a second worker process or a restart costs three calls. Rejected: a pause
// stored in Postgres (state across tenants, which ADR 002 keeps out of the tenant's tables, for a
// handful of calls) and pausing after any failure (a time-out may have been accepted and must run
// its own reconciliation).
//
// Where each site has an account of its own at the provider, a refusal says something about that
// site only: `SitePausingMailer` keeps one pause per site, so a paused domain neither holds up
// another site's newsletter nor shows up as its error.

import type { Clock } from '../../ports.js';
import {
  MailRefusedError,
  type MailFeedback,
  type MailMessage,
  type MailWindow,
  type Mailer,
} from '../ports.js';

const MINUTE = 60 * 1000;

/** Refusals in a row before the first pause. */
export const REFUSALS_BEFORE_PAUSE = 3;
/** The first pause; each refusal after a pause doubles the next, up to the longest. */
export const FIRST_PAUSE_MS = MINUTE;
export const LONGEST_PAUSE_MS = 15 * MINUTE;

export class PausingMailer implements Mailer, MailFeedback {
  #refusals = 0;
  #pausedUntil = 0;
  /** How many pauses began; a call from before the last one cannot start the next. */
  #pauses = 0;
  #last: MailRefusedError | null = null;

  constructor(
    private readonly inner: Mailer & Partial<MailFeedback>,
    private readonly clock: Clock
  ) {}

  async send(message: MailMessage, key: string, tenantId: string): Promise<{ providerId: string }> {
    if (this.#last && this.clock.now().getTime() < this.#pausedUntil) throw this.#last;
    const asked = this.#pauses;
    try {
      const sent = await this.inner.send(message, key, tenantId);
      this.#refusals = 0;
      this.#last = null;
      return sent;
    } catch (e) {
      if (e instanceof MailRefusedError) this.#refused(e, asked);
      throw e;
    }
  }

  #refused(e: MailRefusedError, asked: number): void {
    this.#last = e;
    if (asked !== this.#pauses) return;
    this.#refusals++;
    const over = this.#refusals - REFUSALS_BEFORE_PAUSE;
    if (over < 0) return;
    const pause = Math.min(LONGEST_PAUSE_MS, FIRST_PAUSE_MS * 2 ** Math.min(over, 10));
    this.#pauses++;
    this.#pausedUntil = this.clock.now().getTime() + pause;
  }

  lookup(message: MailMessage, window: MailWindow, tenantId: string) {
    return this.inner.lookup(message, window, tenantId);
  }

  /** Null, "cannot say", when the inner mailer reads no outcomes for the whole installation. */
  async outcomes(window: MailWindow) {
    return (await this.inner.outcomes?.(window)) ?? null;
  }
}

export class SitePausingMailer implements Mailer {
  /** One small object per site that sent something since the process started. */
  readonly #sites = new Map<string, PausingMailer>();

  constructor(
    private readonly inner: Mailer,
    private readonly clock: Clock
  ) {}

  send(message: MailMessage, key: string, tenantId: string): Promise<{ providerId: string }> {
    let site = this.#sites.get(tenantId);
    if (!site) this.#sites.set(tenantId, (site = new PausingMailer(this.inner, this.clock)));
    return site.send(message, key, tenantId);
  }

  lookup(message: MailMessage, window: MailWindow, tenantId: string) {
    return this.inner.lookup(message, window, tenantId);
  }
}
