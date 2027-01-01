// Delivery of one transactional message per intent (ADR 019 rule 6, brief #22C). `sendOnce`
// claims an attempt, calls the provider and records the outcome; `settleIntent` decides what an
// attempt without an outcome became; `reconcileMail` is what the `mail.reconcile` job runs.
//
// The provider (TEM) has no idempotency key and cannot be asked about ours: it can only list the
// messages it accepted for a recipient and subject. So reconciliation counts. A listed id that no
// sibling intent (same tenant, recipient and subject, overlapping window) owns is ours only when
// exactly one such id and exactly one unresolved sibling exist; any other picture is `unknown`,
// and `unknown` is never resent. This proves "never resend blind" and "never count someone
// else's message as ours", not exactly-once: a message the provider lists only after the
// reconcile budget, once an empty listing let a resend go out, is a duplicate nobody sees. The
// budget (`RECONCILE_LAG_MS`, env MAIL_RECONCILE_LAG_MINUTES) is the knob. docs/reference/mail.md.
//
// Rejected: matching on recipient, subject and time alone (the `wasSent` of before, which closed
// intent B on the strength of message A), putting the key in the subject or a plus-address (seen
// by the recipient, and it moves the problem to every other provider), and an advisory lock per
// key (it does not outlive the three transactions, and proves nothing after a crash).

import { erasureAllowsEvent } from '../supporters/lifecycle.js';
import type { JobOutcome } from '../jobs/ports.js';
import { jobKey } from '../jobs/types.js';
import type { Clock, DomainEvent, TransactionContext, UnitOfWork } from '../ports.js';
import { systemPrincipal } from '../principal.js';
import { emailKey } from '../supporters/email-key.js';
import { errorMessage } from '../util/log.js';
import { scrubText } from '../util/scrub.js';
import {
  MailRefusedError,
  type MailMessage,
  type MailSend,
  type MailWindow,
  type Mailer,
} from './ports.js';

const MINUTE = 60 * 1000;

/** The provider call is aborted after this (TemMailer). */
export const SEND_TIMEOUT_MS = 30 * 1000;
/** Time past the call's timeout for the outcome to be committed. */
export const CLAIM_SLACK_MS = 30 * 1000;
/** A claim's lease: a lease that expires without `sentAt` means the outcome is unknown. */
export const CLAIM_LEASE_MS = SEND_TIMEOUT_MS + CLAIM_SLACK_MS;
/** Clock skew between this process and the provider's `created_at`. */
export const CLOCK_SKEW_MS = MINUTE;
/**
 * How long after an attempt the provider's listing is trusted to show it. Scaleway documents no
 * indexing delay, so this is an assumption with a budget, not a fact (docs/reference/mail.md).
 */
export const RECONCILE_LAG_MS = 15 * MINUTE;
/** How often the job looks again while the outcome is unknown. */
export const RECONCILE_INTERVAL_MS = 10 * MINUTE;
/** After this, an attempt that is still unknown is given up and stays visible as abandoned. */
export const RECONCILE_GIVE_UP_MS = 24 * 60 * MINUTE;
/** Attempts proven not to have arrived before the intent is given up. */
export const MAX_SEND_ATTEMPTS = 3;
/**
 * How long after an attempt an empty listing still proves that nothing was sent. Nobody documents
 * how long TEM lists a message; `mail.outcomes` reads as far back (`MAIL_OUTCOMES_WINDOW_MS`).
 */
export const LISTING_PROOF_MS = 7 * 24 * 60 * MINUTE;
/**
 * How long a mail the provider refuses keeps being offered. Longer than a quota or a blocked
 * account takes to mend, shorter than the fourteen days its confirmation link would live.
 */
export const REFUSED_GIVE_UP_MS = 7 * 24 * 60 * MINUTE;
/** The longest wait between two offers of a refused mail. */
export const REFUSED_MAX_WAIT_MS = 2 * 60 * MINUTE;

export interface DeliveryDeps {
  mailer: Mailer;
  clock: Clock;
  /** The intent row is tenant data and is written under RLS, like any use case (ADR 011 rule 3). */
  uow: UnitOfWork;
  /** `RECONCILE_LAG_MS` unless the configuration says otherwise. */
  reconcileLagMs?: number | undefined;
  /** Runs with giving up a mail that provably never left; undoes what its sending had blocked. */
  neverSent?: ((ctx: TransactionContext) => Promise<void>) | undefined;
}

/**
 * Builds the message a subscriber sends for an event, or null when it sends none. The job
 * rebuilds it from the outbox event, so the address never has to be stored with the intent.
 * `key` is the intent's key: a subscriber that sends one event to many recipients (an edition)
 * reads the recipient from it; one message per event needs only the event.
 */
export type MailSource = (event: DomainEvent, key?: string) => Promise<MailMessage | null>;
/** Keyed by subscriber name; what `mail.reconcile` looks up. */
export type MailSources = Readonly<Record<string, MailSource>>;

export type SendOutcome =
  'sent' | 'reconciled' | 'skipped' | 'deferred' | 'refused' | 'unknown' | 'abandoned';
export type Settlement = 'sent' | 'abandoned' | 'in_flight' | 'unknown' | 'reconciled' | 'not_sent';

/** Where the provider can have recorded an attempt that started at `at`. */
export const attemptWindow = (at: Date): MailWindow => ({
  since: new Date(at.getTime() - CLOCK_SKEW_MS),
  until: new Date(at.getTime() + SEND_TIMEOUT_MS + CLOCK_SKEW_MS),
});

/** The recipient and subject as one key: what a provider listing cannot tell apart. */
export const mailCorrelation = (tenantId: string, message: MailMessage): Promise<string> =>
  emailKey(tenantId, message.to.email, 'mail-correlation', message.subject);

export const intentKey = (subscriber: string, eventId: string): string =>
  `${subscriber}:${eventId}`;

/**
 * The key of one recipient's intent for an event that goes to many: `<subscriber>:<recipient>:
 * <event id>`. The recipient is an opaque id, never an address.
 */
export const recipientIntentKey = (
  subscriber: string,
  recipientId: string,
  eventId: string
): string => `${subscriber}:${recipientId}:${eventId}`;

/** Whether `key` is an intent of this subscriber for this event, in either shape. */
export const intentOf = (key: string, subscriber: string, eventId: string): boolean =>
  key === intentKey(subscriber, eventId) ||
  (key.startsWith(`${subscriber}:`) &&
    key.endsWith(`:${eventId}`) &&
    key.length > subscriber.length + eventId.length + 2);

const runAs =
  (deps: Pick<DeliveryDeps, 'uow'>, tenantId: string, subscriber: string) =>
  <T>(fn: (ctx: TransactionContext) => Promise<T>) =>
    deps.uow.run(systemPrincipal(tenantId, subscriber), fn);

/**
 * Claim an attempt and plan its reconciliation in the same transaction, so the job exists if
 * and only if the claim committed: a process that dies between the provider call and recording
 * the outcome still leaves a job that finds the outcome. Returns null when the claim was lost.
 */
export async function claimAttempt(
  ctx: TransactionContext,
  intent: { key: string; subscriber: string; eventId: string; correlation: string },
  { at, expected, lagMs }: { at: Date; expected: Date | null; lagMs: number }
): Promise<MailSend | null> {
  const row = await ctx.mailSends.claim(intent, {
    at,
    until: new Date(at.getTime() + CLAIM_LEASE_MS),
    expected,
  });
  if (!row) return null;
  // While a reconcile job runs it holds this key, so a claim it makes itself plans nothing new:
  // the running job's outcome plans the next look.
  await ctx.jobs.enqueue({
    type: 'mail.reconcile',
    key: jobKey('mail.reconcile', intent.key),
    runAt: new Date(at.getTime() + lagMs),
    payload: { key: intent.key, subscriber: intent.subscriber, eventId: intent.eventId },
  });
  return row;
}

/**
 * What became of the attempt recorded in `intent`, decided by counting (the file comment). Only
 * `reconciled` writes: it records the one unaccounted provider id as this intent's.
 */
export async function settleIntent(
  deps: Pick<DeliveryDeps, 'mailer' | 'uow' | 'reconcileLagMs'> & { tenantId: string },
  intent: MailSend,
  message: MailMessage,
  now: Date
): Promise<Settlement> {
  if (intent.sentAt) return 'sent';
  if (intent.abandonedAt) return 'abandoned';
  if (!intent.attemptedAt) return 'not_sent';
  // Someone is talking to the provider: an empty listing now would look like "not sent".
  if (intent.claimedUntil && intent.claimedUntil > now) return 'in_flight';
  // The provider said it took nothing: there is nothing to look for, and no listing to wait for.
  if (intent.refusedAt) return 'not_sent';
  const attempted = intent.attemptedAt.getTime();
  if (now.getTime() < attempted + (deps.reconcileLagMs ?? RECONCILE_LAG_MS)) return 'unknown';

  const found = await deps.mailer.lookup(message, attemptWindow(intent.attemptedAt), deps.tenantId);
  if (!found) return 'unknown';

  const run = runAs(deps, deps.tenantId, intent.subscriber);
  const correlation = intent.correlation ?? (await mailCorrelation(deps.tenantId, message));
  // Siblings whose window overlaps this attempt's: started within one window width either side.
  const reach = SEND_TIMEOUT_MS + 2 * CLOCK_SKEW_MS;
  const listed = await run((ctx) =>
    ctx.mailSends.siblings(correlation, {
      since: new Date(attempted - reach),
      until: new Date(attempted + reach),
    })
  );
  // A row from before 0013 has no correlation and is not listed; it is still its own sibling.
  const siblings = [intent, ...listed.filter((s) => s.key !== intent.key)];
  const known = new Set(siblings.flatMap((s) => (s.sentAt && s.providerId ? [s.providerId] : [])));
  const unaccounted = [...new Set(found.providerIds)].filter((id) => !known.has(id));
  // An abandoned sibling stays unresolved: it was given up because nobody could place its
  // message, and that message may be the one unaccounted id. Adopting it would close this intent
  // on someone else's message; this intent stays unknown and is given up in turn.
  // One that waits after a refusal has no message at the provider that could be that id.
  const unresolved = siblings.filter((s) => !s.sentAt && (!s.refusedAt || s.abandonedAt));

  // Only an administrator who offers old mail again gets here this late (`ops.mail.retry`).
  if (unaccounted.length === 0)
    return now.getTime() < attempted + LISTING_PROOF_MS ? 'not_sent' : 'unknown';
  if (unaccounted.length === 1 && unresolved.length === 1) {
    await run((ctx) => ctx.mailSends.sent(intent.key, now, unaccounted[0]!));
    return 'reconciled';
  }
  return 'unknown';
}

/**
 * Send one message per intent key. Three transactions, deliberately not one: (1) the claim
 * (with its reconcile job) commits before the provider is called, (2) the call runs outside any
 * transaction, (3) the outcome is recorded. Never throws for the provider: a failure is recorded
 * and the job already planned in (1) reconciles it. An existing intent is settled first, and
 * sent again only when the provider refused its last attempt or the count proves it never arrived.
 */
export async function sendOnce(
  deps: DeliveryDeps,
  event: Pick<DomainEvent, 'id' | 'tenantId'> & Partial<Pick<DomainEvent, 'props'>>,
  subscriber: string,
  message: MailMessage,
  /** `recipientIntentKey(...)` for one recipient of many; the event's own key otherwise. */
  key = intentKey(subscriber, event.id)
): Promise<SendOutcome> {
  const run = runAs(deps, event.tenantId, subscriber);

  const props =
    typeof event.props?.['email'] === 'string' ? event.props : { email: message.to.email };
  if (!(await run((ctx) => erasureAllowsEvent(ctx, { props })))) return 'skipped';
  const existing = await run((ctx) => ctx.mailSends.get(key));
  let expected: Date | null = null;
  if (existing) {
    const settled = await settleIntent(
      { ...deps, tenantId: event.tenantId },
      existing,
      message,
      deps.clock.now()
    );
    if (settled === 'sent') return 'skipped';
    if (settled === 'in_flight') return 'deferred';
    if (settled !== 'not_sent') return settled;
    if (existing.attempts >= MAX_SEND_ATTEMPTS) {
      await giveUp(deps, run, key);
      return 'abandoned';
    }
    expected = existing.attemptedAt;
  }

  const correlation = await mailCorrelation(event.tenantId, message);
  const claimed = await run(async (ctx) => {
    if (!(await erasureAllowsEvent(ctx, { props }))) return false;
    return claimAttempt(
      ctx,
      { key, subscriber, eventId: event.id, correlation },
      { at: deps.clock.now(), expected, lagMs: deps.reconcileLagMs ?? RECONCILE_LAG_MS }
    );
  });
  if (claimed === false) return 'skipped';
  if (!claimed) return 'deferred';

  let providerId: string;
  try {
    ({ providerId } = await deps.mailer.send(message, key, event.tenantId));
  } catch (e) {
    // Scrubbed: the provider's message may quote the recipient, and #17c shows this column.
    const error = scrubText(errorMessage(e));
    if (e instanceof MailRefusedError) {
      await run((ctx) => ctx.mailSends.refused(key, error, deps.clock.now()));
      return 'refused';
    }
    await run((ctx) => ctx.mailSends.failed(key, error, deps.clock.now()));
    return 'unknown';
  }
  // An accepted message without an id stays unaccounted for its siblings: they stay unknown.
  await run((ctx) => ctx.mailSends.sent(key, deps.clock.now(), providerId || null));
  return 'sent';
}

/** Give up an intent whose mail provably never left. */
const giveUp = (
  deps: Pick<DeliveryDeps, 'clock' | 'neverSent'>,
  run: <T>(fn: (ctx: TransactionContext) => Promise<T>) => Promise<T>,
  key: string
): Promise<void> =>
  run(async (ctx) => {
    await ctx.mailSends.abandon(key, deps.clock.now(), true);
    await deps.neverSent?.(ctx);
  });

/**
 * When to offer a refused mail again: as long as it has waited already, between
 * `RECONCILE_INTERVAL_MS` and `REFUSED_MAX_WAIT_MS`, so a short refusal costs minutes and a day of
 * them costs a dozen calls.
 */
export const refusedRetryAt = (since: Date, now: Date): Date =>
  new Date(
    now.getTime() +
      Math.min(
        REFUSED_MAX_WAIT_MS,
        Math.max(RECONCILE_INTERVAL_MS, now.getTime() - since.getTime())
      )
  );

const TERMINAL: ReadonlySet<SendOutcome> = new Set(['sent', 'reconciled', 'skipped', 'abandoned']);

/**
 * The `mail.reconcile` job for one intent: settle or send, then either finish or look again in
 * `RECONCILE_INTERVAL_MS`, until `RECONCILE_GIVE_UP_MS` after the attempt, when the intent is
 * abandoned. A refused mail is offered again at `refusedRetryAt`, until `REFUSED_GIVE_UP_MS`.
 * Its own row and its own `next`: one uncertain message holds up no other job and not the outbox.
 *
 * `message` is null when its source has nothing to send any more (a sign-in link that expired).
 * A mail that was waiting is given up then, or it would wait for ever; one with an uncertain
 * outcome is left as it is, because its reader may well have used it.
 */
export async function reconcileMail(
  deps: DeliveryDeps,
  event: Pick<DomainEvent, 'id' | 'tenantId'> & Partial<Pick<DomainEvent, 'props'>>,
  subscriber: string,
  message: MailMessage | null,
  key = intentKey(subscriber, event.id)
): Promise<JobOutcome> {
  const run = runAs(deps, event.tenantId, subscriber);
  if (!message) {
    const waiting = await run((ctx) => ctx.mailSends.get(key));
    if (waiting?.refusedAt) await giveUp(deps, run, key);
    return {};
  }
  const outcome = await sendOnce(deps, event, subscriber, message, key);
  if (TERMINAL.has(outcome)) return {};
  const now = deps.clock.now();
  const intent = await run((ctx) => ctx.mailSends.get(key));
  if (outcome === 'refused' && intent?.refusedSince) {
    if (now.getTime() < intent.refusedSince.getTime() + REFUSED_GIVE_UP_MS)
      return { next: refusedRetryAt(intent.refusedSince, now) };
    await giveUp(deps, run, key);
    return {};
  }
  if (intent?.attemptedAt && now.getTime() >= intent.attemptedAt.getTime() + RECONCILE_GIVE_UP_MS) {
    await run((ctx) => ctx.mailSends.abandon(key, now));
    return {};
  }
  return { next: new Date(now.getTime() + RECONCILE_INTERVAL_MS) };
}
