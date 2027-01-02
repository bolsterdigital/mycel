// The rows of the in-memory runtime: one `TenantStore` per tenant, isolated by construction like
// RLS, plus the platform-wide tables. Also the helpers every module factory shares (keyset pages,
// the per-tenant lock). Rejected: one store per module, which would split a tenant's rows and
// make erasure, export and usage reach into a dozen objects for one question.

import type { PersonGroup } from '../../content/people/model.js';
import type { AccessTier } from '../../content/access/model.js';
import type { Campaign } from '../../campaigns/model.js';
import type { BulkPlan, BulkResult } from '../../content/bulk/model.js';
import type { PresenceEntry } from '../../content/presence/model.js';

import type { AuditEntry } from '../../audit/model.js';
import type { SiteVisibility } from '../../visibility/model.js';
import type { NewSitePass, SitePass } from '../../visibility/ports.js';
import type { Announcement } from '../../announcements/model.js';
import type { NavigationRevision } from '../../navigation/ports.js';
import type { AssistSettings, AssistSuggestion } from '../../assist/ports.js';
import type { ConnectionAttempt, ConnectionIntent } from '../../connections/intents.js';
import type { ConnectionRecord } from '../../connections/ports.js';
import type { Author, DocumentReference, Pattern, Revision, Section } from '../../content/model.js';
import type { Podcast } from '../../content/podcast/model.js';
import type {
  EntityRepository,
  ItemRecord,
  Paged,
  SluggedRepository,
} from '../../content/ports.js';
import {
  DEFAULT_ACCESS,
  effectiveEntitlements,
  type EntitlementsDocument,
  type TenantAccess,
  type TenantStatus,
} from '../../entitlements/model.js';
import type { FormDefinition, Submission } from '../../forms/model.js';
import type { JobRecord } from '../../jobs/ports.js';
import type {
  MailAutomation,
  MailAutomationRun,
  MailArchive,
  MailEdition,
  MailImage,
  EditionSchedule,
  MailFollow,
  MailFollowAnnouncement,
  MailSend,
} from '../../mailing/ports.js';
import type { NewMedia } from '../../media/model.js';
import type { NewApiKey } from '../../operators/ports.js';
import type { Capability, Principal } from '../../principal.js';
import type { DomainEvent } from '../../ports.js';
import type { SupporterEvent } from '../../supporters/events.js';
import type { SupporterProjection } from '../../supporters/model.js';
import type { BrandAsset } from '../../theme/assets.js';
import type { SiteFont } from '../../theme/site-fonts.js';
import type { ResolvedTheme } from '../../theme/model.js';
import { DEFAULT_THEME } from '../../theme/presets.js';
import {
  DEFAULT_CHROME,
  DEFAULT_GENERAL,
  DEFAULT_IMAGES,
  type SiteChrome,
  type SiteGeneral,
  type SiteImages,
} from '../../theme/settings.js';
import type { OperatorPreferences } from '../../operators/preferences.js';
import { DEFAULT_RETENTION, type SiteRetention } from '../../ops/retention.js';
import { DEFAULT_MAIL_SENDER, type MailSender } from '../../mailing/domain/sender.js';
import { DEFAULT_PAYWALL, type Paywall } from '../../content/paywall/model.js';
import { DEFAULT_ANALYTICS, type AnalyticsSettings } from '../../analytics/model.js';
import { DEFAULT_INTEGRATIONS, type IntegrationSettings } from '../../integrations/model.js';
import type { TenantExportRecord } from '../../tenants/exports.js';
import { platformHostname } from '../../tenants/model.js';
import type { HostnameRecord, TenantInfo } from '../../tenants/ports.js';

export interface TenantStore {
  siteTheme: { version: number; value: ResolvedTheme };
  siteChrome: { version: number; value: SiteChrome };
  siteGeneral: { version: number; value: SiteGeneral };
  siteImages: { version: number; value: SiteImages };
  siteRetention: { version: number; value: SiteRetention };
  mailSender: { version: number; value: MailSender };
  paywall: { version: number; value: Paywall };
  analytics: { version: number; value: AnalyticsSettings };
  integrations: { version: number; value: IntegrationSettings };
  brandLogo: { version: number; asset: BrandAsset | null };
  brandFont: { version: number; asset: BrandAsset | null };
  /** Uploaded fonts with their faces' bytes, keyed `role:weight:style`; tests seed them directly. */
  siteFonts: SiteFont[];
  siteFontBytes: Map<string, Uint8Array>;
  connections: Map<string, ConnectionRecord>;
  mailchimpReceipts: Map<string, import('../../connections/mailchimp/ports.js').MailchimpReceipt>;
  connectionSecrets: Map<string, string>;
  connectionIntents: Map<string, ConnectionIntent>;
  connectionAttempts: ConnectionAttempt[];
  assistSettings: AssistSettings;
  suggestions: Map<string, AssistSuggestion>;
  assistUsage: Map<string, number>;
  items: Map<string, ItemRecord>;
  /** The items in the trash, by id, with when they went there (ADR 030). */
  trashedItems: Map<string, Date>;
  /** Old addresses (0062), keyed `<type>:<slug>`. */
  redirects: Map<string, { itemId: string; createdAt: Date }>;
  revisions: Map<string, Revision>;
  /** `site_navigation` and its revisions, locale pointers and refs (0056). */
  navigation: {
    head: { latestRevisionId: string; updatedAt: Date } | null;
    revisions: Map<string, NavigationRevision>;
    locales: Map<string, { revisionId: string; publishedAt: Date }>;
  };
  /** `site_announcements` (0113), keyed by id. */
  announcements: Map<string, Announcement>;
  /** `content_block_refs`, keyed by revision id. */
  blockRefs: Map<string, DocumentReference[]>;
  personGroups: Map<string, PersonGroup>;
  /** `campaigns` (0049), keyed by id. */
  campaigns: Map<string, Campaign>;
  /** `payments` (0072), keyed by id. */
  refundAttempts: Map<string, import('../../money/refund-model.js').RefundAttempt>;
  payments: Map<string, import('../../money/model.js').Payment>;
  /** `ledger_entries` (0072), in the order they were appended. */
  ledgerEntries: import('../../money/model.js').LedgerEntry[];
  /** `subscriptions`, `mandates` and `charge_attempts` (0077), keyed by id and attempt key. */
  subscriptions: Map<string, import('../../money/subscription-model.js').Subscription>;
  mandates: Map<string, import('../../money/subscription-model.js').Mandate>;
  chargeAttempts: Map<string, import('../../money/subscription-model.js').ChargeAttempt>;
  /** The subscription entries of `ledger_entries` (0077), in the order they were appended. */
  subscriptionLedger: import('../../money/subscription-model.js').SubscriptionLedgerEntry[];
  /** `campaign_participations` (0049), keyed by `<campaign id> <supporter id>`. */
  participations: Map<string, import('../../campaigns/model.js').CampaignParticipation>;
  /** The `arrival` columns (0109) by row id; a participation's by its key in `participations`. */
  arrivals: Record<
    'submission' | 'payment' | 'subscription' | 'participation',
    Map<string, import('../../analytics/arrival.js').Arrival>
  >;
  authors: Map<string, Author>;
  sections: Map<string, Section>;
  podcasts: Map<string, Podcast>;
  episodeAudio: Map<string, import('../../content/podcast/episode-audio.js').EpisodeAudio>;
  accessTiers: Map<string, AccessTier>;
  presence: Map<string, PresenceEntry>;
  bulkPlans: Map<string, BulkPlan>;
  bulkUndo: Set<string>;
  bulkResults: Map<string, BulkResult>;
  patterns: Map<string, Pattern>;
  formFeeds: import('../../forms/feed/model.js').FormFeedState;
  formMail: import('../../forms/mail-model.js').FormMailState;
  formMailBudget: { month: string; used: number };
  formUpdatedAt: Map<string, Date>;
  forms: Map<string, FormDefinition>;
  submissions: Map<string, Submission>;
  counters: Map<string, number>;
  /** `rate_limits` rows written by `cooldown`: key to the time of the last success, in ms. */
  cooldowns: Map<string, number>;
  events: Map<string, SupporterEvent>;
  /** Keyed by supporter id. */
  projections: Map<string, SupporterProjection>;
  /** Keyed by intent key. */
  mailSends: Map<string, MailSend>;
  mailEditions: Map<string, MailEdition>;
  editionSchedules: Map<string, EditionSchedule>;
  mailArchives: Map<string, MailArchive>;
  mailImages: Map<string, MailImage>;
  /** `mail_automations` with their steps (0082), keyed by id. */
  mailAutomations: Map<string, MailAutomation>;
  /** `mail_automation_runs`, keyed by `<automationId>:<supporterId>`. */
  mailAutomationRuns: Map<string, MailAutomationRun>;
  /** `mail_follows` (0097) and `mail_podcast_follows` (0126), keyed by `<kind>:<id>`. */
  mailFollows: Map<string, MailFollow>;
  /** `sending_domains` (0111): at most one per tenant; `MemoryStore.sendingDomainOwner` keeps it unique. */
  sendingDomain: import('../../mailing/domain/ports.js').SendingDomainRow | null;
  /** The announcements of both (0126, 0133), keyed by item and what was followed. */
  mailFollowAnnouncements: Map<string, MailFollowAnnouncement>;
  /** `site_visibility` (0117). */
  visibility: SiteVisibility;
  /** `visit_connections` (0120), without the encryption. */
  visitConnection: { site: string; key: string } | null;
  /** `site_passes` (0117, 0137), keyed by id. */
  sitePasses: Map<string, NewSitePass & SitePass & { tokenHash: string | null }>;
  /** `site_starter` (0119): the site's one row. */
  starter: import('../../starter/model.js').StarterRecord | null;
  /** `launch_steps` (0085), keyed by step id. */
  launchSteps: Map<string, import('../../launch/ports.js').LaunchStepRecord>;
  /** `<mail>:<subject>` of every result mail made (0108). */
  resultMails: Set<string>;
  /** `reader_signin_links` and `reader_sessions` (0069), keyed by id. */
  signinLinks: Map<string, import('../../readers/model.js').SigninLink>;
  readerSessions: Map<string, import('../../readers/model.js').ReaderSession>;
  /** `podcast_feeds` (0127), keyed by id. */
  personalFeeds: Map<string, import('../../content/podcast/personal.js').PersonalFeed>;
  /** Keyed by operator id. */
  members: Map<
    string,
    {
      capabilities: Capability[];
      createdAt: Date;
      attentionSeenAt?: Date;
      resultMailsOff?: import('../../results/model.js').ResultMail[];
      firstStepsHidden?: boolean;
    }
  >;
  apiKeys: Map<string, StoredApiKey>;
  /** Keyed by hostname; global uniqueness is checked across tenants by `MemoryStore.hostnameOwner`. */
  hostnames: Map<string, HostnameRecord>;
  /** `supporter_admissions` (0010): reserved-at keyed by the hash of tenant and address. */
  admissions: Map<string, Date>;
  /** `media` (0012), keyed by id; `usageCount` is computed from `mediaUsages`. */
  media: Map<string, StoredMedia>;
  videos: Map<string, import('../../media/video-model.js').VideoRecord>;
  videoUploads: Map<string, import('../../media/video-model.js').VideoUpload>;
  /** `managed_video_audio` (0114). */
  videoAudio: import('../../media/ports.js').VideoAudio[];
  /** `media_traffic` (0116), keyed by month. */
  traffic: Map<string, { audio: number; video: number; signalledAt: Date | null }>;
  /** `media_usages` (0012), keyed by `<media id> <ref> <block id>`. */
  mediaUsages: Map<string, { mediaId: string; ref: string; blockId: string }>;
  /** `audit_log` (0015), in insertion order. */
  audit: AuditEntry[];
  /** `erasures` (0019), keyed by supporter id: the hash of the address, never the address. */
  supporterLifecycles: Map<string, import('../../supporters/lifecycle.js').SupporterLifecycle>;
  erasures: Map<
    string,
    {
      emailHash: string;
      /** The other rows of the id in `erasures` (0058): hashes of addresses it had before. */
      olderHashes?: string[];
      erasedAt: Date;
      actor: Principal['actor'];
    }
  >;
  /** `person_erasures` (0050, ADR 034), keyed by person id: append-only, never an address. */
  personErasures: Map<string, { erasedAt: Date; actor: Principal['actor'] }>;
  /**
   * `erasure_backups` (0021), keyed by supporter id. Only the backup writes it over Postgres; a
   * suite marks a registration secured with `secureErasures`.
   */
  erasureBackups: Map<string, { snapshotId: string; securedAt: Date }>;
  /** `tenant_exports` (0022), keyed by id. The job side lives in packages/db; suites edit rows. */
  exports: Map<string, TenantExportRecord>;
}

export type StoredApiKey = NewApiKey & { lastUsedAt: Date | null; revokedAt: Date | null };
export type StoredMedia = NewMedia & { deletedAt: Date | null };

const emptyTenant = (): TenantStore => ({
  siteTheme: { version: 0, value: DEFAULT_THEME },
  siteChrome: { version: 0, value: DEFAULT_CHROME },
  siteGeneral: { version: 0, value: DEFAULT_GENERAL },
  siteImages: { version: 0, value: DEFAULT_IMAGES },
  siteRetention: { version: 0, value: DEFAULT_RETENTION },
  mailSender: { version: 0, value: DEFAULT_MAIL_SENDER },
  paywall: { version: 0, value: DEFAULT_PAYWALL },
  analytics: { version: 0, value: DEFAULT_ANALYTICS },
  integrations: { version: 0, value: DEFAULT_INTEGRATIONS },
  brandLogo: { version: 0, asset: null },
  brandFont: { version: 0, asset: null },
  siteFonts: [],
  siteFontBytes: new Map(),
  connections: new Map(),
  connectionSecrets: new Map(),
  mailchimpReceipts: new Map(),
  connectionIntents: new Map(),
  connectionAttempts: [],
  assistSettings: {
    enabled: false,
    allowRestricted: false,
    consentedProvider: null,
    consentedBy: null,
    consentedAt: null,
    vision: null,
  },
  suggestions: new Map(),
  assistUsage: new Map(),
  items: new Map(),
  trashedItems: new Map(),
  redirects: new Map(),
  revisions: new Map(),
  navigation: { head: null, revisions: new Map(), locales: new Map() },
  announcements: new Map(),
  blockRefs: new Map(),
  personGroups: new Map(),
  campaigns: new Map(),
  participations: new Map(),
  arrivals: {
    submission: new Map(),
    payment: new Map(),
    subscription: new Map(),
    participation: new Map(),
  },
  payments: new Map(),
  refundAttempts: new Map(),
  ledgerEntries: [],
  subscriptions: new Map(),
  mandates: new Map(),
  chargeAttempts: new Map(),
  subscriptionLedger: [],
  authors: new Map(),
  sections: new Map(),
  podcasts: new Map(),
  episodeAudio: new Map(),
  accessTiers: new Map(),
  presence: new Map(),
  bulkPlans: new Map(),
  bulkUndo: new Set(),
  bulkResults: new Map(),
  patterns: new Map(),
  formFeeds: { version: 0, value: { feeds: [] }, actor: null },
  formMail: { version: 0, value: { templates: [], forms: [] } },
  formMailBudget: { month: '', used: 0 },
  formUpdatedAt: new Map(),
  forms: new Map(),
  submissions: new Map(),
  counters: new Map(),
  cooldowns: new Map(),
  events: new Map(),
  projections: new Map(),
  mailSends: new Map(),
  mailEditions: new Map(),
  editionSchedules: new Map(),
  mailArchives: new Map(),
  mailImages: new Map(),
  mailAutomations: new Map(),
  mailAutomationRuns: new Map(),
  mailFollows: new Map(),
  sendingDomain: null,
  mailFollowAnnouncements: new Map(),
  visibility: 'public',
  visitConnection: null,
  sitePasses: new Map(),
  starter: null,
  launchSteps: new Map(),
  resultMails: new Set(),
  signinLinks: new Map(),
  readerSessions: new Map(),
  personalFeeds: new Map(),
  members: new Map(),
  apiKeys: new Map(),
  hostnames: new Map(),
  admissions: new Map(),
  media: new Map(),
  videos: new Map(),
  videoUploads: new Map(),
  videoAudio: [],
  traffic: new Map(),
  mediaUsages: new Map(),
  audit: [],
  supporterLifecycles: new Map(),
  erasures: new Map(),
  personErasures: new Map(),
  erasureBackups: new Map(),
  exports: new Map(),
});

/** Platform data, like the `operators` table: one row per person, no tenant. */
export interface OperatorRow {
  id: string;
  issuer: string | null;
  subject: string | null;
  email: string;
  emailVerifiedAt: Date | null;
  name: string | null;
  lastLoginAt: Date | null;
  /** Absent until the operator saves preferences (#88). */
  preferences?: OperatorPreferences;
}

/** All tenants' data, keyed by tenant id: isolation is by construction, like RLS. */
export class MemoryStore {
  readonly archiveLocks = new Map<string, Promise<void>>();
  readonly tenantInfo = new Map<string, TenantInfo>();
  readonly paymentLocks = new Map<string, Promise<void>>();
  readonly bulkLocks = new Map<string, Promise<void>>();
  readonly tenants = new Map<string, TenantStore>();
  readonly outbox: DomainEvent[] = [];
  /**
   * Ids of the events the outbox table would still hold: `drain` empties `outbox`, where
   * Postgres keeps a processed row until retention. A test deletes an id to play retention.
   */
  readonly keptEvents = new Set<string>();
  readonly operators = new Map<string, OperatorRow>();
  /** Every tenant's and the platform's jobs, like the `jobs` table. */
  readonly jobs: JobRecord[] = [];
  /** The tail of each tenant's `members.lock()` queue. */
  readonly memberLocks = new Map<string, Promise<void>>();
  /** `login_attempts` (0018): hits per `<key>:<window number>`, shared like the table. */
  readonly loginAttempts = new Map<string, number>();
  /** The tail of each tenant's `media.lock()` queue. */
  readonly mediaLocks = new Map<string, Promise<void>>();
  /** The tail of each tenant's `navigation.lock()` queue; shared mode queues too. */
  readonly navigationLocks = new Map<string, Promise<void>>();
  /** `tenants.entitlements` and `tenants.status` (0010); a tenant without a row has the defaults. */
  readonly access = new Map<string, { entitlements: EntitlementsDocument; status: TenantStatus }>();

  /** What the platform API's `setEntitlements` and `setStatus` do, in one call for tests. */
  setAccess(
    tenantId: string,
    access: { entitlements?: EntitlementsDocument; status?: TenantStatus }
  ): void {
    const current = this.access.get(tenantId) ?? { entitlements: {}, status: 'active' as const };
    this.access.set(tenantId, { ...current, ...access });
  }

  /** The effective entitlements, status and visibility, like `tenantAccess` over Postgres. */
  accessOf(tenantId: string): TenantAccess {
    const row = this.access.get(tenantId);
    const visibility = this.tenants.get(tenantId)?.visibility ?? 'public';
    return row
      ? { entitlements: effectiveEntitlements(row.entitlements), status: row.status, visibility }
      : { ...DEFAULT_ACCESS, visibility };
  }

  for(tenantId: string): TenantStore {
    let store = this.tenants.get(tenantId);
    if (!store) {
      store = emptyTenant();
      this.tenants.set(tenantId, store);
    }
    return store;
  }

  /** The tenant sending from `domain`, across all tenants (the unique index of `sending_domains`). */
  sendingDomainOwner(domain: string): string | null {
    for (const [tenantId, t] of this.tenants)
      if (t.sendingDomain?.domain === domain) return tenantId;
    return null;
  }

  /** The tenant holding `hostname`, across all tenants (the primary key of `tenant_hostnames`). */
  hostnameOwner(hostname: string): string | null {
    for (const [tenantId, t] of this.tenants) if (t.hostnames.has(hostname)) return tenantId;
    return null;
  }

  /**
   * What `insertPlatformHostname` (db platform.ts) does for a new tenant: the platform hostname,
   * verified, and primary unless the tenant already has a primary.
   */
  addPlatformHostname(tenant: TenantInfo, platformDomain: string, at = new Date()): void {
    this.tenantInfo.set(tenant.id, tenant);
    const s = this.for(tenant.id);
    const hostname = platformHostname(tenant.slug, platformDomain);
    if (s.hostnames.has(hostname)) return;
    const hasPrimary = [...s.hostnames.values()].some((h) => h.primary);
    s.hostnames.set(hostname, {
      hostname,
      kind: 'platform',
      primary: !hasPrimary,
      verificationToken: null,
      verifiedAt: at,
      createdAt: at,
      checkFailures: 0,
      lastCheckedAt: null,
    });
  }
}

/** Newest first by UUIDv7 id, `after` exclusive, like the keyset pages of packages/db. */
export function paged<T extends { id: string }>(
  rows: T[],
  after: string | null,
  limit: number
): Paged<T> {
  const sorted = rows
    .filter((r) => after === null || r.id < after)
    .sort((a, b) => (a.id < b.id ? 1 : -1));
  const page = sorted.slice(0, limit).map((r) => structuredClone(r));
  return { rows: page, next: sorted.length > limit ? (page.at(-1)?.id ?? null) : null };
}

export function entityRepository<T extends { id: string }>(
  rows: Map<string, T>
): EntityRepository<T> {
  return {
    get: async (id) => structuredClone(rows.get(id) ?? null),
    list: async (after, limit) => paged([...rows.values()], after, limit),
    insert: async (e) => void rows.set(e.id, structuredClone(e)),
    update: async (e) => void rows.set(e.id, structuredClone(e)),
  };
}

export function sluggedRepository<T extends { id: string; slug: string; updatedAt: string }>(
  rows: Map<string, T>
): SluggedRepository<T> {
  return {
    ...entityRepository(rows),
    // Synchronous between the read and the write, so atomic like the database's `where`.
    async update(e, baseUpdatedAt) {
      const row = rows.get(e.id);
      if (!row || Date.parse(row.updatedAt) !== Date.parse(baseUpdatedAt)) return false;
      rows.set(e.id, structuredClone(e));
      return true;
    },
    async insert(e) {
      if ([...rows.values()].some((r) => r.slug === e.slug)) return false;
      rows.set(e.id, structuredClone(e));
      return true;
    },
    findBySlug: async (slug) =>
      structuredClone([...rows.values()].find((r) => r.slug === slug) ?? null),
  };
}

/**
 * A per-tenant queue, held from `lock()` until `release()` (the end of `run`), like a
 * transaction-scoped advisory lock: a second `lock()` in the same run is a no-op, as in Postgres.
 */
export function tenantLock(tails: Map<string, Promise<void>>, tenantId: string) {
  let release: (() => void) | undefined;
  return {
    async lock() {
      if (release) return;
      const before = tails.get(tenantId) ?? Promise.resolve();
      const mine = new Promise<void>((resolve) => (release = resolve));
      tails.set(
        tenantId,
        before.then(() => mine)
      );
      await before;
    },
    release: () => release?.(),
  };
}
