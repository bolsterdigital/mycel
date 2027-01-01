// The job handler registry (TODO #15): which code runs a job type, and under which role. The
// worker in packages/db claims and retries; this file is the composition that knows both the
// core handlers and the platform's SQL jobs.
//
// A tenant job (`tenant_id` set) runs in a unit of work under a `system` principal for that
// tenant, as mycel_app under RLS like any use case (ADR 011 rule 3). That principal carries the
// tenant's entitlements and status as they are when the job runs (`IdentityStore.tenantAccess`,
// loaded just before the unit of work), so a handler that publishes can refuse a suspended
// tenant with `requireActive` (ADR 015 rule 7; review round 1 of TODO #16, audit point 4). A platform job gets the
// operator connection and picks its role per transaction: `sweepRateLimits` enters
// mycel_janitor, the partition function runs as the schema owner (execute is revoked from
// public, 0005). Rejected: one role that may do both, which would give tenant handlers platform
// rights.

import {
  runConnectionIntent,
  type ConnectionDispatchDeps,
  parseJobPayload,
  jobKey,
  runVideoCreate,
  deriveVideoAudio,
  planMissingAudio,
  planMissingPodcastCovers,
  renderPodcastCover,
  type AudioExtractor,
  publishScheduled,
  renderShareCard,
  renderShareCards,
  purgeMedia,
  allowNewSignup,
  reconcileMail,
  deliverEdition,
  runScheduledEdition,
  failEditionSchedule,
  UseCaseError,
  runAutomationStep,
  type EditionMailDeps,
  intentOf,
  reverifyHostname,
  reverifySendingDomain,
  sweepMediaOrphans,
  systemPrincipal,
  runAssistSuggestion,
  runFramingSuggestion,
  runStarter,
  STARTER_SENDER,
  type StarterDeps,
  retainAssistSuggestions,
  retentionCutoffs,
  chargeSubscription,
  checkPayment,
  dueDonations,
  dispatchRefund,
  dueSubscriptions,
  reconcileChargeAttempt,
  reportResults,
  readMailOutcomes,
  staleChargeAttempts,
  type Clock,
  type DomainEvent,
  type ErrorReporter,
  type JobOutcome,
  type JobPayload,
  type JobRecord,
  type IdentityStore,
  type JobType,
  type Logger,
  type MailSources,
  type MailFeedback,
  type SiteMailFeedback,
  type Mailer,
  type TransactionContext,
  type UnitOfWork,
  type TextModel,
  type VisionModel,
  type BlobStore,
  DEFAULT_EXPORT_RETENTION_DAYS,
} from '@mycel/core';
import {
  applyErasures,
  applyRetention,
  createDb,
  createEventPartitions,
  deleteExpiredAudit,
  deleteFinishedJobs,
  expireExports,
  holdLease,
  listTenants,
  readOutboxEvent,
  runExportJob,
  sweepRateLimits,
  type JobHandler,
  type JobHandlers,
  type JobPool,
  type RecurringJob,
} from '@mycel/db';
import { removeRegisteredTenants, type RemovalDeps } from './tenants/removal.js';

/**
 * Job types that run in a pool of their own: an export reads a whole tenant and its
 * files, the orphan sweep lists every tenant's store; both take seconds to minutes on a big
 * tenant. Everything else (publish, assist, mail, DNS) stays in the default pool behind no such job.
 */
export const JOB_POOLS: readonly JobPool[] = [
  {
    name: 'bulk',
    types: ['tenant.export', 'media.orphans', 'content.share-cards', 'content.podcast-cover'],
  },
  // A newsletter run talks to the mail provider for up to three minutes (ADR 010 rule 9): in
  // the default pool it would hold up a scheduled publication, behind an export it would wait.
  { name: 'newsletter', types: ['mailing.edition.deliver'] },
  // After an outage thousands of mails are due at once, and a provider that hangs holds each for
  // half a minute: a publication must not wait behind them. MAIL_WORKERS loops run this pool.
  { name: 'mail', types: ['mail.reconcile'] },
  { name: 'conversation', types: ['social-conversation.refresh'] },
  // Decoding an hour of video keeps a processor busy for minutes: one at a time per worker, one per
  // site over all workers, and a queue of them is no sign of trouble.
  { name: 'audio', types: ['video.audio'], onePerTenant: true, patient: true },
  // Someone waits for a new site to fill, and scaling its photos keeps a processor busy for up to a
  // minute: not behind an export, and one site at a time per worker.
  { name: 'starter', types: ['starter.place'] },
];

/** Job types whose wait `queueLag` leaves out. */
export const PATIENT_JOBS = JOB_POOLS.flatMap((pool) => (pool.patient ? pool.types : []));

/** Platform jobs the worker plans for itself (brief #15 decision 6). */
export const RECURRING_JOBS: readonly RecurringJob[] = [
  { type: 'events.partitions', cadence: 'monthly' },
  { type: 'rate_limits.sweep', cadence: 'hourly' },
  { type: 'media.orphans', cadence: 'daily' },
  { type: 'jobs.retention', cadence: 'daily' },
  { type: 'audit.retention', cadence: 'daily' },
  { type: 'assist.retention', cadence: 'daily' },
  { type: 'tenant.export.expire', cadence: 'daily' },
  { type: 'erasures.apply', cadence: 'daily' },
  { type: 'retention.apply', cadence: 'daily' },
  { type: 'tenants.remove', cadence: 'hourly' },
  { type: 'donations.reconcile', cadence: 'hourly' },
  { type: 'subscriptions.charge', cadence: 'hourly' },
  { type: 'results.mails', cadence: 'hourly' },
  { type: 'mail.outcomes', cadence: 'hourly' },
  { type: 'video.audio.plan', cadence: 'hourly' },
  { type: 'content.podcast-cover.plan', cadence: 'hourly' },
];

/**
 * A handler for a tenant job: validated payload, tenant-scoped unit of work, and a principal with
 * the tenant's current access. Exported for the test that proves the status reaches the handler.
 */
export function tenantJob<T extends JobType>(
  { uow, identity }: { uow: UnitOfWork; identity: Pick<IdentityStore, 'tenantAccess'> },
  type: T,
  handler: (ctx: TransactionContext, payload: JobPayload<T>) => Promise<JobOutcome | void>
): JobHandler {
  return async (job: JobRecord) => {
    if (job.tenantId === null) throw new Error(`${type} is a tenant job but has no tenant`);
    const payload = parseJobPayload(type, job.payload);
    const access = await identity.tenantAccess(job.tenantId);
    return uow.run(systemPrincipal(job.tenantId, `jobs:${type}`, access), (ctx) =>
      handler(ctx, payload)
    );
  };
}

/** A handler for a platform job: never runs with a tenant set. */
function platformJob(type: JobType, handler: () => Promise<unknown>): JobHandler {
  return async (job: JobRecord) => {
    if (job.tenantId !== null) throw new Error(`${type} is a platform job but has a tenant`);
    parseJobPayload(type, job.payload);
    await handler();
  };
}

/**
 * Run `fn` for every tenant, each in its own unit of work (ADR 011 rule 1: platform jobs use
 * per-tenant transactions), and add up what it returns. One tenant's failure does not stop the
 * others; it is reported, and the job fails afterwards so the worker retries it (TODO #74).
 */
async function forEachTenant(
  job: string,
  tenantIds: () => Promise<string[]>,
  fn: (tenantId: string) => Promise<number>,
  errors?: ErrorReporter
): Promise<number> {
  let total = 0;
  const failed: string[] = [];
  for (const id of await tenantIds())
    try {
      total += await fn(id);
    } catch (e) {
      errors?.capture(e, { tenantId: id, job });
      failed.push(id);
    }
  if (failed.length) throw new Error(`${job} failed for ${failed.length} tenant(s)`);
  return total;
}

/**
 * `media.orphans` (TODO #10): the tenant list comes from the platform role, then each tenant is
 * swept as mycel_app, so the sweep reads `media` under RLS and never across tenants.
 */
export function sweepAllMediaOrphans(
  uow: UnitOfWork,
  tenantIds: () => Promise<string[]>,
  errors?: ErrorReporter
): Promise<number> {
  return forEachTenant(
    'media.orphans',
    tenantIds,
    async (id) => (await sweepMediaOrphans(uow, systemPrincipal(id, 'jobs:media.orphans'))).length,
    errors
  );
}

/** `tenant.export.expire` (TODO #28): per tenant, as mycel_app under that tenant's context. */
export function expireAllExports(
  operatorDb: ReturnType<typeof createDb>,
  blobs: BlobStore,
  tenantIds: () => Promise<string[]>,
  now: Date,
  errors?: ErrorReporter
): Promise<number> {
  return forEachTenant(
    'tenant.export.expire',
    tenantIds,
    (id) => expireExports(operatorDb, blobs, id, now),
    errors
  );
}

/**
 * `erasures.apply`: every tenant's register, each in its own transaction on the operator
 * connection (`applyErasures` enters mycel_erasure for that tenant only). A tenant without
 * registrations costs one indexed read.
 */
export function applyAllErasures(
  operatorDb: ReturnType<typeof createDb>,
  tenantIds: () => Promise<string[]>,
  errors?: ErrorReporter
): Promise<number> {
  return forEachTenant('erasures.apply', tenantIds, (id) => applyErasures(operatorDb, id), errors);
}

/**
 * `retention.apply`: per tenant, read its retention setting as any use case would (mycel_app under
 * RLS), take the cut-offs from core and delete what passed them on the operator connection
 * (`applyRetention` enters mycel_retention for that tenant only). Runs whatever the tenant's
 * status: it accepts no command, publishes nothing and sends nothing, and a suspended site's
 * visitors are owed the same terms.
 */
export function applyAllRetention(
  uow: UnitOfWork,
  operatorDb: ReturnType<typeof createDb>,
  tenantIds: () => Promise<string[]>,
  now: Date,
  errors?: ErrorReporter
): Promise<number> {
  return forEachTenant(
    'retention.apply',
    tenantIds,
    async (id) => {
      const { value } = await uow.run(systemPrincipal(id, 'jobs:retention.apply'), (ctx) =>
        ctx.siteSettings.retention()
      );
      const gone = await applyRetention(operatorDb, id, retentionCutoffs(now, value));
      return (
        gone.outbox + gone.mailIntents + gone.submissions + gone.admissions + gone.readerActivity
      );
    },
    errors
  );
}

/**
 * `donations.reconcile` (ADR 005 rule 4): per tenant, the payments left open, then each one
 * checked in a transaction of its own, so a provider that does not answer about one payment
 * leaves the others settled. Called without the registry: the ledger entry with cause
 * `reconcile` is the record, not an audit row per payment per hour. Returns how many it asked
 * after; a payment the provider could not answer about is tried again next hour.
 */
export function reconcileAllDonations(
  uow: UnitOfWork,
  tenantIds: () => Promise<string[]>,
  errors?: ErrorReporter
): Promise<number> {
  return forEachTenant(
    'donations.reconcile',
    tenantIds,
    async (id) => {
      const principal = systemPrincipal(id, 'jobs:donations.reconcile');
      const due = await uow.run(principal, (ctx) => dueDonations(ctx));
      let asked = 0;
      for (const paymentId of due)
        try {
          await uow.run(principal, (ctx) => checkPayment(ctx, paymentId, 'reconcile'));
          asked++;
        } catch {
          // `checkPayment` logged which adapter did not answer; next hour asks again.
        }
      return asked;
    },
    errors
  );
}

/**
 * `subscriptions.charge` (ADR 005 rules 4 and 5, MY-254): per tenant, first the charge attempts
 * whose answer never came and that waited a quarter of an hour (asked after by key, ADR 019 rule
 * 6), then every subscription whose period ended, each charged in its own transactions
 * (`chargeSubscription`). Hourly, so a charge is at most an hour late; the cycle does not move
 * with it (brief choice 4). A subscription that throws is left for the next hour. Called without
 * the registry, like the reconciliation: the subscription's ledger is the record. Returns how
 * many attempts it settled and subscriptions it charged, failed or ended; one still in flight or
 * waiting is not counted.
 */
export function chargeAllSubscriptions(
  uow: UnitOfWork,
  tenantIds: () => Promise<string[]>,
  errors?: ErrorReporter
): Promise<number> {
  return forEachTenant(
    'subscriptions.charge',
    tenantIds,
    async (id) => {
      const principal = systemPrincipal(id, 'jobs:subscriptions.charge');
      let handled = 0;
      for (const key of await uow.run(principal, (ctx) => staleChargeAttempts(ctx)))
        try {
          const result = await reconcileChargeAttempt(uow, principal, key);
          if (result === 'recorded' || result === 'none-made') handled++;
        } catch {
          // The provider or the database did not answer about this one; next hour asks again.
        }
      for (const subscriptionId of await uow.run(principal, (ctx) => dueSubscriptions(ctx)))
        try {
          const result = await chargeSubscription(uow, principal, subscriptionId);
          if (result !== 'not-due' && result !== 'in-flight' && result !== 'no-provider') handled++;
        } catch {
          // `chargeSubscription` leaves an attempt it could not settle `unknown`; next hour.
        }
      return handled;
    },
    errors
  );
}

/**
 * `results.mails`: per tenant, one transaction that marks the campaigns that closed, the steps that
 * were reached and the month that ended, and publishes their reports; the outbox subscribers mail
 * them. Hourly, because each site has its own morning and a step is news within the hour. The
 * tenant's status goes along, so a suspended site reports nothing.
 */
export function reportAllResults(
  uow: UnitOfWork,
  identity: Pick<IdentityStore, 'tenantAccess'>,
  tenantIds: () => Promise<string[]>,
  errors?: ErrorReporter
): Promise<number> {
  return forEachTenant(
    'results.mails',
    tenantIds,
    async (id) =>
      uow.run(
        systemPrincipal(id, 'jobs:results.mails', await identity.tenantAccess(id)),
        reportResults
      ),
    errors
  );
}

/** What the export jobs need: the store the archives go to and the version in the manifest. */
export interface ExportJobConfig {
  blobs: BlobStore;
  mycelVersion: string;
  /** EXPORT_RETENTION_DAYS. */
  retentionDays?: number | undefined;
  /** Where a failed export is logged (its row says `failed`; the administrator asks again). */
  log?: Logger | undefined;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** What `mail.reconcile` needs besides the unit of work: the provider and the message builders. */
export interface MailJobDeps {
  mailer: Mailer;
  /** Where `mail.outcomes` reads bounces and complaints; without it that job does nothing. */
  feedback?: MailFeedback | undefined;
  /** The same at a provider with an account per site (`BULK_MAILER`). */
  siteFeedback?: SiteMailFeedback | undefined;
  clock: Clock;
  /** Per subscriber name, how to rebuild its message from the event (`MailSource`). */
  sources: MailSources;
  reconcileLagMs?: number | undefined;
  /** The outbox event by id; `readOutboxEvent` on the operator connection unless a test sets it. */
  readEvent?: (id: string) => Promise<DomainEvent | null>;
}

/**
 * `mail.reconcile` (brief #22C decision 6). Not a `tenantJob`: `reconcileMail` opens its own
 * units of work, three per send like the outbox subscriber. The event comes from the outbox as
 * mycel_worker, the cross-tenant log ADR 011 rule 1 allows, and is used only when its tenant is
 * the job's. A suspended tenant sends nothing and is looked at again in a day (ADR 015 rule 7),
 * like `content.publish`. A missing event or an unknown subscriber is a programming error: the
 * job fails and, exhausted, stays visible (#17).
 */
export function mailReconcileJob({
  uow,
  identity,
  readEvent,
  ...mail
}: MailJobDeps & {
  uow: UnitOfWork;
  identity: Pick<IdentityStore, 'tenantAccess'>;
  readEvent: (id: string) => Promise<DomainEvent | null>;
}): JobHandler {
  return async (job: JobRecord) => {
    if (job.tenantId === null) throw new Error('mail.reconcile is a tenant job but has no tenant');
    const { key, subscriber, eventId } = parseJobPayload('mail.reconcile', job.payload);
    const access = await identity.tenantAccess(job.tenantId);
    if (access.status === 'suspended')
      return { next: new Date(mail.clock.now().getTime() + DAY_MS) };
    const event = await readEvent(eventId);
    if (!event) throw new Error(`mail.reconcile ${key}: outbox event ${eventId} not found`);
    if (event.tenantId !== job.tenantId)
      throw new Error(`mail.reconcile ${key}: event ${eventId} belongs to another tenant`);
    const source = Object.hasOwn(mail.sources, subscriber) ? mail.sources[subscriber] : undefined;
    if (!source) throw new Error(`mail.reconcile ${key}: no mail source for ${subscriber}`);
    if (!intentOf(key, subscriber, event.id))
      throw new Error(`mail.reconcile ${key}: key does not match subscriber and event`);
    const message = await source(event, key);
    const neverSent = (ctx: TransactionContext) => allowNewSignup(ctx, event);
    return reconcileMail({ ...mail, uow, neverSent }, event, subscriber, message, key);
  };
}

export function jobHandlers({
  uow,
  operatorDb,
  identity,
  mail,
  tenantIds = async () => (await listTenants(operatorDb)).map((t) => t.id),
  retentionDays = 30,
  auditRetentionDays = 400,
  errors,
  assist,
  exports,
  connections,
  editions,
  audio,
  socialConversation,
  removals,
  starter,
}: {
  uow: UnitOfWork;
  operatorDb: ReturnType<typeof createDb>;
  identity: Pick<IdentityStore, 'tenantAccess'>;
  mail: MailJobDeps;
  /** Every tenant id, for platform jobs that work per tenant; tests pass their own. */
  tenantIds?: () => Promise<string[]>;
  /** JOBS_RETENTION_DAYS: finished jobs older than this are deleted daily. */
  retentionDays?: number;
  /** AUDIT_RETENTION_DAYS: audit rows older than this are deleted daily (never under 30). */
  auditRetentionDays?: number;
  /** Per-tenant failures inside a platform job, which the job itself reports only in sum. */
  errors?: ErrorReporter | undefined;
  assist?: {
    model: TextModel | null;
    vision?: VisionModel | null;
    timeoutMs: number;
    retentionDays: number;
    clock: Clock;
  };
  /** The export jobs (TODO #28); without it they fail, which suites that build no archive allow. */
  exports?: ExportJobConfig | undefined;
  connections?: Pick<ConnectionDispatchDeps, 'sources' | 'transport'> & {
    mailchimpSync?: (tenantId: string, intentId: string) => Promise<boolean>;
  };
  /** Newsletter delivery; without it the job fails, which suites that send no edition allow. */
  editions?: EditionMailDeps | undefined;
  /** The codec; without it the audio job fails, which suites that decode nothing allow. */
  audio?: AudioExtractor | undefined;
  socialConversation?: { enabled: boolean; refresh(tenantId: string): Promise<void> };
  /** Removing registered sites; without it the job fails, which suites that remove none allow. */
  removals?: Pick<RemovalDeps, 'blobs' | 'by' | 'log'> | undefined;
  /** Filling a new site; without it the job fails, which suites that fill none allow. */
  starter?: Pick<StarterDeps, 'invoker' | 'load'> | undefined;
}): JobHandlers {
  const exportConfig = (): ExportJobConfig => {
    if (!exports) throw new Error('the export jobs are not configured in this worker');
    return exports;
  };
  return {
    'social-conversation.plan': platformJob('social-conversation.plan', async () => {
      if (!socialConversation?.enabled) return;
      await forEachTenant(
        'social-conversation.plan',
        tenantIds,
        (id) =>
          uow.run(systemPrincipal(id, 'jobs:social-conversation.plan'), async (ctx) => {
            await ctx.jobs.enqueue({
              type: 'social-conversation.refresh',
              key: jobKey('social-conversation.refresh', id),
              runAt: ctx.clock.now(),
              payload: {},
            });
            return 1;
          }),
        errors
      );
    }),
    'social-conversation.refresh': async (job) => {
      if (!job.tenantId) throw new Error('social-conversation.refresh needs a tenant');
      parseJobPayload('social-conversation.refresh', job.payload);
      await socialConversation?.refresh(job.tenantId);
    },
    'connections.mailchimp.sync': async (job) => {
      if (!job.tenantId || !connections?.mailchimpSync)
        throw new Error('Mailchimp comparison is not configured');
      const { intentId } = parseJobPayload('connections.mailchimp.sync', job.payload);
      const again = await connections.mailchimpSync(job.tenantId, intentId);
      return again && job.key === `connections.mailchimp.sync:${intentId}`
        ? { next: new Date(mail.clock.now().getTime() + 3600_000) }
        : {};
    },
    'connections.run': async (job) => {
      if (!job.tenantId) throw new Error('connections.run requires a tenant');
      const { intentId } = parseJobPayload('connections.run', job.payload);
      if (!connections) throw new Error('connection transport is not configured');
      return runConnectionIntent(
        { uow, identity, clock: mail.clock, ...connections },
        job.tenantId,
        intentId
      );
    },
    'video.create': async (job) => {
      if (!job.tenantId) throw new Error('video.create needs a tenant');
      const { videoId } = parseJobPayload('video.create', job.payload);
      const access = await identity.tenantAccess(job.tenantId);
      await runVideoCreate(
        uow,
        systemPrincipal(job.tenantId, 'jobs:video.create', access),
        videoId
      );
      return {};
    },
    // Not a `tenantJob`: decoding takes minutes, between two short units of work. It runs whatever
    // the tenant's status: it publishes nothing, and what it stores counts towards the site's limit.
    'video.audio': async (job) => {
      if (!job.tenantId) throw new Error('video.audio needs a tenant');
      if (!audio) throw new Error('the audio job is not configured in this worker');
      const payload = parseJobPayload('video.audio', job.payload);
      const access = await identity.tenantAccess(job.tenantId);
      const principal = systemPrincipal(job.tenantId, 'jobs:video.audio', access);
      return holdLease(operatorDb, job, (signal) =>
        deriveVideoAudio({ uow, principal, extractor: audio, signal }, payload)
      );
    },
    'video.audio.plan': platformJob('video.audio.plan', () =>
      forEachTenant(
        'video.audio.plan',
        tenantIds,
        async (id) =>
          uow.run(
            systemPrincipal(id, 'jobs:video.audio.plan', await identity.tenantAccess(id)),
            planMissingAudio
          ),
        errors
      )
    ),
    // Not a `tenantJob`: it sends ordinary commands, each a transaction of its own, for up to a
    // minute. Its actor is not `jobs:<type>` but the one that marks the examples as examples.
    'starter.place': async (job) => {
      if (!job.tenantId) throw new Error('starter.place needs a tenant');
      if (!starter) throw new Error('filling a new site is not configured in this worker');
      const input = parseJobPayload('starter.place', job.payload);
      const access = await identity.tenantAccess(job.tenantId);
      const sender = systemPrincipal(job.tenantId, STARTER_SENDER, access);
      await holdLease(operatorDb, job, () =>
        runStarter({ uow, errors, ...starter }, sender, input, job.attempts)
      );
    },
    'assist.run': async (job) => {
      if (!job.tenantId) throw new Error('assist.run needs a tenant');
      const { suggestionId } = parseJobPayload('assist.run', job.payload);
      const access = await identity.tenantAccess(job.tenantId);
      return runAssistSuggestion({
        uow,
        model: assist?.model ?? null,
        tenantId: job.tenantId,
        suggestionId,
        attempts: job.attempts,
        timeoutMs: assist?.timeoutMs ?? 30000,
        now: () => (assist?.clock ?? mail.clock).now(),
        access,
      });
    },
    // In the default pool, which runs one job after another: one picture at a time per worker.
    'assist.framing': async (job) => {
      if (!job.tenantId) throw new Error('assist.framing needs a tenant');
      const { suggestionId } = parseJobPayload('assist.framing', job.payload);
      return runFramingSuggestion({
        uow,
        model: assist?.vision ?? null,
        tenantId: job.tenantId,
        suggestionId,
        attempts: job.attempts,
        now: () => (assist?.clock ?? mail.clock).now(),
        access: await identity.tenantAccess(job.tenantId),
      });
    },
    'assist.retention': platformJob('assist.retention', async () => {
      const days = assist?.retentionDays ?? 30;
      const before = new Date((assist?.clock ?? mail.clock).now().getTime() - days * DAY_MS);
      // Like the other per-tenant platform jobs: one failing tenant does not stop the rest (#84).
      await forEachTenant(
        'assist.retention',
        tenantIds,
        (id) => retainAssistSuggestions(uow, id, before),
        errors
      );
    }),
    // A recheck is not a publication: it runs whatever the status (`requireActive` is for #8a).
    'hostnames.reverify': tenantJob({ uow, identity }, 'hostnames.reverify', reverifyHostname),
    'mailing.domain.reverify': tenantJob({ uow, identity }, 'mailing.domain.reverify', (ctx) =>
      reverifySendingDomain(ctx)
    ),
    'content.publish': tenantJob({ uow, identity }, 'content.publish', publishScheduled),
    'mailing.edition.schedule': async (job) => {
      const run = tenantJob({ uow, identity }, 'mailing.edition.schedule', runScheduledEdition);
      try {
        return await run(job);
      } catch (error) {
        // A refusal rolls the whole send back before the overview records why it stayed a draft.
        if (!(error instanceof UseCaseError) && job.attempts < job.maxAttempts) throw error;
        const reason =
          error instanceof UseCaseError
            ? error.code === 'limit_exceeded'
              ? 'limit'
              : error.code === 'suspended'
                ? 'suspended'
                : error.code === 'forbidden'
                  ? 'authorization'
                  : 'readiness'
            : 'failed';
        await tenantJob({ uow, identity }, 'mailing.edition.schedule', (ctx, payload) =>
          failEditionSchedule(ctx, payload, reason)
        )(job);
        if (!(error instanceof UseCaseError)) throw error;
        return {};
      }
    },
    // Drawing a card is not publishing: a suspended site keeps the cards it has.
    'content.share-card': tenantJob({ uow, identity }, 'content.share-card', renderShareCard),
    'content.share-cards': tenantJob({ uow, identity }, 'content.share-cards', (ctx) =>
      renderShareCards(ctx)
    ),
    'content.podcast-cover': tenantJob(
      { uow, identity },
      'content.podcast-cover',
      renderPodcastCover
    ),
    'content.podcast-cover.plan': platformJob('content.podcast-cover.plan', () =>
      forEachTenant(
        'content.podcast-cover.plan',
        tenantIds,
        async (id) =>
          uow.run(
            systemPrincipal(id, 'jobs:content.podcast-cover.plan', await identity.tenantAccess(id)),
            planMissingPodcastCovers
          ),
        errors
      )
    ),
    'events.partitions': platformJob('events.partitions', () => createEventPartitions(operatorDb)),
    'donations.refund': async (job) => {
      if (!job.tenantId) throw new Error('donations.refund needs a tenant');
      const payload = parseJobPayload('donations.refund', job.payload);
      const access = await identity.tenantAccess(job.tenantId);
      await dispatchRefund(
        uow,
        systemPrincipal(job.tenantId, 'jobs:donations.refund', access),
        payload
      );
    },
    'donations.reconcile': platformJob('donations.reconcile', () =>
      reconcileAllDonations(uow, tenantIds, errors)
    ),
    'subscriptions.charge': platformJob('subscriptions.charge', () =>
      chargeAllSubscriptions(uow, tenantIds, errors)
    ),
    'results.mails': platformJob('results.mails', () =>
      reportAllResults(uow, identity, tenantIds, errors)
    ),
    'rate_limits.sweep': platformJob('rate_limits.sweep', () => sweepRateLimits(operatorDb)),
    // Deleting files is not publishing: a suspended tenant's purge still runs.
    'media.purge': tenantJob({ uow, identity }, 'media.purge', purgeMedia),
    'media.orphans': platformJob('media.orphans', () =>
      sweepAllMediaOrphans(uow, tenantIds, errors)
    ),
    'jobs.retention': platformJob('jobs.retention', () =>
      deleteFinishedJobs(operatorDb, retentionDays)
    ),
    'audit.retention': platformJob('audit.retention', () =>
      deleteExpiredAudit(operatorDb, auditRetentionDays)
    ),
    'mail.outcomes': platformJob('mail.outcomes', async () => {
      if (mail.feedback)
        await readMailOutcomes({
          feedback: mail.feedback,
          siteFeedback: mail.siteFeedback,
          uow,
          clock: mail.clock,
          tenantIds,
          errors,
        });
    }),
    'mail.reconcile': mailReconcileJob({
      uow,
      identity,
      readEvent: (id) => readOutboxEvent(operatorDb, id),
      ...mail,
    }),
    // Not a `tenantJob`: `deliverEdition` opens its own units of work, a few per recipient like
    // any mail (`sendOnce`), as mycel_app under the job's tenant. It answers a suspension itself.
    'mailing.edition.deliver': async (job) => {
      if (job.tenantId === null)
        throw new Error('mailing.edition.deliver is a tenant job but has no tenant');
      if (!editions) throw new Error('newsletter delivery is not configured in this worker');
      const { editionId } = parseJobPayload('mailing.edition.deliver', job.payload);
      return deliverEdition(editions, job.tenantId, editionId);
    },
    // Not a `tenantJob`, like the edition: `runAutomationStep` opens its own unit of work and
    // answers a suspension itself. Its mail goes out from the outbox (`mailing.automation.mail`).
    'mailing.automation.step': async (job) => {
      if (job.tenantId === null)
        throw new Error('mailing.automation.step is a tenant job but has no tenant');
      if (!editions) throw new Error('welcome series are not configured in this worker');
      const payload = parseJobPayload('mailing.automation.step', job.payload);
      return runAutomationStep(editions, job.tenantId, payload);
    },
    // Not a `tenantJob`: `exportTenant` reads as mycel_app in its own repeatable-read transaction
    // on the operator connection, and the run outlives any one unit of work. Runs whatever the
    // tenant's status (ADR 015 rule 7: leaving is never gated).
    'tenant.export': async (job) => {
      const { exportId } = parseJobPayload('tenant.export', job.payload);
      const config = exportConfig();
      return runExportJob(
        {
          operatorDb,
          blobs: config.blobs,
          clock: mail.clock,
          mycelVersion: config.mycelVersion,
          retentionDays: config.retentionDays ?? DEFAULT_EXPORT_RETENTION_DAYS,
          log: config.log,
        },
        job,
        exportId
      );
    },
    'tenant.export.expire': platformJob('tenant.export.expire', () =>
      expireAllExports(operatorDb, exportConfig().blobs, tenantIds, mail.clock.now(), errors)
    ),
    // Not a `tenantJob`: applying needs the operator connection, which may enter mycel_erasure
    // (0019); a unit of work runs as mycel_app and is refused. Only the job's own tenant, from
    // the row, never from the payload. Runs whatever the tenant's status (ADR 015 rule 7 as
    // amended 2026-11-10): it publishes and sends nothing. A failure is retried by the worker;
    // the daily `erasures.apply` picks up whatever exhausted its attempts.
    'supporter.erase': async (job) => {
      if (job.tenantId === null)
        throw new Error('supporter.erase is a tenant job but has no tenant');
      parseJobPayload('supporter.erase', job.payload);
      await applyErasures(operatorDb, job.tenantId);
      // Archives the apply expired lose their file now, not at the next daily expire.
      if (exports) await expireExports(operatorDb, exports.blobs, job.tenantId, mail.clock.now());
    },
    // ADR 034: the same per-tenant apply, planned by `content.person.erase`; same rules as above.
    'person.erase': async (job) => {
      if (job.tenantId === null) throw new Error('person.erase is a tenant job but has no tenant');
      parseJobPayload('person.erase', job.payload);
      await applyErasures(operatorDb, job.tenantId);
      if (exports) await expireExports(operatorDb, exports.blobs, job.tenantId, mail.clock.now());
    },
    'erasures.apply': platformJob('erasures.apply', () =>
      applyAllErasures(operatorDb, tenantIds, errors)
    ),
    'retention.apply': platformJob('retention.apply', () =>
      applyAllRetention(uow, operatorDb, tenantIds, mail.clock.now(), errors)
    ),
    // On the operator connection, which alone may enter mycel_removal (0118).
    'tenants.remove': platformJob('tenants.remove', () => {
      if (!removals) throw new Error('removing sites is not configured in this worker');
      return removeRegisteredTenants({ uow, operatorDb, errors, ...removals });
    }),
  } satisfies Record<JobType, JobHandler>;
}
