// What the provider learned after it accepted a mail (ADR 010 rule 8): the mailbox does not
// exist, or the reader reported the mail. Mycel reads that at the provider (ADR 005 rule 4), once
// an hour for the whole installation, and each tenant recognises its own sends by the provider's
// id under its own RLS context, so no role reads across tenants (ADR 011). A provider that gives
// each site an account of its own (`SiteMailFeedback`) is read per site, next to that one reading.
//
// A recognised outcome is stored on the send, once, and becomes an event in the supporter's log,
// `email.bounced` or `email.complained`. The projection folds it into `mailBlock` (supporters/
// model.ts), and every bulk sender leaves a blocked supporter out (audience.ts). Consent stays as it is: a dead
// mailbox is no withdrawal. A fresh confirmation through the link in a mail ends the block, and
// a new address ends a bounce. Transactional mail still goes out: someone who asks for a sign-in link gets one.
//
// Rejected: a table of suppressed addresses (a second place for every erasure and export), asking
// after each send by id (one call per recipient of a newsletter), and unsubscribing whoever
// bounces (it would rewrite what they consented to).

import type { Clock, ErrorReporter, TransactionContext, UnitOfWork } from '../../ports.js';
import { systemPrincipal } from '../../principal.js';
import { SupporterEvent } from '../../supporters/events.js';
import { SOURCE, appendAndFold } from '../../supporters/service.js';
import { sha1Hex } from '../../util/digest.js';
import { normalizeEmail } from '../../util/email.js';
import { EDITION_SUBSCRIBER } from '../edition-delivery.js';
import type { MailFeedback, MailOutcome, SiteMailFeedback } from '../ports.js';

/** The job this runs as; also the principal's name. */
export const MAIL_OUTCOMES_JOB = 'mail.outcomes';

/**
 * How far back each reading looks, on the provider's creation time: long enough for its retries of
 * a refused mail and for a reader who opens a mail days later. An outcome read before is skipped.
 */
export const MAIL_OUTCOMES_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Store one outcome of one of this tenant's sends and log it at the supporter who has the address
 * now. False when the send is not this tenant's, or its outcome was stored before.
 */
export async function recordMailOutcome(
  ctx: TransactionContext,
  outcome: MailOutcome
): Promise<boolean> {
  const email = normalizeEmail(outcome.recipient);
  // The address first, like every writer of the log (ADR 019 rule 3), then the send's own row.
  await ctx.supporters.lock(email);
  const send = await ctx.mailSends.recordOutcome(outcome.providerId, outcome.kind, outcome.at);
  if (!send) return false;
  const supporter = await ctx.supporters.getProjection(email);
  // Nobody holds the address any more: it was changed or erased since. The send keeps the outcome.
  if (!supporter || !(await ctx.erasures.allows(email, supporter.id))) return true;
  const type = outcome.kind === 'bounced' ? 'email.bounced' : 'email.complained';
  const occurredAt = outcome.at.toISOString();
  const sourceRef = `mail:${outcome.providerId}`;
  await appendAndFold(ctx, {
    ...SupporterEvent.parse({
      schema: 'wings.supporter-event.v1',
      id: await sha1Hex([SOURCE, sourceRef, type, occurredAt].join('|')),
      type,
      email,
      occurred_at: occurredAt,
      source: SOURCE,
      source_site: 'urn:mycel:mail',
      source_ref: sourceRef,
      // Which mail it was; never the provider's reply, which can quote anything.
      props: {
        subscriber: send.subscriber,
        ...(send.subscriber === EDITION_SUBSCRIBER ? { edition_id: send.eventId } : {}),
      },
    }),
    supporter_id: supporter.id,
  });
  return true;
}

/** One tenant's share of a reading, each outcome in a transaction of its own. */
async function recordForTenant(
  uow: UnitOfWork,
  tenantId: string,
  outcomes: readonly MailOutcome[]
): Promise<number> {
  const principal = systemPrincipal(tenantId, `jobs:${MAIL_OUTCOMES_JOB}`);
  const open = new Set(
    await uow.run(principal, (ctx) =>
      ctx.mailSends.withoutOutcome(outcomes.map((o) => o.providerId))
    )
  );
  let recorded = 0;
  for (const outcome of outcomes)
    if (
      open.has(outcome.providerId) &&
      (await uow.run(principal, (ctx) => recordMailOutcome(ctx, outcome)))
    )
      recorded++;
  return recorded;
}

/**
 * One reading for the whole installation: ask the provider once, then let every tenant record what
 * is its own, with what its own account says where sites have one. Runs whatever a tenant's status: it sends nothing. One tenant's failure does not stop
 * the others; the reading then fails as a whole, so the worker tries it again.
 */
export async function readMailOutcomes({
  feedback,
  siteFeedback,
  uow,
  clock,
  tenantIds,
  errors,
}: {
  feedback: MailFeedback;
  siteFeedback?: SiteMailFeedback | undefined;
  uow: UnitOfWork;
  clock: Clock;
  tenantIds: () => Promise<string[]>;
  errors?: ErrorReporter | undefined;
}): Promise<number> {
  const until = clock.now();
  const window = { since: new Date(until.getTime() - MAIL_OUTCOMES_WINDOW_MS), until };
  const silent = () => new Error('the mail provider did not say what became of the mail');
  const shared = await feedback.outcomes(window);
  // With accounts per site the other provider's silence is no reason to leave those unread.
  if (!shared && !siteFeedback) throw silent();
  if (!shared?.length && !siteFeedback) return 0;
  let recorded = 0;
  let failed = 0;
  for (const tenantId of await tenantIds())
    try {
      const own = siteFeedback ? await siteFeedback.outcomesOf(tenantId, window) : [];
      const outcomes = [...(shared ?? []), ...(own ?? [])];
      if (outcomes.length) recorded += await recordForTenant(uow, tenantId, outcomes);
      if (!own) throw silent();
    } catch (e) {
      errors?.capture(e, { tenantId, job: MAIL_OUTCOMES_JOB });
      failed++;
    }
  if (failed) throw new Error(`${MAIL_OUTCOMES_JOB} failed for ${failed} tenant(s)`);
  if (!shared) throw silent();
  return recorded;
}
