// Job types and their payloads (TODO #15). A job is stored as `type` plus a jsonb payload; every
// type has a Zod schema here, so a handler never sees a payload it did not declare, and adding a
// type is one line plus its handler.
//
// Rejected: a free `string` type with `unknown` payloads (every handler would validate on its
// own, or not), and one table per job kind (the claim discipline would be written twice).

import { z } from 'zod';
import { StarterInput } from '../starter/model.js';

export const JobPayloads = {
  /** Hourly planner and bounded tenant refresh for public conversation counts. */
  'social-conversation.plan': z.object({}).strict(),
  'social-conversation.refresh': z.object({}).strict(),
  'connections.mailchimp.sync': z.object({ intentId: z.string().guid() }).strict(),
  'connections.run': z.object({ intentId: z.string().guid() }).strict(),
  /** Tenant job: evaluate one pending proposal outside the request transaction. */
  'video.create': z.object({ videoId: z.string().guid() }).strict(),
  /**
   * Tenant job: make the audio of one retained original (`deriveVideoAudio`, ADR 040 rule 2). Key
   * `video.audio:<videoId>:<sourceVersion>:<profile>`.
   */
  'video.audio': z
    .object({
      videoId: z.string().guid(),
      sourceVersion: z.number().int().positive(),
      profile: z.string().min(1),
    })
    .strict(),
  /** Platform job, hourly: per tenant, plan the audio that is still owed (`planMissingAudio`). */
  'video.audio.plan': z.object({}).strict(),
  'assist.run': z.object({ suggestionId: z.string().guid() }).strict(),
  /** Tenant job: look at one image for a crop proposal (`runFramingSuggestion`). */
  'assist.framing': z.object({ suggestionId: z.string().guid() }).strict(),
  /** Platform job: visit each tenant separately to remove expired proposals. */
  'assist.retention': z.object({}).strict(),
  /** Tenant job: re-check the TXT record of one custom hostname (ADR 014). */
  'hostnames.reverify': z.object({ hostname: z.string().min(1) }).strict(),
  /**
   * Tenant job, daily: have the mail provider look at the DNS records of the site's sending
   * domain again (`reverifySendingDomain`, ADR 010 rule 8). Key `mailing.domain.reverify:<tenant>`.
   */
  'mailing.domain.reverify': z.object({}).strict(),
  /** Platform job: monthly `events` partitions up to three months ahead (ADR 003). */
  'events.partitions': z.object({}).strict(),
  /** Tenant job: send a committed refund intent once (ADR 005). */
  'donations.refund': z.object({ paymentId: z.string().guid(), key: z.string().guid() }).strict(),
  /**
   * Platform job: per tenant, ask the payment provider after every payment left open longer than
   * a quarter of an hour (ADR 005 rule 4, `dueDonations`); hourly, beside the webhook and the
   * donor's return. Each payment in its own transaction.
   */
  'donations.reconcile': z.object({}).strict(),
  /**
   * Platform job: per tenant, ask after charge attempts left without an answer, then charge every
   * monthly or yearly gift whose period ended (MY-254, `dueSubscriptions`); hourly.
   */
  'subscriptions.charge': z.object({}).strict(),
  /** Platform job, hourly: per tenant, report closed campaigns, steps reached and the month (`results/`). */
  'results.mails': z.object({}).strict(),
  /** Platform job: delete expired rate-limit windows as mycel_janitor (ADR 011 rule 2). */
  'rate_limits.sweep': z.object({}).strict(),
  /** Tenant job from before the trash: remove an asset the trash no longer offers back. */
  'media.purge': z
    .object({ mediaId: z.string().guid(), keys: z.array(z.string().min(1)).max(64) })
    .strict(),
  /** Platform job: per tenant, delete media files without a row that are older than a day. */
  'media.orphans': z.object({}).strict(),
  /** Platform job: delete jobs finished more than JOBS_RETENTION_DAYS ago (TODO #17a). */
  'jobs.retention': z.object({}).strict(),
  /** Platform job: delete audit rows older than AUDIT_RETENTION_DAYS (TODO #17b). */
  'audit.retention': z.object({}).strict(),
  /**
   * Tenant job: settle or resend one mail intent (`reconcileMail`, brief #22C). Ids only: the
   * message is rebuilt from the outbox event, so no address sits in the queue.
   */
  'mail.reconcile': z
    .object({ key: z.string().min(1), subscriber: z.string().min(1), eventId: z.string().guid() })
    .strict(),
  /**
   * Platform job, hourly: read at the mail provider which mail bounced or was reported, and let
   * each tenant record its own (`readMailOutcomes`).
   */
  'mail.outcomes': z.object({}).strict(),
  /**
   * Tenant job: hand the next recipients of one edition to the provider, at most the tenant's
   * bulk throughput per minute, and plan itself again until the list is done
   * (`deliverEdition`). Key `mailing.edition.deliver:<editionId>`. The id only: recipients are
   * read from the supporter projection at each run (ADR 019 rule 5).
   */
  'mailing.edition.schedule': z
    .object({ itemId: z.string().guid(), scheduleId: z.string().guid() })
    .strict(),
  'mailing.edition.deliver': z.object({ editionId: z.string().guid() }).strict(),
  /**
   * Tenant job: one step of a welcome series for one person (MY-258, `runAutomationStep`). Key
   * `mailing.automation.step:<automationId>:<supporterId>:<position>`. Ids only: membership,
   * the step and its item are read when it runs.
   */
  'mailing.automation.step': z
    .object({
      automationId: z.string().guid(),
      supporterId: z.string().guid(),
      position: z.number().int().min(0),
    })
    .strict(),
  /**
   * Tenant job: publish exactly the pinned revision of one locale (ADR 018 rule 1, #8a). Key
   * `content.publish:<itemId>:<locale>:<scheduleId>`, so a reschedule or a second locale never
   * collides with an open job of an older plan; the handler ignores such a job as stale.
   */
  'content.publish': z
    .object({
      itemId: z.string().guid(),
      revisionId: z.string().guid(),
      locale: z.string().min(1),
      scheduleId: z.string().guid(),
    })
    .strict(),
  /**
   * Tenant job: draw the share card of one published locale. Key
   * `content.share-card:<itemId>:<locale>:<revisionId>`; the handler reads the current pointer.
   */
  'content.share-card': z.object({ itemId: z.string().guid(), locale: z.string().min(1) }).strict(),
  /**
   * Tenant job: draw every missing share card after the theme, logo or default image changed.
   * Key `content.share-cards:<tenant>:<theme>:<images>:<logo>` (the three versions).
   */
  'content.share-cards': z.object({}).strict(),
  /**
   * Tenant job: draw the square cover of one section's podcast (`renderPodcastCover`). Key
   * `content.podcast-cover:<sectionId>:<updatedAt>`; the handler reads the section again.
   */
  'content.podcast-cover': z.object({ sectionId: z.string().guid() }).strict(),
  /** Platform job, hourly: per tenant, plan the podcast covers that are still to be drawn. */
  'content.podcast-cover.plan': z.object({}).strict(),
  /**
   * Tenant job: build the archive of one `tenant.export` request (TODO #28) and write it to the
   * blob store under `exports/<tenant>/<id>.tar`. Key `tenant.export:<exportId>`.
   */
  'tenant.export': z.object({ exportId: z.string().guid() }).strict(),
  /**
   * Platform job: per tenant, expire archives past EXPORT_RETENTION_DAYS and delete the files of
   * expired ones, then drop rows older than a year (TODO #28).
   */
  'tenant.export.expire': z.object({}).strict(),
  /**
   * Tenant job: apply this tenant's erasure register on the operator connection (`supporter.erase`,
   * ADR 019 rule 8 with ADR 032). Key `supporter.erase:<supporterId>`. Ids only: the address is
   * found from the register at apply time and never sits in the queue.
   */
  'supporter.erase': z.object({ supporterId: z.string().guid() }).strict(),
  /**
   * Tenant job: apply this tenant's erasure registers after `content.person.erase` (ADR 034); the
   * same run as `supporter.erase`. Key `person.erase:<smallest open person id>`.
   */
  'person.erase': z.object({ personIds: z.array(z.string().guid()).min(1).max(100) }).strict(),
  /**
   * Platform job: per tenant, apply the erasure register again. The safety net under
   * `supporter.erase`: a job that exhausted its attempts, a lost wake-up or a register restored
   * without its jobs is erased by the next run instead of waiting for someone to notice.
   */
  'erasures.apply': z.object({}).strict(),
  /**
   * Platform job: per tenant, delete what passed its retention term: processed outbox events
   * after 30 days with their mail intents, form submissions after the tenant's months, expired
   * admission seats (`core/ops/retention.ts`, docs/reference/jobs.md § Retention).
   */
  'retention.apply': z.object({}).strict(),
  /**
   * Platform job: carry out the register of removed sites (ADR 015 rule 7), also for a site a
   * restore brought back. Key `YYYY-MM-DDTHH`.
   */
  'tenants.remove': z.object({}).strict(),
  /**
   * Tenant job: place the examples a new site asked for (`runStarter`). Key
   * `starter.place:<tenant>`. The one payload with answers in it, because the site keeps none:
   * they go when the finished job does.
   */
  'starter.place': StarterInput,
} as const;

export type JobType = keyof typeof JobPayloads;
export type JobPayload<T extends JobType> = z.infer<(typeof JobPayloads)[T]>;

/** The payload of a stored job, validated against its type; throws on an unknown type. */
export function parseJobPayload<T extends JobType>(type: T, payload: unknown): JobPayload<T> {
  return JobPayloads[type].parse(payload) as JobPayload<T>;
}

/**
 * The deterministic key of a job: `<type>:<subject>` for a tenant job, `<type>:<period>` for a
 * recurring platform job. The subject must be globally unique, because the key is; a subject that
 * can move between tenants (a hostname) carries the tenant id (`<tenant>:<hostname>`), so a job
 * left open by the previous owner never blocks the new owner's. Idempotency lives in the key and
 * the open-key index, not in the handler.
 */
export const jobKey = (type: JobType | string, subject: string): string => `${type}:${subject}`;
