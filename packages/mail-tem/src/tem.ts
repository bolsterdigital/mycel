// Scaleway Transactional Email adapter for the core `Mailer` port (ADR 010 rule 7). Ported from
// dreamkit-supporter-registry/src/tem/send.ts, not imported: same request shape, but it throws
// on failure so the outbox worker retries, instead of returning a result object to inspect.
// Uses global fetch (Node 22); rejected: the Scaleway SDK, a large dependency for one endpoint.
//
// TEM has no idempotency key. The intent key travels as `X-Mycel-Send-Key` for investigation;
// `lookup` lists the project's e-mails to the recipient with the subject in a window, every
// status (`failed`/`canceled` still means TEM accepted it), and the core counts (`settleIntent`,
// docs/reference/mail.md). Rejected: matching on the header, which neither the `Email` object
// nor the list filter carries; `mail_to`, deprecated for `mail_rcpt`; and a `statuses` filter,
// which gave internal errors in the Dreamkit notifier.

import {
  MailRefusedError,
  SEND_TIMEOUT_MS,
  type MailFeedback,
  type MailMessage,
  type MailOutcome,
  type MailOutcomeKind,
  type MailWindow,
  type Mailer,
} from '@mycel/core';

export interface TemConfig {
  secretKey: string;
  projectId: string;
  /** e.g. `fr-par`. */
  region: string;
  /** Injectable for tests. */
  fetch?: typeof fetch;
  /** `SEND_TIMEOUT_MS` unless set; the core's claim lease assumes that default. */
  timeoutMs?: number;
}

export const SEND_KEY_HEADER = 'X-Mycel-Send-Key';

/** One page of the listing; more matches than this is an answer the core cannot count. */
const LOOKUP_PAGE_SIZE = 100;

/** Pages of flagged mail one reading follows; past it the answer is "cannot say". */
const OUTCOME_MAX_PAGES = 100;

/** The flags under which the listing holds every bounce and complaint. */
const OUTCOME_FLAGS = ['mailbox_not_found', 'hard_bounce', 'spam'] as const;

/** The parts of TEM's `Email` that say what became of it (v1alpha1, read 2026-12-26). */
export interface TemEmail {
  id: string;
  mail_rcpt: string;
  status: string;
  flags: string[];
  updated_at?: string | null;
  created_at?: string | null;
  last_tries?: { code?: number; message?: string }[];
}

/**
 * Whether TEM's answer says that the account may not send now, so that it took nothing. Scaleway
 * documents no status for a full quota (looked for on 2026-12-27; its Go SDK reads the `type`, or
 * the words for one older shape), so the body's type decides, and beside it the statuses that mean
 * "not you" or "not now" whatever the body says. A 5xx never counts, nor does any other 4xx: that
 * is about the message, and waiting does not mend it.
 */
export function refusesAccount(status: number, body: string): boolean {
  if (status < 400 || status >= 500) return false;
  if ([401, 402, 403, 429].includes(status)) return true;
  try {
    const { type, message } = JSON.parse(body) as { type?: unknown; message?: unknown };
    return (
      type === 'quotas_exceeded' ||
      type === 'permissions_denied' ||
      type === 'denied_authentication' ||
      (type === 'invalid_request_error' && /quota exceeded/i.test(String(message)))
    );
  } catch {
    return false;
  }
}

/** RFC 3463 class 5, subject 7: refused for policy or security, so not for the address. */
const POLICY_REPLY = /\b5\.7\.\d{1,3}\b/;

/**
 * What a flagged mail says about its address, or null when it says something about the mail.
 *
 * * `mailbox_not_found` is a dead address, whatever else is set.
 * * `hard_bounce` is one too, unless the reply is about policy (5.7.x: a blocked sender, a failed
 *   DMARC check), the content (`spam`), a full mailbox or TEM's own blocklist. A sender that lands
 *   on a blocklist gets such a reply for every reader; counting those would empty the list.
 * * `spam` means "identified as spam by Scaleway or by the recipient server". Only on a mail that
 *   was delivered can it come from the reader; a refused one never reached anybody.
 */
export function outcomeOf(email: TemEmail): MailOutcomeKind | null {
  const flags = new Set(email.flags);
  if (flags.has('mailbox_not_found')) return 'bounced';
  if (flags.has('spam')) return email.status === 'sent' ? 'complained' : null;
  if (!flags.has('hard_bounce') || flags.has('mailbox_full') || flags.has('blocklisted'))
    return null;
  return email.last_tries?.some((t) => POLICY_REPLY.test(t.message ?? '')) ? null : 'bounced';
}

export function buildTemRequestBody(
  message: MailMessage,
  projectId: string
): Record<string, unknown> {
  const body: Record<string, unknown> = {
    from: { email: message.from.email, name: message.from.name ?? '' },
    to: [{ email: message.to.email, name: message.to.name ?? '' }],
    subject: message.subject,
    text: message.text,
    html: message.html,
    project_id: projectId,
  };
  // TEM has no field for a reply address; its documentation sets it as an additional header.
  const headers = {
    ...message.headers,
    ...(message.replyTo && { 'Reply-To': message.replyTo.email }),
  };
  if (Object.keys(headers).length > 0)
    body['additional_headers'] = Object.entries(headers).map(([key, value]) => ({
      key,
      value,
    }));
  return body;
}

export class TemMailer implements Mailer, MailFeedback {
  constructor(private readonly config: TemConfig) {
    if (!config.secretKey || !config.projectId)
      throw new Error('TEM mailer needs a secret key and a project id');
  }

  #url(path: string): string {
    return `https://api.scaleway.com/transactional-email/v1alpha1/regions/${this.config.region}/${path}`;
  }

  async send(message: MailMessage, key: string): Promise<{ providerId: string }> {
    const doFetch = this.config.fetch ?? fetch;
    const withKey = { ...message, headers: { ...message.headers, [SEND_KEY_HEADER]: key } };
    const res = await doFetch(this.#url('emails'), {
      method: 'POST',
      headers: { 'X-Auth-Token': this.config.secretKey, 'Content-Type': 'application/json' },
      body: JSON.stringify(buildTemRequestBody(withKey, this.config.projectId)),
      signal: AbortSignal.timeout(this.config.timeoutMs ?? SEND_TIMEOUT_MS),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      const said = `TEM API ${res.status}: ${detail.slice(0, 300)}`;
      throw refusesAccount(res.status, detail) ? new MailRefusedError(said) : new Error(said);
    }
    const json = (await res.json().catch(() => ({}))) as { emails?: { id?: string }[] };
    return { providerId: json.emails?.[0]?.id ?? '' };
  }

  /**
   * The listing once per flag: whether several flags in one request mean "any" or "all" is not
   * documented. A mail with two of them is one outcome.
   */
  async outcomes({ since, until }: MailWindow): Promise<MailOutcome[] | null> {
    const found = new Map<string, MailOutcome>();
    for (const flag of OUTCOME_FLAGS) {
      const emails = await this.#flagged(flag, since, until);
      if (!emails) return null;
      for (const email of emails) {
        const kind = outcomeOf(email);
        const at = new Date(email.updated_at ?? email.created_at ?? until);
        if (kind)
          found.set(email.id, { providerId: email.id, kind, recipient: email.mail_rcpt, at });
      }
    }
    return [...found.values()];
  }

  async #flagged(flag: string, since: Date, until: Date): Promise<TemEmail[] | null> {
    const doFetch = this.config.fetch ?? fetch;
    const emails: TemEmail[] = [];
    for (let page = 1; page <= OUTCOME_MAX_PAGES; page++) {
      const query = new URLSearchParams({
        project_id: this.config.projectId,
        flags: flag,
        since: since.toISOString(),
        until: until.toISOString(),
        page: String(page),
        page_size: String(LOOKUP_PAGE_SIZE),
      });
      try {
        const res = await doFetch(`${this.#url('emails')}?${query}`, {
          headers: { 'X-Auth-Token': this.config.secretKey },
          signal: AbortSignal.timeout(this.config.timeoutMs ?? SEND_TIMEOUT_MS),
        });
        if (!res.ok) return null;
        const json = (await res.json()) as { total_count?: unknown; emails?: unknown };
        if (typeof json.total_count !== 'number' || !Array.isArray(json.emails)) return null;
        const rows = json.emails as Partial<TemEmail>[];
        if (!rows.every((e) => e.id && e.mail_rcpt && e.status && Array.isArray(e.flags)))
          return null;
        emails.push(...(rows as TemEmail[]));
        if (!rows.length || emails.length >= json.total_count) return emails;
      } catch {
        return null;
      }
    }
    return null;
  }

  async lookup(
    message: MailMessage,
    { since, until }: MailWindow
  ): Promise<{ providerIds: string[] } | null> {
    const doFetch = this.config.fetch ?? fetch;
    const query = new URLSearchParams({
      project_id: this.config.projectId,
      mail_rcpt: message.to.email,
      subject: message.subject,
      since: since.toISOString(),
      until: until.toISOString(),
      page_size: String(LOOKUP_PAGE_SIZE),
    });
    try {
      const res = await doFetch(`${this.#url('emails')}?${query}`, {
        headers: { 'X-Auth-Token': this.config.secretKey },
        signal: AbortSignal.timeout(this.config.timeoutMs ?? SEND_TIMEOUT_MS),
      });
      if (!res.ok) return null;
      const json = (await res.json()) as { total_count?: unknown; emails?: { id?: unknown }[] };
      if (typeof json.total_count !== 'number' || !Array.isArray(json.emails)) return null;
      const ids = json.emails.map((e) => e.id);
      if (json.total_count > ids.length || !ids.every((id) => typeof id === 'string' && id))
        return null;
      return { providerIds: ids as string[] };
    } catch {
      return null;
    }
  }
}
