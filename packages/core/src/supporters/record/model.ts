// The file of `supporter.record.export`: everything a site keeps about one supporter, as JSON with
// stable keys (ADR 003 rule 5). One section per kind of record, each row with the fields that say
// something about the person; `leftOut` names what is kept elsewhere, so whoever answers an access
// request knows what the file does not show instead of taking it for complete.
//
// What belongs in it is not decided here by memory: `packages/db/src/portability/storage/record-coverage.ts`
// gives every catalogued copy of a supporter a section of this file or a code of `leftOut`, and
// fails on a copy without an answer. Rejected: the stored rows as they are (they carry who on the
// team did something, lease tokens and a live checkout link), and translated headings (a file read
// by another system must not change with the language of whoever downloaded it, as the CSV).

import { z } from 'zod';
import { FieldValue } from '../../forms/fields.js';
import { NameConsent } from '../../forms/model.js';
import { Arrival } from '../../analytics/arrival.js';
import { AccessGrant, MailBlock } from '../model.js';
import { SupporterEventType } from '../events.js';

const At = z.string().datetime({ offset: true });
const Id = z.string().guid();

export const SUPPORTER_RECORD_FORMAT = 'mycel.supporter-record.v1';

/**
 * What the file does not hold, as codes; docs/reference/supporters.md § Everything about one
 * person says for each what it is and how to answer for it.
 */
export const RECORD_LEFT_OUT = [
  /** Events and jobs on their way: working copies of what the file shows, gone at their term. */
  'queue',
  /** Confirmation, sign-in, form and series mails: their send rows name an event, not a person. */
  'service_mail',
  /** Pending sign-in links, seats and rate limits: digests or an address, for days at most. */
  'short_lived_checks',
  /** What the team did, by operator; it names a supporter by id only. */
  'audit_log',
  /** Keyed hashes that keep an erased address erased. */
  'erasure_register',
  /** Archives of the whole site and snapshots of the database. */
  'archives_and_backups',
  /** What a payment, mail or newsletter provider keeps on its own account. */
  'provider_copies',
  /** The public people register and team accounts, which no supporter row refers to (ADR 034). */
  'people_and_team',
] as const;
export const RecordLeftOut = z.enum(RECORD_LEFT_OUT);
export type RecordLeftOut = z.infer<typeof RecordLeftOut>;

const Step = z.object({ at: At, from: z.string().nullable(), to: z.string(), cause: z.string() });

/** How they reached the page of this act, where the site kept it (ADR 044 rule 6). */
const ArrivedBy = Arrival.nullable();

export const SupporterRecord = z.object({
  /** The supporter id; also the audit subject. */
  id: Id,
  format: z.literal(SUPPORTER_RECORD_FORMAT),
  exportedAt: At,
  supporter: z.object({
    email: z.string(),
    /** Addresses the supporter had before, still on their events. */
    earlierEmails: z.array(z.string()),
    lists: z.array(z.string()),
    pendingLists: z.array(z.string()),
    grants: z.array(AccessGrant),
    firstSeen: At,
    lastActivity: At,
    lastSeenAt: At.nullable(),
    /** Set while no newsletter goes to the address, and why (ADR 010 rule 8). */
    mailBlock: MailBlock.nullable(),
    /** When they came back after an earlier erasure of the same address (ADR 032). */
    readmittedAt: At.nullable(),
  }),
  /** Every event in the log, oldest first, with its whole payload. */
  events: z.array(
    z.object({
      id: z.string(),
      type: SupporterEventType,
      occurredAt: At,
      email: z.string(),
      source: z.string(),
      sourceSite: z.string(),
      sourceRef: z.string(),
      props: z.record(z.string(), z.unknown()),
    })
  ),
  /** What they sent in. */
  submissions: z.array(
    z.object({
      id: Id,
      formId: Id,
      form: z.string().nullable(),
      createdAt: At,
      confirmedAt: At.nullable(),
      participationConfirmedAt: At.nullable(),
      list: z.string(),
      consentTextVersion: z.string(),
      campaignId: Id.nullable(),
      locale: z.string(),
      pageUrl: z.string().nullable(),
      /** A keyed digest of the connection it came from; the address itself is never kept. */
      connectionDigest: z.string().nullable(),
      arrival: ArrivedBy,
      /** Set while the site may show their first name beside what they did (ADR 049). */
      nameConsent: NameConsent.nullable(),
      answers: z.array(
        z.object({ field: z.string(), label: z.string().nullable(), value: FieldValue })
      ),
    })
  ),
  /**
   * Submissions that name an address of theirs and that nothing shows to be their own: of somebody
   * else, or sent under an address that another supporter has or had. What is in them may be about
   * that other person, so the file says only that they exist.
   */
  mentions: z.array(z.object({ submissionId: Id, formId: Id, createdAt: At })),
  participations: z.array(
    z.object({
      campaignId: Id,
      submissionId: Id,
      confirmedAt: At,
      withdrawnAt: At.nullable(),
      arrival: ArrivedBy,
    })
  ),
  payments: z.array(
    z.object({
      id: Id,
      kind: z.string(),
      status: z.string(),
      amount: z.number().int(),
      currency: z.string(),
      description: z.string(),
      locale: z.string(),
      provider: z.string(),
      providerRef: z.string(),
      submissionId: Id.nullable(),
      campaignId: Id.nullable(),
      subscriptionId: Id.nullable(),
      createdAt: At,
      paidAt: At.nullable(),
      arrival: ArrivedBy,
      steps: z.array(Step),
    })
  ),
  subscriptions: z.array(
    z.object({
      id: Id,
      kind: z.string(),
      status: z.string(),
      amount: z.number().int(),
      currency: z.string(),
      interval: z.string(),
      description: z.string(),
      locale: z.string(),
      provider: z.string(),
      mandateId: Id.nullable(),
      tierId: Id.nullable(),
      campaignId: Id.nullable(),
      startedAt: At.nullable(),
      paidThrough: At.nullable(),
      nextChargeAt: At.nullable(),
      cancelAtPeriodEnd: z.boolean(),
      endReason: z.string().nullable(),
      createdAt: At,
      arrival: ArrivedBy,
      steps: z.array(Step.extend({ step: z.string() })),
    })
  ),
  mandates: z.array(
    z.object({
      id: Id,
      provider: z.string(),
      customerRef: z.string(),
      mandateRef: z.string(),
      status: z.string(),
      method: z.string(),
      createdAt: At,
    })
  ),
  mail: z.object({
    editions: z.array(
      z.object({
        editionId: z.string(),
        sentAt: At.nullable(),
        abandonedAt: At.nullable(),
        providerId: z.string().nullable(),
      })
    ),
    /** Welcome series they are or were in, and the last step they reached. */
    series: z.array(z.object({ automationId: Id, startedAt: At, throughStep: z.number().int() })),
  }),
  /** What was passed on to another service through a connection. */
  transfers: z.array(
    z.object({
      id: Id,
      provider: z.string().nullable(),
      scope: z.string(),
      state: z.string(),
      createdAt: At,
      updatedAt: At,
      mailchimp: z
        .object({
          memberHash: z.string(),
          statusBefore: z.string(),
          status: z.string(),
          requestedAt: At,
          observedAt: At,
        })
        .nullable(),
    })
  ),
  signins: z.array(z.object({ createdAt: At, expiresAt: At, revokedAt: At.nullable() })),
  /** The podcasts they have a personal feed of (ADR 048); the address itself is not in the file. */
  podcastFeeds: z.array(z.object({ podcastId: Id, createdAt: At })),
  leftOut: z.array(RecordLeftOut),
});
export type SupporterRecord = z.infer<typeof SupporterRecord>;
