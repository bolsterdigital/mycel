// Runtime configuration: the one schema every process parses its environment with, and the
// settings derived from it once (platform, audit hasher, S3). Split from compose.ts so
// the composition root reads as wiring; `compose.ts` re-exports all of it, so no caller moved.
// Rejected: a schema per front (each would drift in what production refuses) and splitting the
// schema by subsystem (the production refinements read keys of several at once).

import { z } from 'zod';
import { normalizeHostname, type PlatformConfig } from '@mycel/core';
import type { S3BlobStoreConfig } from '@mycel/blob';
import { mastodonOrigin } from '../social/targets.js';
import { HmacInputHasher } from './signer.js';

const isHttps = (url: string | undefined) => url?.startsWith('https://') ?? false;
const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;
/** `a, b,c` to `['a', 'b', 'c']`; an empty or unset value is an empty list. */
const list = (value: string | undefined) =>
  (value ?? '')
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);

/** What the worker's operator pool keeps free of outbox loops, for the job loops and the signals. */
const WORKER_SPARE_CONNECTIONS = 5;

const Config = z
  .object({
    NODE_ENV: z.string().default('development'),
    /**
     * Operator role (schema owner): migrations, seed, and the outbox and job workers when they run
     * in this process. Only `startWorker` uses it; the fronts and the platform API never need it.
     */
    DATABASE_URL: z.string().url().optional(),
    /** Application role (mycel_app), subject to RLS. Required: fronts never run as the owner. */
    APP_DATABASE_URL: z.string().url(),
    /**
     * Authentication login (mycel_authenticator, 0007): it can only enter mycel_auth, which reads
     * memberships and keys across tenants. Required: every front authenticates.
     */
    AUTH_DATABASE_URL: z.string().url(),
    SIGNING_SECRET: z.string().min(16),
    PUBLIC_BASE_URL: z.string().url(),
    /**
     * Where this installation's HTTP API is reached from outside. Names it in
     * /.well-known/api-catalog and in the Link header of a public page; unset, neither exists.
     */
    PUBLIC_API_URL: z.string().url().optional(),
    /**
     * Who hears about a vulnerability in this installation: a `mailto:`, `https:` or `tel:` URI.
     * Unset, /.well-known/security.txt is a 404: the project's own address is not the operator's.
     */
    SECURITY_CONTACT: z
      .string()
      .regex(/^(mailto:|https:\/\/|tel:)\S+$/, 'a mailto:, https: or tel: URI')
      .optional(),
    MAIL_FROM: z.string().min(3),
    MAILER: z.enum(['console', 'tem']).default('console'),
    /**
     * Who carries newsletters and welcome mails, when that is not MAILER (ADR 010 rule 7).
     * `ahasend`: through AhaSend, from an account there per site, opened under the account of
     * AHASEND_ACCOUNT_ID when the site sets up its sending domain. Every other mail stays with
     * MAILER. Needs MAIL_SENDING_DOMAIN=site, or `none` while the domains are being set up.
     */
    BULK_MAILER: z.enum(['ahasend']).optional(),
    AHASEND_ACCOUNT_ID: z.string().uuid().optional(),
    AHASEND_API_KEY: z.string().optional(),
    /**
     * Which domain a site's newsletters go out from (ADR 010 rule 8). `installation`: the
     * address of MAIL_FROM, and a site's own domain once it set one up and it verified. `site`:
     * only a site's own verified domain, for a host with several organisations, whose newsletters
     * must not share one sender reputation. `site` needs a mailer that manages sending domains:
     * BULK_MAILER, or the console mailer, which pretends.
     * `none`: no site sends newsletters, for a mailer whose terms exclude them, as TEM's do.
     */
    MAIL_SENDING_DOMAIN: z.enum(['installation', 'site', 'none']).default('installation'),
    /** Console mailer only: also write each message as JSON here (the e2e flow reads it). */
    MAILCHIMP_FIXTURE_ORIGIN: z
      .string()
      .regex(/^http:\/\/127\.0\.0\.1:[0-9]+$/)
      .optional(),
    MAIL_SPOOL_DIR: z.string().optional(),
    TEM_SECRET_KEY: z.string().optional(),
    TEM_PROJECT_ID: z.string().optional(),
    TEM_REGION: z.string().default('fr-par'),
    /**
     * How long after an attempt the provider's listing is trusted to show it before a missing
     * message counts as not sent (docs/reference/mail.md). Scaleway documents no
     * indexing delay; 15 is an assumption with a budget until someone measures it.
     */
    MAIL_RECONCILE_LAG_MINUTES: z.coerce.number().int().min(1).max(1440).default(15),
    /**
     * How many mails the worker sends side by side: this many outbox loops and this many loops
     * for mail that is offered again (docs/reference/capacity.md). Each holds a database
     * connection for as long as it works, so DB_POOL_MAX bounds it.
     */
    MAIL_WORKERS: z.coerce.number().int().min(1).max(32).default(1),
    /**
     * What the account at the mail provider may send per calendar month, over all sites. Set, the
     * worker warns at 70%. Unset: only each site's own `mail.monthly_max` is watched.
     */
    MAIL_MONTHLY_QUOTA: z.coerce.number().int().min(1).optional(),
    /**
     * The most connections one pool opens. A web or api process has two pools, a worker three;
     * together they must stay below `max_connections` of Postgres (docs/reference/capacity.md).
     */
    DB_POOL_MAX: z.coerce.number().int().min(6).max(200).default(10),
    /**
     * Who takes payments (ADR 005, brief MY-252 PR 2). `none`: donation forms answer that no
     * provider is configured. `fake`: a provider that moves no money, with its own payment screen
     * on the site, keeping its payments in PAYMENT_FAKE_DIR (a trial installation and the e2e
     * gate); refused in production. `mollie`: each site pays through the Mollie account whose
     * API key it stored as a `mollie` connection (MY-252 PR 3), never a key in env; it needs
     * CONNECTION_CREDENTIAL_KEY, and PUBLIC_API_URL over https for Mollie's webhook (without
     * it the hourly reconciliation and the donor's return settle the payment).
     */
    SOCIAL_CONVERSATION_BLUESKY: z.enum(['0', '1']).default('0'),
    SOCIAL_CONVERSATION_MASTODON_ORIGINS: z
      .string()
      .optional()
      .transform(list)
      .pipe(
        z
          .array(z.string().refine(mastodonOrigin, 'expected a public Mastodon HTTPS origin'))
          .max(32)
      ),
    BUNNY_VIDEO_LIBRARIES: z.string().optional(),
    /** A scoped bunny.net key that reads pull zone statistics only (`video/bunny-traffic.ts`). */
    BUNNY_STATISTICS_KEY: z.string().min(1).optional(),
    PAYMENT_PROVIDER: z.enum(['none', 'fake', 'mollie']).default('none'),
    /** Mollie's API origin; a recorded-answer server in tests only, refused in production. */
    MOLLIE_API_ORIGIN: z.string().url().optional(),
    PAYMENT_FAKE_DIR: z.string().min(1).optional(),
    /** Who answers `analytics.visit.get`: Plausible, or made-up counts (`visits/fake.ts`). */
    VISIT_COUNTER: z.enum(['plausible', 'fake']).default('plausible'),
    ASSIST_PROVIDER: z.enum(['none', 'fake', 'openai-compatible']).default('none'),
    ASSIST_PROVIDER_LABEL: z.string().min(1).optional(),
    ASSIST_BASE_URL: z.string().url().optional(),
    ASSIST_API_KEY: z.string().optional(),
    ASSIST_TEXT_MODEL: z.string().optional(),
    ASSIST_VISION_MODEL: z.string().optional(),
    ASSIST_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120000).default(30000),
    ASSIST_RETENTION_DAYS: z.coerce.number().int().min(1).max(365).default(30),
    /** Finds faces to propose a crop. `yunet` runs in the image, in the worker, and calls nobody. */
    VISION_PROVIDER: z.enum(['none', 'fake', 'yunet']).default('none'),
    /** The API key an MCP process acts with; also seed input (`npm run db:seed`). */
    MYCEL_API_KEY: z.string().min(8).optional(),
    /** Operator login (apps/web). Without an issuer the admin answers 503 and the sites work. */
    OIDC_ISSUER: z.string().url().optional(),
    OIDC_CLIENT_ID: z.string().min(1).optional(),
    /** Set for a confidential client (client_secret_post); unset means a public client. */
    OIDC_CLIENT_SECRET: z.string().min(1).optional(),
    OIDC_SCOPES: z.string().default('openid profile email'),
    /**
     * Every tenant gets `<slug>.<PLATFORM_DOMAIN>` at creation (ADR 014 rule 2). `localhost` in
     * development: browsers resolve `probe.localhost` to loopback without a hosts entry.
     */
    PLATFORM_DOMAIN: z
      .string()
      .min(1)
      .transform((d) => normalizeHostname(d)),
    /**
     * Hosts that serve the `/{tenant}/...` path form when no hostname matches (ADR 014 rule 4).
     * Default `localhost,127.0.0.1` outside production; must be empty in production.
     */
    DEV_HOSTS: z.string().optional(),
    /**
     * `hostnames`: absolute site URLs use the tenant's primary hostname; `path`: the path form on
     * PUBLIC_BASE_URL. Default `path` outside production, where a `*.localhost` link is a nuisance
     * for tools that do not resolve it; production is always `hostnames`.
     */
    SITE_URL_MODE: z.enum(['hostnames', 'path']).optional(),
    /**
     * `1` when a reverse proxy (Caddy) fronts the web app: the container then reads host,
     * protocol and client address from the `x-forwarded-*` headers (docker/entrypoint.sh).
     * Without a proxy those headers are spoofable and stay ignored. Required in production.
     */
    MYCEL_TRUST_PROXY: z.enum(['0', '1']).default('0'),
    /**
     * Bearer token of the platform API (`/platform/*`), for the hoster's portal. Unset:
     * the routes do not exist and tenants are managed with the `mycel` CLI. Needs nothing but
     * AUTH_DATABASE_URL: the routes enter `mycel_platform` from that login (0010, ADR 011 rule 1).
     */
    PLATFORM_API_TOKEN: z.string().min(32).optional(),
    /**
     * `1` when the hoster makes the accounts at the identity provider: an invitation from a
     * site's admin then sends no mail until the hoster lets it go through the platform API
     * (docs/reference/platform-api.md § Invitations). `0`: the mail goes at once.
     */
    INVITATIONS_AWAIT_HOSTER: z.enum(['0', '1']).default('0'),
    /** Where the "Runs on Dreamkit CMS" footer credit links (ADR 015 rule 5). */
    PLATFORM_CREDIT_URL: z.string().url().default('https://dreamkit.eu'),
    /**
     * The hoster's manual for people who work in the admin, as one address with `{topic}` where the
     * subject goes and, for a manual in more than one language, `{locale}`. Unset: no screen links
     * to a manual. The topics are in docs/reference/starter.md § First steps.
     */
    ADMIN_MANUAL_URL: z
      .string()
      .url()
      .refine((url) => /^https?:/.test(url) && url.includes('{topic}'), {
        message: 'is a web address with {topic} in it',
      })
      .optional(),
    /**
     * `1` on an installation of Dreamkit itself: the head of the admin's menu then opens the
     * services of Dreamkit, among them this one. `0`: the name of the product, a link to the list
     * of sites.
     */
    ADMIN_DREAMKIT_MENU: z.enum(['0', '1']).default('0'),
    /**
     * Where media files live: `fs` (a directory, BLOB_DIR) for development, the e2e
     * gate and a small self-host; `s3` (any S3-compatible bucket, private) in production.
     */
    BLOB_STORE: z.enum(['fs', 's3']).optional(),
    /**
     * The `fs` store's directory. A relative path is taken from the repository root, so the web
     * app (run from apps/web) and the API (from packages/api) share one store in development; in
     * a linked git worktree from the main checkout's root (`blobRoot`).
     */
    BLOB_DIR: z.string().min(1).default('.scratch/blob'),
    BLOB_S3_ENDPOINT: z.string().url().optional(),
    BLOB_S3_REGION: z.string().min(1).default('us-east-1'),
    BLOB_S3_BUCKET: z.string().min(1).optional(),
    BLOB_S3_ACCESS_KEY_ID: z.string().min(1).optional(),
    BLOB_S3_SECRET_ACCESS_KEY: z.string().min(1).optional(),
    /** `1` for MinIO-style endpoints that do not serve virtual-hosted buckets. */
    BLOB_S3_FORCE_PATH_STYLE: z.enum(['0', '1']).default('0'),
    /** debug, info, warn or error (docs/reference/observability.md); anything else is info. */
    LOG_LEVEL: z.string().optional(),
    /**
     * A Sentry DSN; GlitchTip (self-hosted, EU) accepts the same. Empty or unset: errors go to the
     * log only. Nothing but the exception and a few ids is sent (docs/reference/observability.md).
     */
    ERROR_REPORTING_DSN: z.union([z.literal(''), z.string().url()]).optional(),
    /** The tracker's environment tag; defaults to NODE_ENV. */
    ERROR_REPORTING_ENVIRONMENT: z.string().min(1).optional(),
    /** Bearer token for the API's `/metrics`. Unset: the route is a 404. */
    METRICS_TOKEN: z.string().min(32).optional(),
    /** The worker's `/readyz` fails when outbox or job lag reaches this many seconds. */
    READY_MAX_LAG_SECONDS: z.coerce.number().int().min(1).default(900),
    /** Finished jobs older than this many days are deleted by the daily `jobs.retention`. */
    JOBS_RETENTION_DAYS: z.coerce.number().int().min(1).max(3650).default(30),
    /**
     * Key of the audit log's input hash (docs/reference/audit.md). Required in
     * production; elsewhere a fixed development key. Rotating it makes older hashes unlinkable.
     */
    AUDIT_HASH_KEY: z.string().min(16).optional(),
    /** Separate encryption key for tenant connector credentials (32 bytes as hex). */
    CONNECTION_CREDENTIAL_KEY: z
      .string()
      .regex(/^[0-9a-fA-F]{64}$/)
      .optional(),
    /**
     * Audit rows older than this many days are deleted by the daily `audit.retention`. 400: a
     * year-end review still looks back a full year. The database keeps 30 days whatever this says.
     */
    AUDIT_RETENTION_DAYS: z.coerce.number().int().min(30).max(3650).default(400),
    /**
     * How many days an archive a tenant administrator asked for (`tenant.export.create`) can be
     * downloaded; the daily `tenant.export.expire` deletes it after that. Short on purpose: the
     * archive holds every supporter of the site.
     */
    EXPORT_RETENTION_DAYS: z.coerce.number().int().min(1).max(90).default(7),
  })
  .refine(
    (c) =>
      !(
        c.NODE_ENV === 'production' &&
        (c.PLATFORM_DOMAIN === 'localhost' || IPV4.test(c.PLATFORM_DOMAIN))
      ),
    {
      message: 'PLATFORM_DOMAIN must be a real domain in production',
    }
  )
  .refine((c) => !(c.NODE_ENV === 'production' && list(c.DEV_HOSTS).length > 0), {
    message: 'DEV_HOSTS must be empty in production (the path form is development only)',
  })
  .refine((c) => !(c.NODE_ENV === 'production' && c.SITE_URL_MODE === 'path'), {
    message: 'SITE_URL_MODE=path is not allowed in production',
  })
  .refine((c) => !(c.NODE_ENV === 'production' && c.MYCEL_TRUST_PROXY !== '1'), {
    message: 'MYCEL_TRUST_PROXY=1 is required in production (the web app runs behind a proxy)',
  })
  .refine((c) => !(c.NODE_ENV === 'production' && !c.AUDIT_HASH_KEY), {
    message: 'AUDIT_HASH_KEY is required in production',
  })
  .refine((c) => !(c.NODE_ENV === 'production' && !c.CONNECTION_CREDENTIAL_KEY), {
    message: 'CONNECTION_CREDENTIAL_KEY is required in production',
  })
  .refine((c) => !(c.NODE_ENV === 'production' && c.MAILER === 'console'), {
    message: 'MAILER=console is not allowed in production',
  })
  .refine((c) => !(c.MAIL_SENDING_DOMAIN === 'site' && c.MAILER === 'tem' && !c.BULK_MAILER), {
    message:
      'MAIL_SENDING_DOMAIN=site needs a mailer that manages sending domains: set BULK_MAILER; MAILER=tem does not',
  })
  .refine((c) => !(c.BULK_MAILER && c.MAIL_SENDING_DOMAIN === 'installation'), {
    message: 'BULK_MAILER sends from a domain per site: set MAIL_SENDING_DOMAIN to site (or none)',
  })
  .refine(
    (c) =>
      !c.BULK_MAILER ||
      !!(c.AHASEND_ACCOUNT_ID && c.AHASEND_API_KEY && c.CONNECTION_CREDENTIAL_KEY),
    {
      message:
        'BULK_MAILER=ahasend needs AHASEND_ACCOUNT_ID, AHASEND_API_KEY and CONNECTION_CREDENTIAL_KEY',
    }
  )
  .refine((c) => c.MAIL_WORKERS <= c.DB_POOL_MAX - WORKER_SPARE_CONNECTIONS, {
    message: `MAIL_WORKERS needs a DB_POOL_MAX at least ${WORKER_SPARE_CONNECTIONS} higher`,
  })
  .refine((c) => !(c.NODE_ENV === 'production' && c.MAILCHIMP_FIXTURE_ORIGIN), {
    message: 'MAILCHIMP_FIXTURE_ORIGIN is not allowed in production',
  })
  .refine((c) => !(c.NODE_ENV === 'production' && c.MAIL_SPOOL_DIR), {
    message: 'MAIL_SPOOL_DIR is not allowed in production',
  })
  .refine((c) => !(c.NODE_ENV === 'production' && c.PAYMENT_PROVIDER === 'fake'), {
    message: 'PAYMENT_PROVIDER=fake is not allowed in production',
  })
  .refine((c) => c.PAYMENT_PROVIDER !== 'fake' || !!c.PAYMENT_FAKE_DIR, {
    message: 'PAYMENT_PROVIDER=fake needs PAYMENT_FAKE_DIR (web, API and worker share it)',
  })
  .refine((c) => c.PAYMENT_PROVIDER !== 'mollie' || !!c.CONNECTION_CREDENTIAL_KEY, {
    message: 'PAYMENT_PROVIDER=mollie needs CONNECTION_CREDENTIAL_KEY (the keys are connections)',
  })
  .refine((c) => !(c.NODE_ENV === 'production' && c.VISIT_COUNTER === 'fake'), {
    message: 'VISIT_COUNTER=fake is not allowed in production',
  })
  .refine((c) => !(c.NODE_ENV === 'production' && c.MOLLIE_API_ORIGIN), {
    message: 'MOLLIE_API_ORIGIN is not allowed in production',
  })
  .refine((c) => !(c.NODE_ENV === 'production' && c.ASSIST_PROVIDER === 'fake'), {
    message: 'ASSIST_PROVIDER=fake is not allowed in production',
  })
  .refine((c) => !(c.NODE_ENV === 'production' && c.VISION_PROVIDER === 'fake'), {
    message: 'VISION_PROVIDER=fake is not allowed in production',
  })
  .refine(
    (c) =>
      c.ASSIST_PROVIDER !== 'openai-compatible' ||
      (c.ASSIST_PROVIDER_LABEL &&
        c.ASSIST_BASE_URL &&
        c.ASSIST_TEXT_MODEL &&
        c.ASSIST_VISION_MODEL),
    { message: 'openai-compatible assistance needs LABEL, BASE_URL, TEXT_MODEL and VISION_MODEL' }
  )
  .refine(
    (c) =>
      c.ASSIST_PROVIDER !== 'openai-compatible' ||
      !c.ASSIST_API_KEY ||
      isHttps(c.ASSIST_BASE_URL) ||
      (c.NODE_ENV !== 'production' &&
        ['localhost', '127.0.0.1', '::1'].includes(new URL(c.ASSIST_BASE_URL!).hostname)),
    { message: 'ASSIST_API_KEY needs an HTTPS API root (local HTTP is development-only)' }
  )
  .refine((c) => !(c.NODE_ENV === 'production' && blobStoreOf(c) !== 's3'), {
    message: 'BLOB_STORE=s3 is required in production (a directory is not backed up with the data)',
  })
  .refine(
    (c) =>
      blobStoreOf(c) !== 's3' ||
      (c.BLOB_S3_BUCKET && c.BLOB_S3_ACCESS_KEY_ID && c.BLOB_S3_SECRET_ACCESS_KEY),
    {
      message:
        'BLOB_STORE=s3 needs BLOB_S3_BUCKET, BLOB_S3_ACCESS_KEY_ID and BLOB_S3_SECRET_ACCESS_KEY',
    }
  )
  .refine((c) => !c.OIDC_ISSUER || c.OIDC_CLIENT_ID, {
    message: 'OIDC_ISSUER needs OIDC_CLIENT_ID',
  })
  // Production login runs over TLS end to end: a real IdP (never the http mock) and a Secure
  // session cookie, which browsers only keep for an https origin.
  .refine((c) => !(c.NODE_ENV === 'production' && c.OIDC_ISSUER && !isHttps(c.OIDC_ISSUER)), {
    message: 'OIDC_ISSUER must be https in production',
  })
  .refine((c) => !(c.NODE_ENV === 'production' && c.OIDC_ISSUER && !isHttps(c.PUBLIC_BASE_URL)), {
    message: 'PUBLIC_BASE_URL must be https in production when operator login is configured',
  })
  .refine((c) => !(c.NODE_ENV === 'production' && c.PUBLIC_API_URL && !isHttps(c.PUBLIC_API_URL)), {
    message: 'PUBLIC_API_URL must be https in production',
  });
export type RuntimeConfig = z.infer<typeof Config>;

/** Every key the runtime reads; `.env.example` must name each of them (env-example.test.ts). */
export const CONFIG_KEYS: readonly string[] = Object.keys(Config.shape);

/** `fs` unless set: a production config without BLOB_STORE fails the refine above. */
function blobStoreOf(c: { BLOB_STORE?: 'fs' | 's3' | undefined }): 'fs' | 's3' {
  return c.BLOB_STORE ?? 'fs';
}

/** The S3 settings of the configuration, or null when it names the `fs` store. */
export function s3ConfigOf(config: RuntimeConfig): S3BlobStoreConfig | null {
  return blobStoreOf(config) === 's3'
    ? {
        endpoint: config.BLOB_S3_ENDPOINT,
        region: config.BLOB_S3_REGION,
        bucket: config.BLOB_S3_BUCKET ?? '',
        accessKeyId: config.BLOB_S3_ACCESS_KEY_ID ?? '',
        secretAccessKey: config.BLOB_S3_SECRET_ACCESS_KEY ?? '',
        forcePathStyle: config.BLOB_S3_FORCE_PATH_STYLE === '1',
      }
    : null;
}

export function loadConfig(env: Record<string, string | undefined> = process.env): RuntimeConfig {
  const parsed = Config.safeParse(env);
  if (!parsed.success)
    throw new Error(
      'invalid configuration (see .env.example):\n' +
        parsed.error.issues
          .map((i) => `  ${i.path.join('.') || '(config)'}: ${i.message}`)
          .join('\n')
    );
  return parsed.data;
}
/** Outside production only: the audit hash key when AUDIT_HASH_KEY is unset (`.env.example`). */
export const DEV_AUDIT_HASH_KEY = 'mycel-dev-audit-hash-key';

/** The audit input hasher of this configuration. */
export function inputHasherOf(config: RuntimeConfig): HmacInputHasher {
  return new HmacInputHasher(config.AUDIT_HASH_KEY ?? DEV_AUDIT_HASH_KEY);
}

/** The platform settings the core reads inside a transaction, derived from the config once. */
export function platformOf(config: RuntimeConfig): PlatformConfig {
  const production = config.NODE_ENV === 'production';
  return {
    domain: config.PLATFORM_DOMAIN,
    devHosts:
      config.DEV_HOSTS === undefined && !production
        ? ['localhost', '127.0.0.1']
        : list(config.DEV_HOSTS),
    platformOrigin: new URL(config.PUBLIC_BASE_URL).origin,
    siteUrlMode: config.SITE_URL_MODE ?? (production ? 'hostnames' : 'path'),
    invitationsAwaitHoster: config.INVITATIONS_AWAIT_HOSTER === '1',
  };
}
