import { bunnyLibraries } from '../video/bunny.js';
import { fakeVisits } from '../visits/fake.js';
import { plausibleVisits } from '../visits/plausible.js';
import { bunnyTraffic } from '../video/bunny-traffic.js';
import { siteTraffic, trafficMeter, type TrafficMeter } from '../traffic.js';
import { ffmpegAudio } from '../video/audio.js';
import { yunetVision } from '../vision/yunet.js';
import { inspectMailchimp, createMailchimpRequester } from '../mailchimp/client.js';
import { mailchimpTransport } from '../mailchimp/transport.js';
// Composition root (docs/architecture/overview.md): the one place that turns configuration into
// adapter instances and hands fronts an Invoker. The HTTP server, the MCP server and the web app
// all call `createRuntime`, so no front wires adapters itself and none can wire them differently.
// Rejected: a composition file per front (the overview's first sketch), which the probe showed
// would triplicate config parsing, signer setup and subscriber lists.

import { createHash } from 'node:crypto';
import {
  Invoker,
  appDelivery,
  buildRegistry,
  FORM_MAIL_SUBSCRIBER,
  formMailSource,
  formMailSubscriber,
  CONFIRMATION_SUBSCRIBER,
  SIGNIN_MAIL_SUBSCRIBER,
  INVITE_MAIL_SUBSCRIBER,
  CLOSING_MAIL_SUBSCRIBER,
  closingMailSource,
  closingMailSubscriber,
  MILESTONE_MAIL_SUBSCRIBER,
  milestoneMailSource,
  milestoneMailSubscriber,
  MONTH_MAIL_SUBSCRIBER,
  monthMailSource,
  monthMailSubscriber,
  inviteMailSource,
  inviteMailSubscriber,
  listOpenInvitations,
  listSiteMembers,
  signinMailSource,
  signinMailSubscriber,
  GIVING_MAIL_SUBSCRIBER,
  givingMailSource,
  givingMailSubscriber,
  editionMailSource,
  editionTestMailSource,
  editionTestMailSubscriber,
  automationSubscriber,
  automationMailSubscriber,
  automationMailSource,
  automationTestMailSubscriber,
  automationTestMailSource,
  AUTOMATION_MAIL_SUBSCRIBER,
  followSubscriber,
  followTestMailSubscriber,
  followTestMailSource,
  FOLLOW_TEST_SUBSCRIBER,
  AUTOMATION_TEST_SUBSCRIBER,
  EDITION_SUBSCRIBER,
  EDITION_TEST_SUBSCRIBER,
  confirmationMailSource,
  confirmationMailSubscriber,
  siteAdminUrl,
  siteUrl,
  systemPrincipal,
  readUsage,
  issueHosterKey,
  releaseInvitation,
  revokeHosterKey,
  requestStarter,
  siteChanges,
  starterStanding,
  hasRunningGifts,
  paymentWebhookToken,
  supporterIngestSubscriber,
  type BlobStore,
  type Clock,
  SYNTHETIC_SOURCE,
  syntheticSource,
  formFeedSubscriber,
  formFeedSource,
  FORM_FEED_SOURCE,
  type ErrorReporter,
  type IdentityStore,
  type Logger,
  type MailFeedback,
  type Mailer,
  type PlatformConfig,
  type SiteAddress,
  type Signer,
  type SiteDirectory,
  type Subscriber,
  type TenantDirectory,
  type TenantStatus,
  type VisitConnectionInput,
  type UnitOfWork,
  PausingMailer,
  SitePausingMailer,
  SplitMailer,
} from '@mycel/core';
import {
  consoleErrorReporter,
  createLogger,
  currentContext,
  logLevelOf,
  Metrics,
  buildVersion,
  recordBuildInfo,
  runWithContext,
  sentryErrorReporter,
} from '@mycel/observability';
import {
  createDb,
  createIdentityStore,
  createSiteDirectory,
  createTenantDirectory,
  createTenant,
  createSiteMailAccounts,
  createUnitOfWork,
  eraseOperator,
  getTenant,
  getTenantBySlug,
  listTenants,
  connectVisits,
  disconnectVisits,
  getVisitConnection,
  listTenantRemovals,
  mailWaiting,
  opsCloseJob,
  opsDeadEvents,
  opsJobs,
  opsRetryEvent,
  opsRetryJob,
  opsSummary,
  opsUnresolvedMail,
  ping,
  queueLag,
  restoreTenantAdmin,
  registerTenantRemoval,
  revokeTenantRemoval,
  setEntitlements,
  setStatus,
  startJobWorker,
  startOutboxWorker,
  drainOutbox,
  uuidv7,
  uuidv7Ids,
  type JobHandlers,
  type NewTenant,
  type OpsPage,
  type PlatformActor,
  type PaymentProviderFor,
  type SharingUnitOfWork,
} from '@mycel/db';
import { AhaSendMailer, MARKETING_DAILY_MAX } from '@mycel/mail-ahasend';
import { ConsoleMailer, TemMailer } from '@mycel/mail-tem';
import { createSharpProcessor, createBrandProcessor } from '@mycel/media-sharp';
import { FakeTextModel } from '@mycel/core/fake-text-model';
import { FakeVisionModel } from '@mycel/core/fake-vision-model';
import { OpenAITextModel } from '@mycel/assist-openai';
import { createEmailRenderer } from '@mycel/render-email';
import { createAuthenticator, type Authenticator } from '../auth.js';
import { conversationService } from '../social/refresh.js';
import { publicJson } from '../social/public-json.js';
import { createDnsResolver } from './dns.js';
import { DirectoryPaymentProvider } from './fake-payments.js';
import { MolliePaymentProvider } from '@mycel/pay-mollie';
export { FAKE_CHOICES, type FakeChoice } from './fake-payments.js';
import type { HttpObservability } from '../app.js';
import { assessWorker, type WorkerReadiness } from '../health.js';
import type { PlatformDeps } from '../platform.js';
import { JOB_POOLS, PATIENT_JOBS, RECURRING_JOBS, jobHandlers } from '../jobs.js';
import { MAIL_WAIT_SECONDS, siteUse, startSignals } from '../signals.js';
import { loadStarterPhoto } from '../tenants/starter.js';
import { HmacSigner } from './signer.js';
import { blobStoreFor } from './blob-store.js';
import { inputHasherOf, loadConfig, platformOf, type RuntimeConfig } from './config.js';
import { webhookTransport } from '../webhook.js';

export type { TrafficCounter } from '../traffic.js';
export { createAuthenticator, type Authenticator, type AuthenticatorDeps } from '../auth.js';
// The configuration and the blob store moved out; callers keep importing them here.
export * from './config.js';
export * from './blob-store.js';

/** `Name <addr@x>` or `addr@x`. */
function parseAddress(value: string): { email: string; name?: string } {
  const m = /^\s*(.*?)\s*<([^>]+)>\s*$/.exec(value);
  return m && m[1] ? { name: m[1], email: m[2]! } : { email: m?.[2] ?? value.trim() };
}

/** Which process this runtime serves: the `service` field of every log line. */
export interface RuntimeOptions {
  service?: 'api' | 'web' | 'worker' | 'mcp' | 'cli';
  /** One finished log line; default stdout (the MCP server passes stderr). */
  writeLog?: (line: string) => void;
  /** A provider in place of the configured one: the load test's, which never sends a mail. */
  mailer?: Mailer & MailFeedback;
}

/** The worker's series (brief #17a decision 8); never a tenant id as a label. */
function workerMetrics(metrics: Metrics) {
  return {
    lag: {
      outboxLagSeconds: metrics.gauge(
        'mycel_outbox_lag_seconds',
        'Age of the oldest undelivered outbox event'
      ),
      outboxDead: metrics.gauge('mycel_outbox_dead', 'Outbox events that used up their attempts'),
      jobsLagSeconds: metrics.gauge(
        'mycel_jobs_lag_seconds',
        'Wait of the oldest due, claimable job'
      ),
      jobsExhausted: metrics.gauge('mycel_jobs_exhausted', 'Open jobs that used up their attempts'),
    },
    runs: metrics.counter('mycel_jobs_runs_total', 'Job runs by type and result'),
  };
}

/**
 * The platform's tenant and ops operations on one login, each mutation audited as `by()`: the
 * platform API binds them to the authentication login and a token fingerprint, `mycel` to the
 * operator login and `cli` (TODO #74). Each function enters mycel_platform or mycel_ops itself
 * (0010, 0016). Rejected: each front wiring the db functions itself, which is how the two lists
 * drifted apart.
 */
export function platformOperations(
  db: ReturnType<typeof createDb>,
  platform: PlatformConfig,
  by: () => PlatformActor,
  /** CONNECTION_CREDENTIAL_KEY, for the one thing here that is stored encrypted. */
  encryptionKey?: string
) {
  return {
    create: (input: Omit<NewTenant, 'id'>) =>
      createTenant(db, { id: uuidv7(), ...input }, platform, by()),
    list: () => listTenants(db),
    get: (id: string) => getTenant(db, id),
    bySlug: (slug: string) => getTenantBySlug(db, slug),
    setEntitlements: (id: string, document: unknown) => setEntitlements(db, id, document, by()),
    setStatus: (id: string, status: TenantStatus) => setStatus(db, id, status, by()),
    // ADR 035: erase an operator account by id; repair a tenant left without an admin.
    eraseOperator: (operatorId: string) => eraseOperator(db, operatorId, by()),
    restoreAdmin: (id: string, email: string) => restoreTenantAdmin(db, id, email, by()),
    // ADR 015 rule 7: the register of removed sites. The worker or `mycel` removes; this asks.
    removals: () => listTenantRemovals(db),
    revokeRemoval: (id: string) => revokeTenantRemoval(db, id, by()),
    // ADR 044 rule 9: a tenant's site in the visit counter, with the key that reads it.
    connectVisits: (id: string, input: VisitConnectionInput) =>
      connectVisits(db, id, input, encryptionKey, by()),
    visitConnection: (id: string) => getVisitConnection(db, id),
    disconnectVisits: (id: string) => disconnectVisits(db, id, by()),
    // Stuck rows without payloads.
    ops: {
      summary: () => opsSummary(db),
      jobs: (q: OpsPage) => opsJobs(db, q),
      outbox: (q: OpsPage) => opsDeadEvents(db, q),
      mail: (q: OpsPage) => opsUnresolvedMail(db, q),
      retryJob: (id: string) => opsRetryJob(db, id, by()),
      closeJob: (id: string) => opsCloseJob(db, id, by()),
      retryEvent: (id: string) => opsRetryEvent(db, id, by()),
    },
  };
}

/** The audit `actor_id` of a platform token: two tokens differ, the token is not kept. */
export const tokenFingerprint = (token: string): string =>
  createHash('sha256').update(token).digest('hex').slice(0, 8);

const OUTBOX_INTERVAL_MS = 1000;
const JOBS_INTERVAL_MS = 5000;

export interface Runtime {
  config: RuntimeConfig;
  /** The process logger; it adds the request or job context by itself (`runWithContext`). */
  log: Logger;
  /** Console line always, plus the tracker when ERROR_REPORTING_DSN is set. */
  errors: ErrorReporter;
  metrics: Metrics;
  /** What `createApp` needs for request ids, access lines, `/readyz` and `/metrics`. */
  http: HttpObservability;
  /** `select 1` over the application connection within a second (`/readyz` of api and web). */
  ready(): Promise<boolean>;
  /** The worker's `/readyz`: database, fresh loop ticks, queue lag. Needs DATABASE_URL. */
  workerReadiness(): Promise<WorkerReadiness>;
  platform: PlatformConfig;
  invoker: Invoker;
  uow: SharingUnitOfWork;
  conversationCounts: ReturnType<typeof conversationService>['read'];
  tenants: TenantDirectory;
  /** Hostname to site, as mycel_auth, cached (ADR 014). `invalidate` after an admin change. */
  sites: SiteDirectory & { invalidate(hostname?: string): void };
  /** The one builder of absolute site URLs (ADR 014 rule 6), bound to this platform. */
  siteUrl(site: SiteAddress, path?: string): string;
  clock: Clock;
  signer: Signer;
  mailer: Mailer;
  /** The installation's own sender (MAIL_FROM); a front names a site's newsletter sender by it. */
  mailFrom: { email: string; name?: string };
  /** Media files (TODO #10); the web front's delivery route reads variants from here. */
  blobs: BlobStore;
  /** Adds up the sound a site sends and writes it to its month once a minute (`traffic.ts`). */
  traffic: TrafficMeter;
  /** The fake payment provider's payments, for its screen; null unless PAYMENT_PROVIDER=fake. */
  fakePayments: DirectoryPaymentProvider | null;
  subscribers: Subscriber[];
  /** Authentication-time lookups (operators, memberships, keys) as mycel_auth. */
  identity: IdentityStore;
  /** Principal for a bearer token from `api_keys`, or null when unknown or revoked. */
  authenticateApiKey: Authenticator['authenticateApiKey'];
  /** Principal for an MCP session from MYCEL_API_KEY's row (stdio: whoever holds the env). */
  agentPrincipal: Authenticator['agentPrincipal'];
  /** The platform API's dependencies, or undefined without PLATFORM_API_TOKEN (TODO #16). */
  platformApi: PlatformDeps | undefined;
  /** Start draining the outbox and running due jobs in this process. Needs DATABASE_URL. */
  startWorker(): () => Promise<void>;
  /**
   * Deliver what the outbox holds now to the subscribers, in this process, until nothing is due:
   * a script that needs an event's effect before its next step (`demo:site`). Needs DATABASE_URL.
   */
  drainOutbox(): Promise<void>;
  close(): Promise<void>;
}

export function createRuntime(
  config: RuntimeConfig = loadConfig(),
  { service = 'api', writeLog, mailer: provider }: RuntimeOptions = {}
): Runtime {
  const clock: Clock = { now: () => new Date() };
  const log = createLogger({ service, level: logLevelOf(config.LOG_LEVEL), write: writeLog });
  const reporters: ErrorReporter[] = [consoleErrorReporter(log)];
  if (config.ERROR_REPORTING_DSN)
    reporters.push(
      sentryErrorReporter({
        dsn: config.ERROR_REPORTING_DSN,
        environment: config.ERROR_REPORTING_ENVIRONMENT ?? config.NODE_ENV,
        service,
        log,
      })
    );
  const errors: ErrorReporter = {
    capture: (error, context) => reporters.forEach((r) => r.capture(error, context)),
  };
  const metrics = new Metrics();
  recordBuildInfo(metrics);
  const signer = new HmacSigner(config.SIGNING_SECRET);
  const inputHasher = inputHasherOf(config);
  const poolMax = config.DB_POOL_MAX;
  const appDb = createDb(config.APP_DATABASE_URL, poolMax);
  const authDb = createDb(config.AUTH_DATABASE_URL, poolMax);
  const operatorDb = config.DATABASE_URL ? createDb(config.DATABASE_URL, poolMax) : null;
  const platform = platformOf(config);
  const blobs = blobStoreFor(config);
  const assistModel =
    config.ASSIST_PROVIDER === 'fake'
      ? new FakeTextModel()
      : config.ASSIST_PROVIDER === 'openai-compatible'
        ? new OpenAITextModel({
            baseUrl: config.ASSIST_BASE_URL!,
            ...(config.ASSIST_API_KEY ? { apiKey: config.ASSIST_API_KEY } : {}),
            label: config.ASSIST_PROVIDER_LABEL!,
            textModel: config.ASSIST_TEXT_MODEL!,
            visionModel: config.ASSIST_VISION_MODEL!,
          })
        : null;
  const assistProviderLabel =
    config.ASSIST_PROVIDER === 'none'
      ? null
      : (config.ASSIST_PROVIDER_LABEL ?? assistModel?.describe().label ?? null);
  // Every process knows the label, for the consent screen; only the worker looks at a picture.
  const visionModel =
    config.VISION_PROVIDER === 'none'
      ? null
      : config.VISION_PROVIDER === 'fake'
        ? new FakeVisionModel()
        : yunetVision();
  const dns = createDnsResolver();
  const fakePayments =
    config.PAYMENT_PROVIDER === 'fake'
      ? new DirectoryPaymentProvider(config.PAYMENT_FAKE_DIR!)
      : null;
  // Mollie per site (MY-252 PR 3): the key is the site's connection, read when a call needs it;
  // the webhook URL carries a capability for one payment and exists only on a public https API.
  const webhookBase =
    config.PUBLIC_API_URL && new URL(config.PUBLIC_API_URL).protocol === 'https:'
      ? `${config.PUBLIC_API_URL.replace(/\/$/, '')}/hooks/payments/`
      : null;
  const paymentProvider: PaymentProviderFor | DirectoryPaymentProvider | null =
    config.PAYMENT_PROVIDER === 'mollie'
      ? ({ tenantId, apiKey, connected }) =>
          new MolliePaymentProvider({
            apiKey,
            connected,
            origin: config.MOLLIE_API_ORIGIN,
            webhookUrl: webhookBase
              ? async (paymentId) =>
                  `${webhookBase}${encodeURIComponent(await paymentWebhookToken(signer, tenantId, paymentId))}`
              : undefined,
          })
      : fakePayments;
  const consoleMailer =
    config.MAILER === 'console'
      ? new ConsoleMailer(
          // Form templates may contain free text: retain only delivery metadata in logs.
          () => log.info('console mailer accepted'),
          config.MAIL_SPOOL_DIR
        )
      : null;
  const ownMailer: Mailer & MailFeedback = new PausingMailer(
    provider ??
      consoleMailer ??
      new TemMailer({
        secretKey: config.TEM_SECRET_KEY ?? '',
        projectId: config.TEM_PROJECT_ID ?? '',
        region: config.TEM_REGION,
      }),
    clock
  );
  // Newsletters through a provider whose terms allow them, from an account per site; every other
  // mail stays with `ownMailer` (ADR 010 rule 7). The configuration refuses it without the keys.
  const bulkMailer =
    config.BULK_MAILER === 'ahasend'
      ? new AhaSendMailer({
          parent: {
            accountId: config.AHASEND_ACCOUNT_ID ?? '',
            apiKey: config.AHASEND_API_KEY ?? '',
          },
          accounts: createSiteMailAccounts(appDb, config.CONNECTION_CREDENTIAL_KEY ?? ''),
          report: (message) => log.warn(message),
        })
      : null;
  const mailer: Mailer = bulkMailer
    ? new SplitMailer(ownMailer, new SitePausingMailer(bulkMailer, clock))
    : ownMailer;
  const mailchimpRequest = createMailchimpRequester(config.MAILCHIMP_FIXTURE_ORIGIN);
  const uow = createUnitOfWork(appDb, {
    clock,
    ids: uuidv7Ids,
    signer,
    dns,
    platform,
    paymentProvider,
    videoProviderFor: bunnyLibraries(config.BUNNY_VIDEO_LIBRARIES),
    media: { blobs, images: createSharpProcessor(), delivery: appDelivery },
    brandProcessor: createBrandProcessor(),
    log,
    inputHasher,
    connectionCredentialKey: config.CONNECTION_CREDENTIAL_KEY,
    visitCounter: config.VISIT_COUNTER === 'fake' ? fakeVisits() : plausibleVisits(),
    assistProviderLabel,
    visionProviderLabel: visionModel?.describe().label ?? null,
    emailRenderer: createEmailRenderer(),
    mailchimpDiscovery: { inspect: (key) => inspectMailchimp(key, mailchimpRequest) },
    // Scaleway TEM registers no domains for us (ADR 010 rule 7): the bulk mailer does, and the
    // console mailer pretends to.
    bulkMail: (tenantId) => ({
      sendsFrom: config.MAIL_SENDING_DOMAIN,
      domains: bulkMailer?.domainsOf(tenantId) ?? consoleMailer,
      ...(bulkMailer && { dailyMax: MARKETING_DAILY_MAX }),
      reserved: [parseAddress(config.MAIL_FROM).email.replace(/^.*@/, '').toLowerCase()],
    }),
  });
  const tenants = createTenantDirectory(appDb);
  const identity = createIdentityStore(authDb);
  const sites = createSiteDirectory(authDb);
  const auth = createAuthenticator({
    identity,
    uow,
    clock,
    agentToken: config.MYCEL_API_KEY,
    sessionId: uuidv7(),
    log,
  });
  const invoker = new Invoker(buildRegistry(), uow, {
    requestId: () => currentContext().requestId,
    log,
    errors,
  });
  const confirmation = {
    mailer,
    signer,
    clock,
    tenants,
    uow,
    from: parseAddress(config.MAIL_FROM),
    platform,
    access: (id: string) => identity.tenantAccess(id),
    reconcileLagMs: config.MAIL_RECONCILE_LAG_MINUTES * 60 * 1000,
  };
  const resultMail = {
    ...confirmation,
    preferencesOf: (id: string) => identity.preferencesOf(id),
  };
  const formMail = { ...confirmation, access: (id: string) => identity.tenantAccess(id) };
  const socialConversation = conversationService({
    db: appDb,
    uow,
    identity,
    clock,
    providers: {
      bluesky: config.SOCIAL_CONVERSATION_BLUESKY === '1',
      mastodon: new Set(config.SOCIAL_CONVERSATION_MASTODON_ORIGINS),
    },
    get: publicJson(createDnsResolver({ timeoutMs: 1000 })),
  });
  const subscribers = [
    supporterIngestSubscriber(uow),
    confirmationMailSubscriber(confirmation),
    formMailSubscriber(formMail),
    formFeedSubscriber(uow),
    signinMailSubscriber(confirmation),
    inviteMailSubscriber(confirmation),
    givingMailSubscriber(confirmation),
    closingMailSubscriber(resultMail),
    milestoneMailSubscriber(resultMail),
    monthMailSubscriber(resultMail),
    editionTestMailSubscriber(confirmation),
    automationSubscriber(confirmation),
    automationMailSubscriber(confirmation),
    automationTestMailSubscriber(confirmation),
    followSubscriber(confirmation),
    followTestMailSubscriber(confirmation),
  ];
  // What `mail.reconcile` rebuilds a message with, per mail subscriber above.
  const mailSources = {
    [CONFIRMATION_SUBSCRIBER]: confirmationMailSource(confirmation),
    [FORM_MAIL_SUBSCRIBER]: formMailSource(formMail),
    [SIGNIN_MAIL_SUBSCRIBER]: signinMailSource(confirmation),
    [INVITE_MAIL_SUBSCRIBER]: inviteMailSource(confirmation),
    [GIVING_MAIL_SUBSCRIBER]: givingMailSource(confirmation),
    [CLOSING_MAIL_SUBSCRIBER]: closingMailSource(resultMail),
    [MILESTONE_MAIL_SUBSCRIBER]: milestoneMailSource(resultMail),
    [MONTH_MAIL_SUBSCRIBER]: monthMailSource(resultMail),
    [EDITION_SUBSCRIBER]: editionMailSource(confirmation),
    [EDITION_TEST_SUBSCRIBER]: editionTestMailSource(confirmation),
    [AUTOMATION_MAIL_SUBSCRIBER]: automationMailSource(confirmation),
    [AUTOMATION_TEST_SUBSCRIBER]: automationTestMailSource(confirmation),
    [FOLLOW_TEST_SUBSCRIBER]: followTestMailSource(confirmation),
  };
  const stops: (() => Promise<void>)[] = [];
  // On the authentication login: each platform function enters mycel_platform itself (0010).
  // Each mutation writes its audit row with the token's fingerprint, never the token (#17b).
  const platformToken = config.PLATFORM_API_TOKEN;
  const by = () => ({
    actorId: tokenFingerprint(platformToken ?? ''),
    hasher: inputHasher,
    requestId: currentContext().requestId,
  });
  // The gifts are the site's own rows: read in its transaction, as its admin would (ADR 011).
  const runningGifts = (tenantId: string) =>
    uow.run(systemPrincipal(tenantId, 'platform'), hasRunningGifts);
  const changes = siteChanges(invoker.registry);
  const platformApi: PlatformDeps | undefined = platformToken
    ? {
        token: platformToken,
        store: {
          ...platformOperations(authDb, platform, by, config.CONNECTION_CREDENTIAL_KEY),
          // In the site's own transaction, so the hoster reads what the site's admin reads.
          usage: async (id) =>
            (await getTenant(authDb, id))
              ? uow.run(systemPrincipal(id, 'platform', await identity.tenantAccess(id)), readUsage)
              : null,
          invitations: async (id) =>
            (await getTenant(authDb, id))
              ? uow.run(
                  systemPrincipal(id, 'platform', await identity.tenantAccess(id)),
                  listOpenInvitations
                )
              : null,
          members: async (id) =>
            (await getTenant(authDb, id))
              ? uow.run(
                  systemPrincipal(id, 'platform', await identity.tenantAccess(id)),
                  listSiteMembers
                )
              : null,
          // As mycel_auth, which resolves a login's memberships already (ADR 011 rule 1): the same
          // question before any site is known, so mycel_platform needs no grant for it.
          sitesOf: async (who) =>
            (await identity.sitesOf(who)).map((s) => ({
              ...s,
              adminUrl: siteAdminUrl(platform, s.slug),
            })),
          sendInvitation: async (id, operatorId) => {
            if (!(await getTenant(authDb, id))) return null;
            const { actorId, requestId } = by();
            return uow.run(
              systemPrincipal(id, 'platform', await identity.tenantAccess(id)),
              (ctx) => releaseInvitation(ctx, operatorId, { actorId, requestId: requestId ?? null })
            );
          },
          issueKey: async (id, input) => {
            if (!(await getTenant(authDb, id))) return null;
            const { actorId, requestId } = by();
            return uow.run(
              systemPrincipal(id, 'platform', await identity.tenantAccess(id)),
              (ctx) => issueHosterKey(ctx, input, { actorId, requestId: requestId ?? null })
            );
          },
          revokeKey: async (id, keyId) => {
            if (!(await getTenant(authDb, id))) return null;
            const { actorId, requestId } = by();
            return uow.run(
              systemPrincipal(id, 'platform', await identity.tenantAccess(id)),
              (ctx) => revokeHosterKey(ctx, keyId, { actorId, requestId: requestId ?? null })
            );
          },
          get: async (id) => {
            const tenant = await getTenant(authDb, id);
            if (!tenant) return null;
            const starter = await uow.run(
              systemPrincipal(id, 'platform', await identity.tenantAccess(id)),
              (ctx) => starterStanding(ctx, tenant, changes)
            );
            return { ...tenant, adminUrl: siteAdminUrl(platform, tenant.slug), starter };
          },
          requestStarter: async (id, input) => {
            const tenant = await getTenant(authDb, id);
            if (!tenant) return null;
            const { actorId, requestId } = by();
            return uow.run(
              systemPrincipal(id, 'platform', await identity.tenantAccess(id)),
              async (ctx) => {
                await requestStarter(ctx, tenant, input, { actorId, requestId: requestId ?? null });
                return starterStanding(ctx, tenant, changes);
              }
            );
          },
          remove: (id, input) => registerTenantRemoval(authDb, id, input, by(), runningGifts),
        },
      }
    : undefined;

  const traffic = trafficMeter({
    uow,
    clock,
    log,
    exists: async (id) => (await getTenant(authDb, id)) !== null,
  });
  stops.push(traffic.stop);

  const ready = () => ping(appDb);
  const ticks: { outbox: number | null; jobs: number | null } = { outbox: null, jobs: null };
  // Defined on first use, so an api process without the worker exposes no empty worker series.
  let workerSeries: ReturnType<typeof workerMetrics> | undefined;
  const series = () => (workerSeries ??= workerMetrics(metrics));
  /** Every job and outbox delivery runs in its own log context. */
  const inJobContext = (handlers: JobHandlers): JobHandlers =>
    Object.fromEntries(
      Object.entries(handlers).map(([type, handler]) => [
        type,
        (job: Parameters<typeof handler>[0]) =>
          runWithContext({ job: type, ...(job.tenantId ? { tenantId: job.tenantId } : {}) }, () =>
            handler(job)
          ),
      ])
    );
  const inEventContext = (sub: Subscriber): Subscriber => ({
    ...sub,
    handle: (event) =>
      runWithContext({ eventId: event.id, tenantId: event.tenantId }, () => sub.handle(event)),
  });

  return {
    config,
    log,
    errors,
    metrics,
    http: {
      log,
      errors,
      metrics,
      newRequestId: () => uuidv7(),
      ready,
      metricsToken: config.METRICS_TOKEN,
    },
    ready,
    async workerReadiness() {
      if (!operatorDb) throw new Error('the worker needs DATABASE_URL (operator role)');
      const lag = await queueLag(operatorDb, PATIENT_JOBS).catch(() => null);
      if (lag)
        for (const [name, gauge] of Object.entries(series().lag))
          gauge.set(lag[name as keyof typeof lag]);
      return assessWorker({
        lag,
        ticks,
        now: Date.now(),
        intervalsMs: { outbox: OUTBOX_INTERVAL_MS, jobs: JOBS_INTERVAL_MS },
        maxLagSeconds: config.READY_MAX_LAG_SECONDS,
      });
    },
    platform,
    invoker,
    uow,
    conversationCounts: socialConversation.read,
    tenants,
    sites,
    siteUrl: (site, path) => siteUrl(site, platform, path),
    clock,
    signer,
    mailer,
    mailFrom: confirmation.from,
    blobs,
    traffic,
    fakePayments,
    subscribers,
    identity,
    authenticateApiKey: auth.authenticateApiKey,
    agentPrincipal: auth.agentPrincipal,
    platformApi,
    async drainOutbox() {
      if (!operatorDb) throw new Error('draining the outbox needs DATABASE_URL (operator role)');
      const subs = subscribers.map(inEventContext);
      while ((await drainOutbox(operatorDb, subs)).claimed > 0);
    },
    startWorker() {
      if (!operatorDb) throw new Error('the worker needs DATABASE_URL (operator role)');
      const side = Array.from({ length: config.MAIL_WORKERS });
      const outbox = side.map(() =>
        startOutboxWorker(operatorDb, subscribers.map(inEventContext), {
          intervalMs: OUTBOX_INTERVAL_MS,
          log,
          onError: errors.capture,
          onTick: () => void (ticks.outbox = Date.now()),
        })
      );
      const stopSignals = startSignals({
        lag: () => queueLag(operatorDb, PATIENT_JOBS),
        mailWaiting: () => mailWaiting(operatorDb, MAIL_WAIT_SECONDS),
        sites: async () => (await listTenants(operatorDb)).map((t) => t.id),
        use: siteUse(uow, identity),
        traffic: siteTraffic({
          uow,
          clock,
          video: bunnyTraffic(config.BUNNY_VIDEO_LIBRARIES, config.BUNNY_STATISTICS_KEY),
        }),
        mailQuota: config.MAIL_MONTHLY_QUOTA,
        errors,
        log,
      });
      const mail = {
        mailer,
        feedback: ownMailer,
        siteFeedback: bulkMailer ?? undefined,
        clock,
        sources: mailSources,
        reconcileLagMs: confirmation.reconcileLagMs,
      };
      const webhook = webhookTransport({ dns });
      const mailchimp = mailchimpTransport({ uow, identity, clock, request: mailchimpRequest });
      const handlers = jobHandlers({
        uow,
        operatorDb,
        identity,
        mail,
        editions: confirmation,
        audio: ffmpegAudio({ confined: config.NODE_ENV === 'production' }),
        starter: { invoker, load: loadStarterPhoto },
        socialConversation,
        retentionDays: config.JOBS_RETENTION_DAYS,
        auditRetentionDays: config.AUDIT_RETENTION_DAYS,
        errors,
        assist: {
          model: assistModel,
          vision: visionModel,
          timeoutMs: config.ASSIST_TIMEOUT_MS,
          retentionDays: config.ASSIST_RETENTION_DAYS,
          clock,
        },
        removals: {
          blobs,
          by: () => ({ actorId: 'worker', hasher: inputHasher }),
          log,
        },
        exports: {
          blobs,
          mycelVersion: buildVersion(),
          retentionDays: config.EXPORT_RETENTION_DAYS,
          log,
        },
        connections: {
          transport: {
            dispatch: (input) =>
              input.connection.provider === 'mailchimp'
                ? mailchimp.dispatch(input)
                : webhook.dispatch(input),
            reconcile: (input) =>
              input.connection.provider === 'mailchimp'
                ? mailchimp.reconcile!(input)
                : Promise.resolve('unknown'),
          },
          mailchimpSync: mailchimp.sync,
          sources: { [SYNTHETIC_SOURCE]: syntheticSource, [FORM_FEED_SOURCE]: formFeedSource },
        },
      });
      const stopJobs = startJobWorker(operatorDb, inJobContext(handlers), {
        intervalMs: JOBS_INTERVAL_MS,
        recurring: socialConversation.enabled
          ? [...RECURRING_JOBS, { type: 'social-conversation.plan', cadence: 'hourly' }]
          : RECURRING_JOBS,
        pools: JOB_POOLS.flatMap((pool) => (pool.name === 'mail' ? side.map(() => pool) : [pool])),
        log,
        onError: errors.capture,
        onTick: () => void (ticks.jobs = Date.now()),
        onRun: (job, result) => series().runs.inc({ type: job.type, result }),
      });
      const stop = async () => {
        await Promise.all([...outbox.map((s) => s()), stopJobs(), stopSignals()]);
      };
      stops.push(stop);
      return stop;
    },
    async close() {
      await Promise.all(stops.map((s) => s()));
      await appDb.destroy();
      await authDb.destroy();
      await operatorDb?.destroy();
    },
  };
}
