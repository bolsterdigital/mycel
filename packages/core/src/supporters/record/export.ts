// Everything a site keeps about one supporter, as one file (`supporter.record.export`, ADR 003
// rule 5): what an organisation hands over when someone asks what it holds about them. It reads
// and changes nothing, but it takes a whole person out of the site, so it is a command with the
// `export` effect: its own right, an audit row that names the supporter, and it runs on a
// suspended site (ADR 002 rule 5).
//
// The caller also needs the read right of every source in the file. Without one of them the answer
// is a refusal, never a file with a section missing: an incomplete answer to an access request
// looks exactly like a complete one. An erased supporter is not found, also while the erasure is
// registered and not yet applied, exactly like an id of another tenant.
//
// Whose is a submission? Hers when one of her events, participations or payments refers to it, or
// when the form's own e-mail field holds her address and nobody else's record refers to it (an
// unconfirmed signup has no event yet). Any other submission that names the address is only
// counted as a mention. An address that also stands on the rows of another supporter changed
// hands, and then it says of neither whose a submission is: without a reference it is a mention
// for both, also for who has the address now, and a payment that names nobody yet is in no file.
// Rejected: telling the two apart by the moment the address moved (a correction is recorded
// later than the mistake it corrects).
//
// Rejected: a query with `supporters:read` (ADR 018 rule 5), leaving out what the caller may not
// read, and a background job with a download link (one person fits a response).

import { z } from 'zod';
import type { Arrival } from '../../analytics/arrival.js';
import '../../analytics/ports.js';
import '../../forms/ports.js';
import { formDefinitionName, type Submission } from '../../forms/model.js';
import { notFound } from '../../errors.js';
import { pickAny } from '../../i18n/locale.js';
import { defineUseCase } from '../../registry.js';
import { iso } from '../../util/date.js';
import { normalizeEmail } from '../../util/email.js';
import { exampleId } from '../../util/ids.js';
import { isTombstone } from '../erasure.js';
import { compareFoldPosition, foldPosition } from '../model.js';
import '../ports.js';
import { RECORD_LEFT_OUT, SUPPORTER_RECORD_FORMAT, SupporterRecord } from './model.js';
import type { RecordRows, RecordSubmission } from './ports.js';

/** The address the sender gave as their own: a form has exactly one e-mail field. */
function senderAddress({ values, evaluation }: Submission): string | null {
  const field = evaluation?.definition.fields.find((f) => f.type === 'email')?.name ?? 'email';
  const value = values[field];
  return typeof value === 'string' ? normalizeEmail(value) : null;
}

/** Whether the submission is the supporter's own; otherwise it only mentions them. */
export function ownsSubmission(
  { submission, linked, claimed }: RecordSubmission,
  addresses: ReadonlySet<string>,
  supporterId: string,
  readmitted: boolean
): boolean {
  if (linked) return true;
  if (claimed || !addresses.has(senderAddress(submission) ?? '')) return false;
  // Once an address was erased, only the lifecycle a submission was admitted under says whose it
  // is (ADR 032 rule 2 trusts no timestamp): one without it was the erased supporter's.
  const lifecycle = submission.evaluation?.supporterLifecycleId;
  return lifecycle || readmitted ? lifecycle === supporterId : true;
}

type Arrivals = ReadonlyMap<string, Arrival>;

const submissionOf = (
  s: Submission,
  arrivals: Arrivals
): SupporterRecord['submissions'][number] => {
  const definition = s.evaluation?.definition;
  const labels = new Map(
    definition?.fields.map((f) => [f.name, pickAny(f.label, s.locale) ?? null])
  );
  return {
    id: s.id,
    formId: s.formId,
    form: definition ? formDefinitionName(definition, s.locale) : null,
    createdAt: iso(s.createdAt),
    confirmedAt: iso(s.confirmedAt),
    participationConfirmedAt: iso(s.participationConfirmedAt),
    list: s.list,
    consentTextVersion: s.consentTextVersion,
    campaignId: s.evaluation?.campaignId ?? null,
    locale: s.locale,
    pageUrl: s.pageUrl,
    connectionDigest: s.ipHash,
    arrival: arrivals.get(s.id) ?? null,
    nameConsent: s.nameConsent ?? null,
    answers: Object.entries(s.values).map(([field, value]) => ({
      field,
      label: labels.get(field) ?? null,
      value,
    })),
  };
};

function sectionsOf(
  rows: RecordRows,
  arrivals: Record<'participations' | 'payments' | 'subscriptions', Arrivals>
) {
  return {
    participations: rows.participations.map((p) => ({
      campaignId: p.campaignId,
      submissionId: p.submissionId,
      confirmedAt: p.confirmedAt,
      withdrawnAt: p.withdrawnAt,
      arrival: arrivals.participations.get(p.campaignId) ?? null,
    })),
    payments: rows.payments.map(({ payment: p, ledger }) => ({
      id: p.id,
      kind: p.kind,
      status: p.status,
      amount: p.amount,
      currency: p.currency,
      description: p.description,
      locale: p.locale,
      provider: p.provider,
      providerRef: p.providerRef,
      submissionId: p.submissionId,
      campaignId: p.campaignId,
      subscriptionId: p.subscriptionId,
      createdAt: p.createdAt,
      paidAt: p.paidAt,
      arrival: arrivals.payments.get(p.id) ?? null,
      steps: ledger.map(({ at, from, to, cause }) => ({ at, from, to, cause })),
    })),
    subscriptions: rows.subscriptions.map(({ subscription: s, ledger }) => ({
      id: s.id,
      kind: s.kind,
      status: s.status,
      amount: s.amount,
      currency: s.currency,
      interval: s.interval,
      description: s.description,
      locale: s.locale,
      provider: s.provider,
      mandateId: s.mandateId,
      tierId: s.tierId,
      campaignId: s.campaignId,
      startedAt: s.startedAt,
      paidThrough: s.paidThrough,
      nextChargeAt: s.nextChargeAt,
      cancelAtPeriodEnd: s.cancelAtPeriodEnd,
      endReason: s.endReason,
      createdAt: s.createdAt,
      arrival: arrivals.subscriptions.get(s.id) ?? null,
      steps: ledger.map(({ at, from, to, cause, step }) => ({
        at,
        from,
        to,
        cause,
        step,
      })),
    })),
    mandates: rows.mandates.map((m) => ({
      id: m.id,
      provider: m.provider,
      customerRef: m.customerRef,
      mandateRef: m.mandateRef,
      status: m.status,
      method: m.method,
      createdAt: m.createdAt,
    })),
    mail: {
      editions: rows.editionSends.map((m) => ({
        editionId: m.eventId,
        sentAt: iso(m.sentAt),
        abandonedAt: iso(m.abandonedAt),
        providerId: m.providerId,
      })),
      series: rows.automationRuns.map((r) => ({
        automationId: r.automationId,
        startedAt: iso(r.startedAt),
        throughStep: r.through,
      })),
    },
    transfers: rows.transfers.map(({ intent, provider, receipt }) => ({
      id: intent.id,
      provider,
      scope: intent.scope,
      state: intent.state,
      createdAt: iso(intent.createdAt),
      updatedAt: iso(intent.updatedAt),
      mailchimp: receipt && {
        memberHash: receipt.memberHash,
        statusBefore: receipt.baselineStatus,
        status: receipt.status,
        requestedAt: iso(receipt.requestedAt),
        observedAt: iso(receipt.observedAt),
      },
    })),
    signins: rows.sessions.map((s) => ({
      createdAt: iso(s.createdAt),
      expiresAt: iso(s.expiresAt),
      revokedAt: iso(s.revokedAt),
    })),
    podcastFeeds: rows.podcastFeeds.map((f) => ({
      podcastId: f.podcastId,
      createdAt: iso(f.createdAt),
    })),
  };
}

export const exportSupporterRecord = defineUseCase({
  name: 'supporter.record.export',
  kind: 'command',
  effect: 'export',
  description:
    'Export everything the site keeps about one supporter as JSON, to answer an access request: who they are, every event with its payload, what they sent in, campaigns, payments and subscriptions with their steps, how they reached the page where the site kept that, mandates, editions and series mailed, transfers to connected services and sign-ins. `mentions` lists other submissions that name an address of theirs, without their content; `leftOut` names what is kept outside the file. Needs the read right of every source, and refuses rather than leave a part out. An erased supporter is not found.',
  requires: 'supporters:export',
  alsoRequires: [
    'supporters:read',
    'forms:read',
    'donations:read',
    'mailing:read',
    'connections:read',
  ],
  input: z.object({ supporterId: z.string().guid() }).strict(),
  output: SupporterRecord,
  examples: [{ input: { supporterId: exampleId(0x1) } }],
  async handler(ctx, { supporterId }): Promise<SupporterRecord> {
    const p = await ctx.supporters.getProjectionById(supporterId);
    if (!p || isTombstone(p.email) || !(await ctx.erasures.allows(p.email, supporterId)))
      throw notFound('supporter');
    const current = normalizeEmail(p.email);
    const earlier = (await ctx.erasures.carried(supporterId)).filter((a) => a !== current);
    const addresses = [current, ...earlier];
    // Searched for, so the file names what was sent under it, but it decides nothing. Somebody
    // whose erasure is registered counts until it is applied: their submissions are still there.
    const shared = new Set(
      await ctx.erasures.heldByOthers(supporterId, addresses, { registered: true })
    );
    const hers = new Set(addresses.filter((a) => !shared.has(a)));

    const found = await ctx.supporterRecords.submissions(supporterId, addresses);
    const readmittedAt = await ctx.supporterRecords.readmittedAt(supporterId);
    const own = found.filter((f) => ownsSubmission(f, hers, supporterId, readmittedAt !== null));
    const ownIds = new Set(own.map((f) => f.submission.id));
    const rows = await ctx.supporterRecords.rows(supporterId, [...ownIds]);
    const sentFrom = await ctx.arrivals.of('submission', [...ownIds]);
    const events = (await ctx.supporters.eventsFor(supporterId)).sort((a, b) =>
      compareFoldPosition(foldPosition(a), foldPosition(b))
    );
    return {
      id: supporterId,
      format: SUPPORTER_RECORD_FORMAT,
      exportedAt: ctx.clock.now().toISOString(),
      supporter: {
        email: p.email,
        earlierEmails: earlier.sort(),
        lists: p.lists,
        pendingLists: p.pendingLists,
        grants: p.grants,
        firstSeen: p.firstSeen,
        lastActivity: p.lastActivity,
        lastSeenAt: p.lastSeenAt ?? null,
        mailBlock: p.mailBlock ?? null,
        readmittedAt: iso(readmittedAt),
      },
      events: events.map((e) => ({
        id: e.id,
        type: e.type,
        occurredAt: iso(new Date(e.occurred_at)),
        email: e.email,
        source: e.source,
        sourceSite: e.source_site,
        sourceRef: e.source_ref,
        props: e.props,
      })),
      submissions: own.map((f) => submissionOf(f.submission, sentFrom)),
      mentions: found
        .filter((f) => !ownIds.has(f.submission.id))
        .map(({ submission: s }) => ({
          submissionId: s.id,
          formId: s.formId,
          createdAt: iso(s.createdAt),
        })),
      ...sectionsOf(rows, {
        participations: await ctx.arrivals.ofParticipations(supporterId),
        payments: await ctx.arrivals.of(
          'payment',
          rows.payments.map((p) => p.payment.id)
        ),
        subscriptions: await ctx.arrivals.of(
          'subscription',
          rows.subscriptions.map((x) => x.subscription.id)
        ),
      }),
      leftOut: [...RECORD_LEFT_OUT],
    };
  },
});
