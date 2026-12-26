// The supporter module subscribes; other modules publish (ADR 003 rule 6). Ingest maps a domain
// event onto the inherited `wings.supporter-event.v1` envelope, resolves the e-mail address to a
// stable supporter id under a per-address lock, dedups on the deterministic event id, and folds
// the event into the projection (ADR 019 rules 1 to 3).

import { z } from 'zod';
import { notFound, UseCaseError } from '../errors.js';
import type {
  ConsentGivenProps,
  NewsletterSubscribedProps,
  ParticipationConfirmedProps,
} from '../forms/events.js';
import { recordConfirmed } from '../campaigns/service.js';
import { Arrival, acceptArrival } from '../analytics/arrival.js';
import { systemPrincipal } from '../principal.js';
import type { DomainEvent, Subscriber, TransactionContext, UnitOfWork } from '../ports.js';
import { defineUseCase } from '../registry.js';
import { sha1Hex } from '../util/digest.js';
import { SupporterEvent } from './events.js';
import {
  SupporterProjection,
  applyEvent,
  compareFoldPosition,
  foldPosition,
  refold,
} from './model.js';
import './ports.js';
import { EmailAddress } from '../util/email.js';
import { erasedProjection, isTombstone } from './erasure.js';
import { emailKey } from './email-key.js';
import { exampleId } from '../util/ids.js';

export const SOURCE = 'mycel';

/**
 * Build the envelope; `id` is sha1(source|source_ref|type|occurred_at) per the contract. The
 * signup and its confirmation share `source_ref` (the submission) and differ in type, so both
 * ids are deterministic and distinct.
 */
export async function toSupporterEvent(event: DomainEvent): Promise<SupporterEvent> {
  const occurredAt = event.occurredAt.toISOString();
  const envelope = async (
    p: {
      email: string;
      submissionId: string;
      formId: string;
      supporterLifecycleId?: string | undefined;
    },
    sourceSite: string,
    props: Record<string, unknown>
  ) => {
    const sourceRef = `submission:${p.submissionId}`;
    return SupporterEvent.parse({
      schema: 'wings.supporter-event.v1',
      id: await sha1Hex([SOURCE, sourceRef, event.type, occurredAt].join('|')),
      type: event.type,
      lifecycle_id: p.supporterLifecycleId,
      email: p.email,
      occurred_at: occurredAt,
      source: SOURCE,
      source_site: sourceSite,
      source_ref: sourceRef,
      props: { form_id: p.formId, ...props },
    });
  };
  if (event.type === 'newsletter.subscribed') {
    const p = event.props as unknown as NewsletterSubscribedProps;
    return envelope(p, p.pageUrl ?? `urn:mycel:form:${p.formId}`, {
      list: p.list,
      locale: p.locale,
      consent_text_version: p.consentTextVersion,
      confirmed: p.confirmed,
    });
  }
  if (event.type === 'consent.given') {
    const p = event.props as unknown as ConsentGivenProps;
    return envelope(p, `urn:mycel:form:${p.formId}`, {
      list: p.list,
      locale: p.locale,
      consent_text_version: p.consentTextVersion,
    });
  }
  if (event.type === 'petition.signed' || event.type === 'form.submitted') {
    const p = event.props as unknown as ParticipationConfirmedProps;
    return envelope(p, `urn:mycel:form:${p.formId}`, {
      campaign_id: p.campaignId,
      locale: p.locale,
    });
  }
  throw new Error(`no supporter mapping for event type ${event.type}`);
}

/**
 * Ingest one envelope. Locks the address first, so two workers on one supporter serialise and
 * different supporters run in parallel (ADR 019 rule 3); `supporter_id` on the input is ignored,
 * the address decides. After a `supporter.email_changed` the old address no longer resolves, so an
 * event that still uses it starts a new supporter: the source has to use the new address.
 */
/**
 * What a provider withdrawal in a readmitted lifecycle may be proven with (ADR 032 rule 3): the
 * current submission, or, once retention has deleted it, the provider receipt written for that
 * lifecycle. Both only remove permission; nothing else accepts them.
 */
export type WithdrawalEvidence =
  { submissionId: string } | { receiptIntentId: string; memberHash(email: string): string };

/** The receipt was written for this live lifecycle and for the address it still holds. */
async function receiptProves(
  ctx: TransactionContext,
  event: SupporterEvent,
  evidence: { receiptIntentId: string; memberHash(email: string): string }
): Promise<boolean> {
  const receipt = await ctx.mailchimpReceipts.get(evidence.receiptIntentId);
  if (!receipt || receipt.supporterId !== event.lifecycle_id) return false;
  if (receipt.memberHash !== evidence.memberHash(event.email)) return false;
  return (await ctx.supporters.getProjectionById(receipt.supporterId))?.email === event.email;
}

export async function ingest(
  ctx: TransactionContext,
  event: SupporterEvent,
  withdrawalEvidence?: WithdrawalEvidence
): Promise<boolean> {
  // Access is given by an admin's command (access.ts), never by an envelope that arrives: a
  // producer or a backfill that names `access.granted` must not open a tier.
  if (event.type === 'access.granted' || event.type === 'access.revoked') return false;
  // Nor does one stop somebody's newsletters: that is read at the mail provider, for a mail this
  // site sent (mailing/outcomes/service.ts).
  if (event.type === 'email.bounced' || event.type === 'email.complained') return false;
  await ctx.supporters.lock(event.email);
  if (!(await ctx.erasures.allows(event.email, event.lifecycle_id))) return false;
  if (event.lifecycle_id) {
    const withdrawal =
      ['newsletter.unsubscribed', 'consent.withdrawn'].includes(event.type) && withdrawalEvidence;
    if (withdrawal && 'receiptIntentId' in withdrawal) {
      if (!(await receiptProves(ctx, event, withdrawal))) return false;
    } else {
      const sub = withdrawal
        ? await ctx.submissions.findById(withdrawal.submissionId)
        : event.source === SOURCE && event.source_ref.startsWith('submission:')
          ? await ctx.submissions.findById(event.source_ref.slice('submission:'.length))
          : null;
      if (sub?.evaluation?.supporterLifecycleId !== event.lifecycle_id) return false;
      const field = sub.evaluation.definition.fields.find((f) => f.type === 'email');
      if (!field || sub.values[field.name] !== event.email) return false;
    }
  }
  const resolved = await ctx.supporters.resolve(event.email);
  const id = event.lifecycle_id ?? resolved.id;
  const lifecycleProjection = event.lifecycle_id && (await ctx.supporters.getProjectionById(id));
  if (lifecycleProjection && lifecycleProjection.email !== event.email) return false;
  if (event.lifecycle_id && resolved.id !== id && !resolved.isNew) {
    // An explicit admission may commit before apply. Only ingest retires the old projection.
    if (await ctx.erasures.allows(event.email, resolved.id))
      throw new UseCaseError('conflict', 'another live lifecycle holds the address');
    const old = (await ctx.supporters.getProjectionById(resolved.id))!;
    await ctx.supporters.saveProjection(erasedProjection(old));
  }
  const appended = await appendAndFold(ctx, { ...event, supporter_id: id });
  // ADR 033 rule 7: a confirmed signature becomes the campaign's participation here, where the
  // supporter id exists, in the same transaction as its log entry. A replayed event is not
  // appended twice and so records nothing twice.
  const campaignId = event.props['campaign_id'];
  if (
    appended &&
    typeof campaignId === 'string' &&
    (event.type === 'petition.signed' || event.type === 'form.submitted') &&
    event.source === SOURCE &&
    event.source_ref.startsWith('submission:')
  ) {
    const recorded = await recordConfirmed(ctx, {
      campaignId,
      supporterId: id,
      submissionId: event.source_ref.slice('submission:'.length),
      confirmedAt: event.occurred_at,
    });
    // The participation has the arrival of its log entry (ADR 044 rule 4); a renewed one that of
    // the new signature, also when that has none.
    if (recorded !== 'unchanged')
      await ctx.arrivals.setParticipation(
        campaignId,
        id,
        Arrival.safeParse(event.props['arrival']).data ?? null
      );
  }
  // The projection exists now (or did already): the seat `form.submit` reserved is taken by it,
  // in this same transaction, so the address is never counted twice (TODO #16). Under the
  // admission lock, after the address lock (always in that order, so no deadlock): a submit
  // that is between its projection check and its reservation finishes first, and the release
  // below then removes what it reserved.
  await ctx.admissions.lock();
  await ctx.admissions.release(event.email);
  return appended;
}

/** Append, then fold: on top when the event is newest, from the log when it arrived late. */
export async function appendAndFold(
  ctx: TransactionContext,
  event: SupporterEvent & { supporter_id: string }
): Promise<boolean> {
  if (!(await ctx.supporters.appendEvent(event))) return false;
  const current = await ctx.supporters.getProjectionById(event.supporter_id);
  const next =
    current && compareFoldPosition(foldPosition(event), current.appliedThrough) > 0
      ? applyEvent(current, event)
      : refold(current, await ctx.supporters.eventsFor(event.supporter_id));
  if (!next) throw new Error(`supporter ${event.supporter_id} has no events after an append`);
  await ctx.supporters.saveProjection(next);
  return true;
}

/** The events of an act a person completed, which carry how they arrived (ADR 044 rule 4). */
const ACTS: readonly string[] = ['consent.given', 'petition.signed', 'form.submitted'];

/**
 * The envelope with the arrival its submission kept. Read here and not published with the event:
 * automations and connectors read the outbox, and an arrival is for numbers only (rule 6). Not
 * while recording is off, whatever the submission still holds: the act counts from now on.
 */
async function withArrival(
  ctx: TransactionContext,
  event: SupporterEvent,
  submissionId: unknown
): Promise<SupporterEvent> {
  if (typeof submissionId !== 'string' || !ACTS.includes(event.type)) return event;
  const kept = (await ctx.arrivals.of('submission', [submissionId])).get(submissionId);
  const arrival = kept && (await acceptArrival(ctx, kept));
  return arrival ? { ...event, props: { ...event.props, arrival } } : event;
}

export function supporterIngestSubscriber(uow: UnitOfWork): Subscriber {
  return {
    name: 'supporters.ingest',
    types: ['newsletter.subscribed', 'consent.given', 'petition.signed', 'form.submitted'],
    async handle(event) {
      const envelope = await toSupporterEvent(event);
      await uow.run(systemPrincipal(event.tenantId, 'supporters.ingest'), async (ctx) =>
        ingest(ctx, await withArrival(ctx, envelope, event.props['submissionId']))
      );
    },
  };
}

export const getSupporter = defineUseCase({
  name: 'supporter.get',
  kind: 'query',
  description:
    'Get the supporter projection (id, first seen, last activity, confirmed and pending lists) by e-mail address.',
  requires: 'supporters:read',
  input: z.object({ email: EmailAddress }),
  output: SupporterProjection,
  resource: { uriTemplate: 'mycel://supporters/{email}' },
  examples: [{ input: { email: 'a@example.org' } }],
  async handler(ctx, { email }) {
    const projection = await ctx.supporters.getProjection(email);
    if (!projection) throw notFound('supporter', 'that e-mail address');
    return projection;
  },
});

export const changeSupporterEmail = defineUseCase({
  name: 'supporter.email.update',
  kind: 'command',
  description:
    'Change the e-mail address of a supporter; the change is a logged event, never an overwrite.',
  requires: 'supporters:write',
  input: z.object({
    supporterId: z.string().guid(),
    newEmail: EmailAddress,
    /** Evidence for the change (ADR 019 rule 1): who asked, through which channel. */
    reason: z.string().trim().min(1).max(500),
  }),
  output: SupporterProjection,
  examples: [
    {
      input: {
        supporterId: exampleId(0x1),
        newEmail: 'new@example.org',
        reason: 'Requested by the supporter by e-mail.',
      },
    },
  ],
  async handler(ctx, { supporterId, newEmail, reason }) {
    const before = await ctx.supporters.getProjectionById(supporterId);
    if (!before) throw notFound('supporter');
    if (before.email === newEmail) return before;

    // Both addresses, in a fixed order so two opposite changes cannot deadlock. The read above
    // was unlocked: if the address moved in between, the caller retries on fresh data.
    const ordered = await Promise.all(
      [before.email, newEmail].map(async (email) => ({
        email,
        hash: await emailKey(ctx.principal.tenantId, email, 'erasure'),
      }))
    );
    for (const { email } of ordered.sort((a, b) => a.hash.localeCompare(b.hash)))
      await ctx.supporters.lock(email);
    const current = await ctx.supporters.getProjectionById(supporterId);
    if (!current || current.email !== before.email)
      throw new UseCaseError('conflict', 'the supporter changed while the request ran; retry');
    if (
      isTombstone(current.email) ||
      !(await ctx.erasures.allows(current.email, supporterId)) ||
      !(await ctx.erasures.allows(newEmail, supporterId))
    )
      throw new UseCaseError(
        'conflict',
        'an erased lifecycle cannot be moved; submit a new signup'
      );
    const holder = await ctx.supporters.getProjection(newEmail);
    if (holder) throw new UseCaseError('conflict', 'another supporter has that e-mail address');

    const occurredAt = ctx.clock.now().toISOString();
    const sourceRef = `supporter:${supporterId}`;
    const type = 'supporter.email_changed';
    const appended = await appendAndFold(ctx, {
      ...SupporterEvent.parse({
        schema: 'wings.supporter-event.v1',
        id: await sha1Hex([SOURCE, sourceRef, type, occurredAt].join('|')),
        type,
        email: current.email,
        occurred_at: occurredAt,
        source: SOURCE,
        source_site: 'urn:mycel:supporters',
        source_ref: sourceRef,
        props: { old_email: current.email, new_email: newEmail, reason },
      }),
      supporter_id: supporterId,
    });
    // Same supporter, same millisecond: the deterministic id collides with an earlier change.
    if (!appended) throw new UseCaseError('conflict', 'a change was just recorded; retry');
    const after = await ctx.supporters.getProjectionById(supporterId);
    if (!after) throw new Error(`supporter ${supporterId} vanished during an e-mail change`);
    return after;
  },
});
