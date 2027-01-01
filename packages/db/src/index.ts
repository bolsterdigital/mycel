import { unavailableMailchimp, type MailchimpDiscovery } from '@mycel/core';
import { mailchimpReceipts } from './connections/mailchimp-receipts.js';
// Postgres adapter (ADR 002). The only way to touch tenant data is `withTenant`, which opens a
// transaction, sets `app.tenant_id` for its duration, and hands the use case a Kysely instance.
// Kysely over an ORM: typed SQL without a second schema language, and RLS needs real SQL anyway.
//
// Three connections, three roles: the application pool connects as `mycel_app` (subject to RLS);
// the authentication pool as `mycel_authenticator`, which can only enter `mycel_auth` (0007,
// `createIdentityStore`); the operator pool (migrations, seed, tenant directory writes, outbox
// drain, job claims, platform jobs) as the schema owner. Fronts get the unit of work and the
// identity store, never the operator pool.

import { personGroupRepository } from './people/groups.js';
import { campaignRepository } from './campaigns/repository.js';
import { paymentRepository } from './money/repository.js';
import { refundRepository } from './money/refunds.js';
import { subscriptionRepository } from './money/subscriptions.js';
import { bulkPlanRepository } from './content-bulk.js';
import { presenceRepository } from './presence/content-presence.js';

import { Kysely, PostgresDialect, sql } from 'kysely';
import pg from 'pg';
import {
  mayReadCredential,
  appDelivery,
  noopLogger,
  platformHostname,
  type BlobStore,
  type Clock,
  type DnsResolver,
  type Ids,
  type ImageProcessor,
  type InputHasher,
  type Logger,
  type MediaDelivery,
  type PlatformConfig,
  type Principal,
  type Signer,
  type TenantDirectory,
  type TenantInfo,
  type TransactionContext,
  type UnitOfWork,
} from '@mycel/core';
import { auditRepository } from './audit.js';
import { applicationName } from './infra/sessions.js';
import {
  analyticsSettingsRepository,
  integrationSettingsRepository,
  siteSettingsRepository,
  brandAssetsRepository,
} from './site-settings.js';
import { siteFontsRepository } from './theme/site-fonts.js';
import { connectionIntentsRepository } from './connections/connection-intents.js';
import {
  connectionRepository,
  credentialKey,
  hasPaymentCredential,
  paymentCredential,
} from './connections/connections.js';
import { assistRepository } from './assist.js';
import {
  authorRepository,
  contentRepository,
  patternRepository,
  sectionRepository,
  accessTierRepository,
} from './content.js';
import { episodeAudioRepository } from './content/episode-audio.js';
import { podcastRepository } from './content/podcasts.js';
import { personalFeedRepository } from './content/personal-feeds.js';
import { erasureRepository } from './erasures.js';
import { readerSessionRepository, signinLinkRepository } from './supporters/readers.js';
import { personErasureRepository } from './people/erasures.js';
import { tenantExportRepository } from './portability/tenant-exports.js';
import { hostnameRepository } from './hostnames.js';
import { sendingDomainRepository } from './mailing/sending-domains.js';
export { createSiteMailAccounts } from './mailing/mail-accounts.js';
import { sitePassRepository, siteVisibilityRepository } from './visibility/repository.js';
import { visitConnection } from './analytics/visit-connections.js';
import { launchStepRepository } from './launch/repository.js';
import { starterRepository } from './starter/repository.js';
import { resultMailsRepository } from './results/repository.js';
import { enterTenant } from './infra/roles.js';
import { sharedReads } from './infra/shared-reads.js';
import { jobScheduler } from './operations/jobs.js';
import { jobRecoveryRepository } from './infra/recovery.js';
import { mediaRepository } from './media.js';
import { videoRepository } from './media/video.js';
import { videoAudioRepository } from './media/video-audio.js';
import { navigationRepository } from './navigation/repository.js';
import { announcementRepository } from './announcements/repository.js';
import {
  apiKeyRepository,
  attentionReadsRepository,
  membershipRepository,
  operatorRepository,
} from './operators.js';
import { outboxEventBus } from './operations/outbox.js';
import {
  formFeedRepository,
  formMailRepository,
  formRepository,
  submissionRepository,
} from './forms.js';
import {
  mailArchivesRepository,
  mailAutomationsRepository,
  mailEditionsRepository,
  mailImagesRepository,
  mailSendsRepository,
} from './mailing.js';
import { mailFollowsRepository } from './mailing/follows.js';
import { rateLimiter } from './operations/rate-limit.js';
import { arrivalRepository } from './supporters/arrivals.js';
import { supporterRecordReader } from './supporters/records.js';
import { supporterRepository } from './supporters.js';
import type { Database } from './infra/schema.js';
import { trafficLedger } from './operations/traffic.js';
import { usageReader } from './operations/usage.js';
import { supporterAdmissions } from './infra/admissions.js';

export { conversationCache, publishedConversationLinks } from './content/social-conversation.js';
export type { Database } from './infra/schema.js';
export { credentialKey, encryptCredential, decryptCredential } from './connections/connections.js';
export { uuidv7, uuidv7Ids } from './infra/ids.js';
export {
  MAX_ATTEMPTS as OUTBOX_MAX_ATTEMPTS,
  drainOutbox,
  readOutboxEvent,
  startOutboxWorker,
  type DrainResult,
} from './operations/outbox.js';
export {
  deleteFinishedJobs,
  mailWaiting,
  ping,
  queueLag,
  type QueueLag,
} from './operations/ops.js';
export { sweepRateLimits } from './infra/janitor.js';
export { applyRetention } from './infra/retention.js';
export {
  opsCloseJob,
  opsDeadEvents,
  opsJobs,
  opsRetryEvent,
  opsRetryJob,
  opsSummary,
  opsUnresolvedMail,
  type OpsEvent,
  type OpsJob,
  type OpsMail,
  type OpsPage,
  type OpsTenantSummary,
  type Paged,
} from './infra/recovery.js';
export { deleteExpiredAudit } from './audit.js';
export { APPLY_BATCH, applyErasures, erasureStatus } from './erasures.js';
export { reindexSearch } from './content/search.js';
export { expireExports, runExportJob, type ExportJobDeps } from './portability/tenant-exports.js';
export {
  EXPORT_FORMAT,
  EXPORT_ORDER,
  TABLES,
  exportTenant,
  schemaVersion,
  type ExportManifest,
  type ExportOptions,
} from './portability/export.js';
export { STORAGE } from './portability/storage.js';
export { listSiteFontsOf, removeSiteFont, uploadSiteFontFace } from './theme/site-fonts.js';
export { importTenant, type ImportOptions, type ImportReport } from './portability/import.js';
export {
  JOB_LEASE_SECONDS,
  claimJobs,
  completeJob,
  createEventPartitions,
  ensureRecurring,
  failJob,
  holdLease,
  nextPeriod,
  touchJob,
  runJobs,
  startJobWorker,
  type Cadence,
  type JobHandler,
  type JobHandlers,
  type JobPool,
  type JobRunOutcome,
  type JobRunResult,
  type RecurringJob,
  type WorkerErrorContext,
  type WorkerHooks,
} from './operations/jobs.js';
export { createIdentityStore } from './operators.js';
export { eraseOperator, reapplyOperatorErasures, restoreTenantAdmin } from './operators/erasure.js';
export {
  applyTenantRemoval,
  listTenantRemovals,
  pendingTenantRemovals,
  registerTenantRemoval,
  revokeTenantRemoval,
} from './operations/removal.js';
export {
  connectVisits,
  disconnectVisits,
  getVisitConnection,
} from './analytics/visit-connections.js';
export { mediaRepository } from './media.js';
export { createSiteDirectory, SITE_CACHE_TTL_MS } from './hostnames.js';
export {
  FIRST_EVENT_MONTH,
  ensureEventPartitions,
  migrate,
  migrationsAhead,
} from './infra/migrate.js';
export { foreignSessions, sessionsWarning } from './infra/sessions.js';
export {
  createTenant,
  ensureTenant,
  getTenant,
  getTenantBySlug,
  listTenants,
  setEntitlements,
  setStatus,
  type NewTenant,
  type PlatformActor,
  type PlatformTenant,
} from './platform.js';

/**
 * A pool that names its process in `pg_stat_activity`, so a test run can say who else is on. `max`
 * is DB_POOL_MAX; connections open when they are needed.
 */
export function createDb(connectionString: string, max = 10): Kysely<Database> {
  const pool = new pg.Pool({ connectionString, max, application_name: applicationName() });
  return new Kysely<Database>({ dialect: new PostgresDialect({ pool }) });
}

/**
 * Run `fn` inside a transaction scoped to the principal's tenant, as `mycel_app`.
 *
 * The role switch is what lets the operator connection (the seed, the worker's subscribers, the
 * suites) do tenant work at all: since 0018 every `tenant_isolation` policy is bound to mycel_app,
 * so the schema owner sees no tenant row under forced RLS. On the fronts' mycel_app login it is a
 * no-op. Rejected: a role switch at each owner call site (one forgotten site reads zero rows
 * instead of failing), and a policy for the owner (TODO #20b decision 1).
 */
export async function withTenant<T>(
  db: Kysely<Database>,
  principal: Principal,
  fn: (trx: Kysely<Database>) => Promise<T>
): Promise<T> {
  return db.transaction().execute(async (trx) => {
    await enterTenant(trx, principal.tenantId);
    return fn(trx);
  });
}

export interface UnitOfWorkDeps {
  mailchimpDiscovery?: MailchimpDiscovery;
  clock: Clock;
  ids: Ids;
  signer: Signer;
  dns: DnsResolver;
  platform: PlatformConfig;
  /**
   * Storage, processing and delivery of media (TODO #10), wired by the composition root. Absent
   * in suites that touch no files: then `ctx.blobs` and `ctx.images` refuse when used.
   */
  media?: { blobs: BlobStore; images: ImageProcessor; delivery?: MediaDelivery } | undefined;
  videoProviderFor?: ((tenantId: string) => import('@mycel/core').VideoProvider | null) | undefined;
  brandProcessor?: import('@mycel/core').BrandProcessor | undefined;
  /** `ctx.log`; the composition root passes the process logger, suites get `noopLogger`. */
  log?: Logger | undefined;
  /** The audit input hash (AUDIT_HASH_KEY, TODO #17b); the Invoker hashes every command's input. */
  inputHasher: InputHasher;
  /** A separate 32-byte key for encrypted connector credentials, hex encoded. */
  connectionCredentialKey?: string | undefined;
  /** The outside visit counter; absent means no site has visits to read. */
  visitCounter?: import('@mycel/core').VisitCounter | undefined;
  assistProviderLabel?: string | null;
  visionProviderLabel?: string | null;
  /** Newsletter markup; absent in suites that render no mail: then `ctx.emailRenderer` refuses. */
  emailRenderer?: import('@mycel/core').EmailRenderer | undefined;
  /**
   * How bulk mail is sent (ADR 010 rule 8). Absent means what an installation without a mail
   * provider that manages domains has: every site sends from the installation's own address. A
   * function where the provider gives each site an account of its own.
   */
  bulkMail?: import('@mycel/core').BulkMailPolicy | BulkMailPolicyFor | undefined;
  /**
   * The payment provider (ADR 005 rule 3); absent means no donation can be started. One provider
   * for every site (the fake one), or one per transaction built from the site's own key, read
   * from its active `mollie` connection only when a call needs it.
   */
  paymentProvider?: import('@mycel/core').PaymentProvider | PaymentProviderFor | null | undefined;
}

/**
 * Builds a site's payment provider; `apiKey` reads its connection's key in this transaction, and
 * `connected` says whether there is one without reading it.
 */
export type PaymentProviderFor = (site: {
  tenantId: string;
  apiKey: () => Promise<string | null>;
  connected: () => Promise<boolean>;
}) => import('@mycel/core').PaymentProvider;

export type BulkMailPolicyFor = (tenantId: string) => import('@mycel/core').BulkMailPolicy;

const INSTALLATION_ADDRESS: import('@mycel/core').BulkMailPolicy = {
  sendsFrom: 'installation',
  domains: null,
};

const unconfigured = (port: string) =>
  new Proxy(
    {},
    {
      get: () => () => {
        throw new Error(`${port} is not configured in this unit of work`);
      },
    }
  );

/** `share` marks a request whose reads may share a transaction (`infra/shared-reads.ts`). */
export type SharingUnitOfWork = UnitOfWork & { share<T>(fn: () => Promise<T>): Promise<T> };

export function createUnitOfWork(db: Kysely<Database>, deps: UnitOfWorkDeps): SharingUnitOfWork {
  const connectionKey = deps.connectionCredentialKey
    ? credentialKey(deps.connectionCredentialKey)
    : null;
  const providerFor = (trx: Kysely<Database>, tenantId: string) => {
    const p = deps.paymentProvider;
    if (typeof p !== 'function') return p ?? null;
    let key: Promise<string | null> | undefined;
    return p({
      tenantId,
      apiKey: () =>
        (key ??= connectionKey
          ? paymentCredential(trx, tenantId, connectionKey)
          : Promise.resolve(null)),
      connected: async () => !!connectionKey && (await hasPaymentCredential(trx, tenantId)),
    });
  };
  const contextOf = (trx: Kysely<Database>, principal: Principal): TransactionContext => {
    const tenantId = principal.tenantId;
    return {
      principal,
      clock: deps.clock,
      ids: deps.ids,
      signer: deps.signer,
      dns: deps.dns,
      platform: deps.platform,
      events: outboxEventBus(trx),
      content: contentRepository(trx, tenantId),
      campaigns: campaignRepository(trx, tenantId),
      payments: paymentRepository(trx, tenantId),
      refunds: refundRepository(trx, tenantId),
      subscriptions: subscriptionRepository(trx, tenantId),
      paymentProvider: providerFor(trx, tenantId),
      bulkPlans: bulkPlanRepository(trx, tenantId),
      presence: presenceRepository(trx, tenantId),
      navigation: navigationRepository(trx, tenantId),
      announcements: announcementRepository(trx, tenantId),
      siteSettings: siteSettingsRepository(trx, tenantId),
      analyticsSettings: analyticsSettingsRepository(trx, tenantId),
      integrationSettings: integrationSettingsRepository(trx, tenantId),
      brandAssets: brandAssetsRepository(trx, tenantId),
      siteFonts: siteFontsRepository(trx, tenantId),
      brandProcessor:
        deps.brandProcessor ??
        (unconfigured('BrandProcessor') as import('@mycel/core').BrandProcessor),
      assist: assistRepository(trx, tenantId),
      mailchimpReceipts: mailchimpReceipts(trx, tenantId),
      mailchimpDiscovery: deps.mailchimpDiscovery ?? unavailableMailchimp,
      connections: connectionRepository(trx, tenantId, connectionKey, mayReadCredential(principal)),
      connectionIntents: connectionIntentsRepository(trx, tenantId),
      assistProviderLabel: deps.assistProviderLabel ?? null,
      visionProviderLabel: deps.visionProviderLabel ?? null,
      emailRenderer:
        deps.emailRenderer ??
        (unconfigured('EmailRenderer') as import('@mycel/core').EmailRenderer),
      authors: authorRepository(trx, tenantId),
      personGroups: personGroupRepository(trx, tenantId),
      sections: sectionRepository(trx, tenantId),
      podcasts: podcastRepository(trx, tenantId),
      episodeAudio: episodeAudioRepository(trx, tenantId),
      accessTiers: accessTierRepository(trx, tenantId),
      signinLinks: signinLinkRepository(trx, tenantId),
      readerSessions: readerSessionRepository(trx, tenantId),
      personalFeeds: personalFeedRepository(trx, tenantId),
      patterns: patternRepository(trx, tenantId),
      formMail: formMailRepository(trx, tenantId),
      formFeeds: formFeedRepository(trx, tenantId),
      forms: formRepository(trx, tenantId),
      submissions: submissionRepository(trx, tenantId),
      rateLimits: rateLimiter(trx, tenantId, deps.clock),
      supporters: supporterRepository(trx, tenantId, deps.ids),
      supporterRecords: supporterRecordReader(trx, tenantId),
      arrivals: arrivalRepository(trx),
      admissions: supporterAdmissions(trx, tenantId, deps.clock),
      mailSends: mailSendsRepository(trx, tenantId),
      mailEditions: mailEditionsRepository(trx, tenantId),
      mailArchives: mailArchivesRepository(trx, tenantId),
      mailAutomations: mailAutomationsRepository(trx, tenantId),
      mailFollows: mailFollowsRepository(trx, tenantId),
      sendingDomain: sendingDomainRepository(trx, tenantId),
      bulkMail:
        (typeof deps.bulkMail === 'function' ? deps.bulkMail(tenantId) : deps.bulkMail) ??
        INSTALLATION_ADDRESS,
      mailImages: mailImagesRepository(trx, tenantId),
      operators: operatorRepository(trx),
      members: membershipRepository(trx, tenantId),
      attentionReads: attentionReadsRepository(trx),
      siteVisibility: siteVisibilityRepository(trx, tenantId),
      sitePasses: sitePassRepository(trx, tenantId),
      visits: visitConnection(trx, tenantId, connectionKey, deps.visitCounter),
      starter: starterRepository(trx, tenantId),
      launchSteps: launchStepRepository(trx, tenantId),
      resultMails: resultMailsRepository(trx, tenantId),
      apiKeys: apiKeyRepository(trx, tenantId),
      hostnames: hostnameRepository(trx, tenantId),
      jobs: jobScheduler(trx, tenantId),
      jobRecovery: jobRecoveryRepository(trx, tenantId),
      usage: usageReader(trx, tenantId, deps.clock),
      traffic: trafficLedger(trx, tenantId),
      media: mediaRepository(trx, tenantId),
      videos: videoRepository(trx, tenantId),
      videoAudio: videoAudioRepository(trx, tenantId),
      videoProvider: deps.videoProviderFor?.(tenantId) ?? null,
      blobs: deps.media?.blobs ?? (unconfigured('BlobStore') as BlobStore),
      images: deps.media?.images ?? (unconfigured('ImageProcessor') as ImageProcessor),
      delivery: deps.media?.delivery ?? appDelivery,
      log: deps.log ?? noopLogger,
      audit: auditRepository(trx, tenantId),
      inputHasher: deps.inputHasher,
      erasures: erasureRepository(trx, tenantId, principal, deps.clock),
      personErasures: personErasureRepository(trx, tenantId, principal, deps.clock),
      exports: tenantExportRepository(trx, tenantId),
    };
  };
  const reads = sharedReads(db, (principal, fn) => withTenant(db, principal, fn));
  return {
    run: (principal, fn) => withTenant(db, principal, (trx) => fn(contextOf(trx, principal))),
    read: (principal, fn) => reads.read(principal, (trx) => fn(contextOf(trx, principal))),
    share: reads.share,
  };
}

/** Read-only tenant lookup over the `tenant_directory` view (0008): what mycel_app may see. */
export function createTenantDirectory(db: Kysely<Database>): TenantDirectory {
  const toInfo = (r: {
    id: string;
    slug: string;
    name: string;
    default_locale: string;
    locales: string[];
  }): TenantInfo => ({
    id: r.id,
    slug: r.slug,
    name: r.name,
    defaultLocale: r.default_locale,
    locales: r.locales,
  });
  return {
    async findById(id) {
      const r = await db
        .selectFrom('tenant_directory')
        .selectAll()
        .where('id', '=', id)
        .executeTakeFirst();
      return r ? toInfo(r) : null;
    },
    async findBySlug(slug) {
      const r = await db
        .selectFrom('tenant_directory')
        .selectAll()
        .where('slug', '=', slug)
        .executeTakeFirst();
      return r ? toInfo(r) : null;
    },
  };
}
