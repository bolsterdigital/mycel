// Kysely table types, written by hand next to the SQL migrations they mirror. Rejected:
// kysely-codegen, one more tool and a live database at build time for a handful of tables.

import type {
  AccessGrant,
  ConnectionIntent,
  ConnectionAttempt,
  ConnectionRecord,
  MailBlock,
  MailOutcomeKind,
  NameConsent,
} from '@mycel/core';
import type { ColumnType, Generated } from 'kysely';
import type { AnnouncementTable } from '../announcements/table.js';
import type { AssistTables } from '../assist.js';
import type { MailAccountTable, SendingDomainTable } from '../mailing/sending-tables.js';
import type { SitePassTable, SiteVisibilityTable } from '../visibility/table.js';
import type { VisitConnectionTable } from '../analytics/visit-connections.js';
import type { SiteStarterTable } from '../starter/table.js';
import type { TenantRemovalTable } from '../operations/removal.js';
import type { TrafficTable } from '../operations/traffic.js';
import type { EpisodeAudioTable } from '../content/episode-audio.js';
import type { PodcastFeedTable } from '../content/personal-feeds.js';
import type { PodcastTable } from '../content/podcasts.js';
import type { SectionTable } from '../content/section-table.js';

export type Timestamp = ColumnType<Date, Date | string, Date | string>;
/** jsonb: pg parses on read; we always JSON.stringify on write (arrays would become pg arrays). */
export type Json<T> = ColumnType<T, string, string>;
/** 0109: how the visitor reached the page; read through `supporters/arrivals.ts` alone. */
type StoredArrival = ColumnType<unknown, string | null | undefined, string | null>;

export interface Database extends AssistTables {
  content_bulk_runs: {
    tenant_id: string;
    plan_id: string;
    undo_requested: boolean;
  };
  content_bulk_effects: {
    tenant_id: string;
    plan_id: string;
    ordinal: number;
    phase: string;
    item_id: string | null;
    before_revision_id: string | null;
    after_revision_id: string | null;
    result: Json<unknown>;
  };
  content_presence: {
    tenant_id: string;
    item_id: string;
    actor_kind: string;
    actor_id: string;
    session_id: string;
    actor: Json<unknown>;
    state: string;
    last_seen_at: Timestamp;
  };
  content_bulk_plans: {
    item_count: number;
    tenant_id: string;
    id: string;
    version: number;
    actor: Json<unknown>;
    locale: string;
    created_at: Timestamp;
  };
  content_bulk_plan_items: {
    plan_size: number;
    tenant_id: string;
    plan_id: string;
    ordinal: number;
    requested_item_id: string;
    item_id: string | null;
    base_revision_id: string | null;
    latest_revision_id: string | null;
    selection: Json<unknown>;
    publication: Json<unknown>;
    preview: Json<unknown>;
  };
  site_settings: {
    tenant_id: string;
    theme: Json<unknown> | null;
    theme_version: Generated<number>;
    chrome: Json<unknown> | null;
    chrome_version: Generated<number>;
    logo_bytes: Generated<Buffer | null>;
    logo_width: Generated<number | null>;
    logo_height: Generated<number | null>;
    logo_version: Generated<number>;
    font_bytes: Generated<Buffer | null>;
    font_licence: Generated<string | null>;
    font_version: Generated<number>;
    general: Json<unknown> | null;
    general_version: Generated<number>;
    images: Json<unknown> | null;
    images_version: Generated<number>;
    retention: Json<unknown> | null;
    retention_version: Generated<number>;
    analytics: Json<unknown> | null;
    analytics_version: Generated<number>;
    integrations: Json<unknown> | null;
    integrations_version: Generated<number>;
    mail_sender: Json<unknown> | null;
    mail_sender_version: Generated<number>;
    paywall: Json<unknown> | null;
    paywall_version: Generated<number>;
  };
  connection_intents: {
    id: string;
    tenant_id: string;
    connection_id: string;
    business_id: string;
    connection_version: number;
    credential_version: number;
    source: string;
    mapping_version: string;
    supporter_id: string | null;
    scope: string;
    actor: Json<ConnectionIntent['actor']>;
    key: string;
    state: ConnectionIntent['state'];
    failure: ConnectionIntent['failure'];
    attempts: number;
    revision: number;
    lease_token: string | null;
    lease_until: ColumnType<Date | null, Date | null, Date | null>;
    next_at: Timestamp;
    created_at: Timestamp;
    updated_at: Timestamp;
  };
  connection_attempts: {
    id: string;
    tenant_id: string;
    intent_id: string;
    at: Timestamp;
    kind: ConnectionAttempt['kind'];
    outcome: ConnectionAttempt['outcome'];
  };
  mailchimp_receipts: {
    tenant_id: string;
    intent_id: string;
    connection_id: string;
    supporter_id: string;
    member_hash: string;
    baseline_status: import('@mycel/core').MailchimpReceipt['baselineStatus'];
    baseline_changed_at: Timestamp | null;
    requested_at: Timestamp;
    status: import('@mycel/core').MailchimpReceipt['status'];
    observed_at: Timestamp;
    confirmed_at: Timestamp | null;
    retryable: boolean;
  };
  connections: {
    id: string;
    tenant_id: string;
    provider: ConnectionRecord['provider'];
    account_ref: string | null;
    external_owner: string;
    maintainer: string;
    purpose: string;
    direction: ConnectionRecord['direction'];
    data_authority: 'mycel' | 'external';
    consent_authority: 'mycel' | 'external';
    consent_scopes: Json<string[]>;
    form_ids: string[];
    destination: string | null;
    contract_version: string;
    adapter_version: string;
    state: 'active' | 'paused' | 'disconnected';
    version: number;
    credential_version: number;
    created_at: Timestamp;
    updated_at: Timestamp;
  };
  connection_credentials: {
    connection_id: string;
    tenant_id: string;
    ciphertext: string;
    /** `test` or `live`, from the key's prefix when it was written (0086); null otherwise. */
    mode: 'test' | 'live' | null;
    updated_at: Timestamp;
  };
  tenants: {
    id: string;
    slug: string;
    name: string;
    default_locale: string;
    locales: string[];
    created_at: Generated<Date>;
    /** The hoster's document as written (0010); core merges it over the defaults. */
    entitlements: ColumnType<unknown, string | undefined, string>;
    status: ColumnType<'active' | 'suspended', 'active' | 'suspended' | undefined>;
  };
  /** View over `tenants` (0008): the five columns mycel_app may read. */
  tenant_directory: {
    id: string;
    slug: string;
    name: string;
    default_locale: string;
    locales: string[];
  };
  /** Seats reserved by `form.submit` until ingest writes the projection (0010). */
  supporter_admissions: {
    tenant_id: string;
    email_hash: string;
    admitted_at: Timestamp;
  };
  tenant_hostnames: {
    hostname: string;
    tenant_id: string;
    kind: 'platform' | 'custom';
    is_primary: Generated<boolean>;
    verification_token: string | null;
    verified_at: Timestamp | null;
    created_at: Generated<Date>;
    check_failures: Generated<number>;
    last_checked_at: Timestamp | null;
  };
  form_feed_settings: {
    tenant_id: string;
    version: number;
    value: Json<unknown>;
    actor: Json<unknown>;
  };
  form_mail_settings: { tenant_id: string; version: number; value: Json<unknown> };
  form_mail_budget: { tenant_id: string; month: string; used: number };
  forms: {
    id: string;
    tenant_id: string;
    definition: Json<unknown>;
    created_at: Generated<Date>;
    updated_at: Generated<Date | null>;
  };
  form_submissions: {
    id: string;
    tenant_id: string;
    form_id: string;
    values: Json<Record<string, string | boolean | number | string[]>>;
    locale: string;
    page_url: string | null;
    ip_hash: string | null;
    created_at: Timestamp;
    confirmed_at: Timestamp | null;
    participation_confirmed_at: Timestamp | null;
    list: string;
    consent_text_version: string;
    evaluation: ColumnType<import('@mycel/core').Submission['evaluation'], string | null, never>;
    arrival: StoredArrival;
    name_consent: ColumnType<NameConsent | null, string | null | undefined, null>;
  };
  content_items: {
    id: string;
    tenant_id: string;
    type: 'page' | 'article';
    profile: ColumnType<
      'event' | 'zone' | 'dossier' | 'vacancy' | 'edition' | null,
      'event' | 'zone' | 'dossier' | 'vacancy' | 'edition' | null | undefined,
      never
    >;
    slug: string;
    title: Json<Record<string, string>>;
    default_locale: string;
    locales: string[];
    latest_revision_id: string;
    created_at: Timestamp;
    updated_at: Timestamp;
    deleted_at: ColumnType<Date | null, Date | null | undefined, Date | null>;
  };
  content_revisions: {
    id: string;
    tenant_id: string;
    item_id: string;
    document: Json<unknown>;
    actor: Json<unknown>;
    provenance: Json<unknown> | null;
    created_at: Timestamp;
  };
  /** Derived from each revision's document on insert (0017); immutable like revisions. */
  content_block_refs: {
    tenant_id: string;
    item_id: string;
    revision_id: string;
    block_id: string | null;
    type:
      | 'form'
      | 'item'
      | 'author'
      | 'section'
      | 'media'
      | 'person'
      | 'person_group'
      | 'campaign'
      | 'video'
      | 'podcast'
      | 'episode_audio';
    ref_id: string;
  };
  /** Search tokens of each published, public, indexable locale (0055); no readable text. */
  /** Site navigation (0056, ADR 036): head, immutable revisions, locale pointers and refs. */
  site_navigation: {
    tenant_id: string;
    latest_revision_id: string;
    updated_at: Timestamp;
  };
  site_navigation_revisions: {
    tenant_id: string;
    id: string;
    document: Json<unknown>;
    base_revision_id: string | null;
    merged: Generated<boolean>;
    restored_from: string | null;
    created_at: Timestamp;
  };
  site_navigation_locales: {
    tenant_id: string;
    locale: string;
    revision_id: string;
    published_at: Timestamp;
  };
  site_navigation_refs: {
    tenant_id: string;
    revision_id: string;
    menu_id: string;
    item_id: string;
  };
  site_announcements: AnnouncementTable;
  site_visibility: SiteVisibilityTable;
  site_passes: SitePassTable;
  visit_connections: VisitConnectionTable;
  site_starter: SiteStarterTable;
  media_traffic: TrafficTable;
  content_search: {
    tenant_id: string;
    item_id: string;
    revision_id: string;
    locale: string;
    title: string;
    body: string;
    /** Tokens a visitor without access may match (0073); null for a public revision. */
    teaser: string | null;
    access_level: 'public' | 'members' | 'tier';
    tier_ids: string[];
    /** The revision's sections (0132) and article profile (0094), for the search facets. */
    section_ids: string[];
    profile: string | null;
  };
  /** Old addresses of published items (0062): the slug stays held and forwards to the item. */
  content_redirects: {
    tenant_id: string;
    type: 'page' | 'article';
    slug: string;
    item_id: string;
    created_at: Timestamp;
  };
  content_item_locales: {
    tenant_id: string;
    item_id: string;
    locale: string;
    published_revision_id: string | null;
    published_at: Timestamp | null;
    first_published_at: Timestamp | null;
    scheduled_revision_id: string | null;
    scheduled_for: Timestamp | null;
    schedule_id: string | null;
    /** Offered for publication (0035): the first offer and the writer's note. */
    review_since: Timestamp | null;
    review_note: string | null;
    /** Generated from the pointers (0011); never written. */
    status: ColumnType<'draft' | 'scheduled' | 'published' | 'unpublished', never, never>;
  };
  people: {
    id: string;
    tenant_id: string;
    slug: string;
    kind: Generated<'person' | 'organisation'>;
    name: string;
    role: Json<Record<string, string>> | null;
    organisation: string | null;
    public_email: string | null;
    phone: string | null;
    page_policy: 'auto' | 'always' | 'never';
    bio: Json<Record<string, string>> | null;
    image_id: string | null;
    image_placement: Json<unknown> | null;
    links: Json<unknown[]>;
    email: string | null;
    created_at: Timestamp;
    updated_at: Timestamp;
  };
  person_groups: {
    id: string;
    tenant_id: string;
    name: Json<Record<string, string>>;
    sort_order: number;
    created_at: Timestamp;
    updated_at: Timestamp;
  };
  campaigns: {
    id: string;
    tenant_id: string;
    kind: string;
    landing_item_id: string;
    form_id: string | null;
    participation_state: string;
    opens_at: Timestamp | null;
    closes_at: Timestamp | null;
    goal: Json<unknown> | null;
    counter_visible: Generated<boolean>;
    erased_count: Generated<number>;
    starting_count: Generated<number>;
    archived_at: Timestamp | null;
    created_at: Timestamp;
    updated_at: Timestamp;
  };
  campaign_participations: {
    tenant_id: string;
    campaign_id: string;
    supporter_id: string;
    submission_id: string;
    confirmed_at: Timestamp;
    withdrawn_at: Timestamp | null;
    arrival: StoredArrival;
  };
  payments: {
    id: string;
    tenant_id: string;
    kind: string;
    status: string;
    amount: number;
    currency: string;
    description: string;
    locale: string;
    provider: string;
    provider_ref: string;
    provider_status: string;
    checkout_url: string | null;
    supporter_id: string | null;
    /** 0074: the form submission that started the payment, until it is gone. */
    submission_id: string | null;
    /** 0075: the fundraiser the gift was given to. */
    campaign_id: string | null;
    /** 0077: the subscription this is the first payment or a charge of. */
    subscription_id: string | null;
    sequence: Generated<string>;
    created_at: Timestamp;
    updated_at: Timestamp;
    arrival: StoredArrival;
    paid_at: Timestamp | null;
  };
  refund_attempts: {
    tenant_id: string;
    key: string;
    payment_id: string;
    status: string;
    reason: string | null;
    actor: Json<unknown>;
    created_at: Timestamp;
    updated_at: Timestamp;
  };
  ledger_entries: {
    id: string;
    tenant_id: string;
    /** 0077: exactly one of `payment_id` and `subscription_id`. */
    payment_id: string | null;
    subscription_id: string | null;
    /** 0077: what a subscription step did, and where it stands after it; null for a payment. */
    step: string | null;
    paid_through: Timestamp | null;
    failed_attempts: number | null;
    seq: number;
    from_status: string | null;
    to_status: string;
    cause: string;
    provider_status: string;
    amount: number;
    currency: string;
    at: Timestamp;
    actor: Json<unknown>;
  };
  mandates: {
    id: string;
    tenant_id: string;
    provider: string;
    customer_ref: string;
    mandate_ref: string;
    status: string;
    method: string;
    supporter_id: string | null;
    created_at: Timestamp;
    updated_at: Timestamp;
  };
  subscriptions: {
    id: string;
    tenant_id: string;
    kind: string;
    status: string;
    amount: number;
    currency: string;
    interval: string;
    description: string;
    locale: string;
    provider: string;
    supporter_id: string | null;
    mandate_id: string | null;
    started_at: Timestamp | null;
    periods_paid: number;
    paid_through: Timestamp | null;
    next_charge_at: Timestamp | null;
    cancel_at_period_end: boolean;
    tier_id: string | null;
    price_version: number | null;
    campaign_id: string | null;
    failed_attempts: number;
    end_reason: string | null;
    created_at: Timestamp;
    updated_at: Timestamp;
    arrival: StoredArrival;
  };
  charge_attempts: {
    tenant_id: string;
    key: string;
    subscription_id: string;
    payment_id: string;
    status: string;
    created_at: Timestamp;
    updated_at: Timestamp;
  };
  person_group_members: {
    tenant_id: string;
    group_id: string;
    person_id: string;
    sort_order: number;
  };
  sections: SectionTable;
  podcasts: PodcastTable;
  episode_audio: EpisodeAudioTable;
  podcast_feeds: PodcastFeedTable;
  access_tiers: {
    id: string;
    tenant_id: string;
    slug: string;
    name: Json<Record<string, string>>;
    description: Json<Record<string, string>> | null;
    sort_order: number;
    kind: 'free' | 'paid';
    prices: Json<{ month?: number; year?: number }>;
    price_version: number;
    signup_path: string | null;
    created_at: Timestamp;
    updated_at: Timestamp;
  };
  reader_signin_links: {
    id: string;
    tenant_id: string;
    email: string;
    token_hash: string;
    locale: string;
    return_path: string | null;
    created_at: Timestamp;
    expires_at: Timestamp;
    consumed_at: Timestamp | null;
  };
  reader_sessions: {
    id: string;
    tenant_id: string;
    supporter_id: string;
    created_at: Timestamp;
    expires_at: Timestamp;
    revoked_at: Timestamp | null;
  };
  patterns: {
    id: string;
    tenant_id: string;
    name: Json<Record<string, string>>;
    description: Json<Record<string, string>> | null;
    intended_type: 'page' | 'article';
    blocks: Json<unknown[]>;
    created_at: Timestamp;
    updated_at: Timestamp;
  };
  rate_limits: {
    tenant_id: string;
    key: string;
    window_start: Timestamp;
    hits: number;
  };
  login_attempts: {
    key: string;
    window_start: Timestamp;
    hits: number;
  };
  outbox: {
    id: string;
    tenant_id: string;
    type: string;
    occurred_at: Timestamp;
    actor: Json<unknown>;
    props: Json<Record<string, unknown>>;
    created_at: Generated<Date>;
    available_at: Generated<Date>;
    attempts: Generated<number>;
    delivered_to: Generated<string[]>;
    processed_at: Date | null;
    last_error: string | null;
  };
  jobs: {
    id: string;
    tenant_id: string | null;
    type: string;
    key: string;
    run_at: Timestamp;
    payload: Json<unknown>;
    attempts: Generated<number>;
    max_attempts: Generated<number>;
    claimed_at: Timestamp | null;
    done_at: Timestamp | null;
    last_error: string | null;
    created_at: Generated<Date>;
    failed_at: Timestamp | null;
  };
  events: {
    tenant_id: string;
    id: string;
    supporter_id: string;
    schema: string;
    type: string;
    email: string;
    occurred_at: Timestamp;
    source: string;
    source_site: string;
    source_ref: string;
    props: Json<Record<string, unknown>>;
    ingested_at: Generated<Date>;
  };
  supporters: {
    tenant_id: string;
    id: string;
    email: string;
    first_seen: Timestamp;
    last_activity: Timestamp;
    lists: string[];
    pending_lists: string[];
    grants: Json<AccessGrant[]>;
    last_seen_at: Timestamp | null;
    mail_block: ColumnType<MailBlock | null, string | null, string | null>;
    applied_through_at: Timestamp;
    applied_through_id: string;
    updated_at: Generated<Date>;
  };
  mail_sends: {
    tenant_id: string;
    key: string;
    subscriber: string;
    event_id: string;
    attempted_at: Timestamp | null;
    claimed_until: Timestamp | null;
    attempts: Generated<number>;
    sent_at: Timestamp | null;
    abandoned_at: Timestamp | null;
    refused_at: Timestamp | null;
    refused_since: Timestamp | null;
    provider_id: string | null;
    last_error: string | null;
    correlation: string | null;
    outcome: MailOutcomeKind | null;
    outcome_at: Timestamp | null;
    created_at: Generated<Date>;
  };
  mail_archives: {
    tenant_id: string;
    list: string;
    locale: string;
    slug: string;
    page_id: string | null;
  };
  mail_images: {
    tenant_id: string;
    id: string;
    item_id: string;
    revision_id: string;
    locale: string;
    block_id: string;
    fingerprint: string;
    checksum: string;
    width: number;
    height: number;
    alt: string;
    created_at: Timestamp;
  };
  mail_edition_schedules: {
    tenant_id: string;
    item_id: string;
    id: string;
    run_at: Timestamp;
    locales: string[];
    site: Json<import('@mycel/core').EmailSite>;
    actor: Json<import('@mycel/core').Actor>;
    failure: import('@mycel/core').EditionScheduleFailure | null;
  };
  mail_editions: {
    tenant_id: string;
    id: string;
    locale: string;
    item_id: string;
    revision_id: string;
    list: string;
    subject: string;
    html: string;
    text: string;
    recipients: number;
    skipped: Generated<number>;
    /** The lists told by another edition of the same announcement (0126, 0133); else null. */
    except_list: string[] | null;
    sent_at: Timestamp;
    delivered_through: string | null;
    completed_at: Timestamp | null;
  };
  mail_automations: {
    tenant_id: string;
    id: string;
    list: string;
    enabled: boolean;
    created_at: Timestamp;
    updated_at: Timestamp;
  };
  mail_automation_steps: {
    tenant_id: string;
    automation_id: string;
    position: number;
    item_id: string;
    delay_days: number;
  };
  mail_automation_runs: {
    tenant_id: string;
    automation_id: string;
    supporter_id: string;
    started_at: Timestamp;
    through: Generated<number>;
  };
  mail_follows: {
    tenant_id: string;
    section_id: string;
    form_id: string;
    enabled: Generated<boolean>;
    enabled_since: Timestamp | null;
    updated_at: Timestamp;
  };
  mail_follow_announcements: {
    tenant_id: string;
    item_id: string;
    section_id: string;
    edition_id: string | null;
    skipped: string | null;
    announced_at: Timestamp;
  };
  mail_podcast_follows: {
    tenant_id: string;
    podcast_id: string;
    form_id: string;
    enabled: Generated<boolean>;
    enabled_since: Timestamp | null;
    updated_at: Timestamp;
  };
  mail_podcast_follow_announcements: {
    tenant_id: string;
    item_id: string;
    podcast_id: string;
    edition_id: string | null;
    skipped: string | null;
    announced_at: Timestamp;
  };
  launch_steps: {
    tenant_id: string;
    step_id: string;
    done: Generated<boolean>;
    acknowledged: Generated<boolean>;
    applicable: boolean | null;
    owner: 'platform' | 'organisation' | 'shared' | null;
    note: Generated<string>;
    updated_at: Timestamp;
  };
  operators: {
    id: string;
    issuer: string | null;
    subject: string | null;
    email: string;
    email_verified_at: Timestamp | null;
    name: string | null;
    created_at: Generated<Date>;
    last_login_at: Timestamp | null;
    ui_locale: string | null;
    time_zone: string | null;
    date_format: Generated<string>;
  };
  /** The installation register of erased operators (0054, ADR 035 rule 2): an id and when. */
  operator_erasures: {
    operator_id: string;
    erased_at: Generated<Date>;
  };
  tenant_removals: TenantRemovalTable;
  tenant_memberships: {
    tenant_id: string;
    operator_id: string;
    capabilities: string[];
    created_at: Timestamp;
    attention_seen_at: Timestamp | null;
    result_mails_off: Generated<string[]>;
    first_steps_hidden: Generated<boolean>;
  };
  result_mails: {
    tenant_id: string;
    mail: string;
    subject: string;
    made_at: Timestamp;
  };
  mail_accounts: MailAccountTable;
  sending_domains: SendingDomainTable;
  api_keys: {
    id: string;
    tenant_id: string;
    name: string;
    prefix: string;
    key_hash: string;
    capabilities: string[];
    created_by: Json<unknown>;
    created_at: Timestamp;
    last_used_at: Timestamp | null;
    /** Null: until it is revoked. Never for a key the hoster issued (0128). */
    expires_at: Timestamp | null;
    revoked_at: Timestamp | null;
  };
  /** The media register (0012); the bytes are in the BlobStore. */
  media: {
    id: string;
    tenant_id: string;
    kind: 'image' | 'document' | 'audio';
    content_type: string;
    filename: string;
    checksum: string;
    /** bigint: pg returns a string. */
    size_bytes: ColumnType<string, number, number>;
    total_bytes: ColumnType<string, number, number>;
    width: number | null;
    height: number | null;
    variants: Json<unknown[]>;
    access: 'public' | 'restricted';
    caption: Json<Record<string, string>>;
    credit: Json<unknown>;
    source: string | null;
    licence: Json<unknown> | null;
    focal: Json<unknown>;
    state: 'ready' | 'failed';
    created_by: Json<unknown>;
    created_at: Timestamp;
    updated_at: Timestamp;
    deleted_at: Timestamp | null;
  };
  site_fonts: {
    tenant_id: string;
    role: 'heading' | 'body';
    family: string;
    category: 'sans' | 'serif' | 'slab';
    licence_holder: string;
    licence_source: string;
    licence_domains: string[];
    licence_confirmed_at: Timestamp;
    updated_at: Timestamp;
  };
  site_font_faces: {
    tenant_id: string;
    role: 'heading' | 'body';
    weight: number;
    style: 'normal' | 'italic';
    bytes: Buffer;
    sha256: string;
  };
  social_conversation_counts: {
    tenant_id: string;
    network: 'bluesky' | 'mastodon';
    post_key: string;
    checked_at: Date;
    expires_at: Date | null;
    replies: number | null;
    reposts: number | null;
  };
  managed_videos: {
    tenant_id: string;
    id: string;
    poster_id: string;
    metadata: Json<unknown>;
    draft_tracks: ColumnType<Record<string, string>, string | undefined, string>;
    transcript_lexemes: ColumnType<Record<string, string[]>, string | undefined, string>;
    published_tracks: ColumnType<Record<string, string>, string | undefined, string>;
    draft_chapters: ColumnType<Record<string, string>, string | undefined, string>;
    published_chapters: ColumnType<Record<string, string>, string | undefined, string>;
    watch_pages: ColumnType<Record<string, string>, string | undefined, string>;
    duration_seconds: number | null;
    has_source: boolean;
    source_version: Generated<number>;
    created_at: Timestamp;
    trashed_at: Timestamp | null;
  };
  managed_video_audio: {
    tenant_id: string;
    video_id: string;
    source_version: number;
    profile: string;
    state: import('@mycel/core').VideoAudio['state'];
    file_id: string | null;
    bytes: ColumnType<string | null, number | null, number | null>;
    sha256: string | null;
    duration_ms: number | null;
    updated_at: Timestamp;
  };
  managed_video_uploads: {
    tenant_id: string;
    video_id: string;
    upload_key: string;
    library_id: string;
    provider_id: string | null;
    mp4_height: number | null;
    state: import('@mycel/core').VideoUploadState;
    storage_bytes: ColumnType<string, number, number>;
    duration_seconds: number;
  };
  media_usages: {
    tenant_id: string;
    media_id: string;
    ref: string;
    block_id: string;
  };
  audit_log: {
    id: string;
    tenant_id: string | null;
    occurred_at: ColumnType<Date, Date | undefined, never>;
    actor_kind: string;
    actor_id: string | null;
    operation: string;
    effect: string | null;
    input_hash: string;
    result: string;
    request_id: string | null;
    subject_id: string | null;
    exported_rows: number | null;
  };
  /** The erasure register (0019): permanent, the hash of the address, never the address. */
  supporter_lifecycles: {
    tenant_id: string;
    id: string;
    email_hash: string;
    submission_id: string;
    started_at: Timestamp;
  };
  /** The erasure register (0019): one row per supporter id and address hash since 0058. */
  erasures: {
    tenant_id: string;
    supporter_id: string;
    email_hash: string;
    erased_at: Timestamp;
    actor: Json<unknown>;
  };
  /** The person register (0050, ADR 034): append-only, never a name or an address. */
  person_erasures: {
    tenant_id: string;
    person_id: string;
    erased_at: Timestamp;
    actor: Json<unknown>;
  };
  /** Which registrations a restic snapshot holds (0021); written by mycel_backup only. */
  erasure_backups: {
    tenant_id: string;
    supporter_id: string;
    email_hash: string;
    snapshot_id: string;
    secured_at: Timestamp;
  };
  /** Archives a tenant administrator asked for (0022); the file is `exports/<tenant>/<id>.tar`. */
  tenant_exports: {
    id: string;
    tenant_id: string;
    requested_by: string;
    requested_at: Generated<Date>;
    status: Generated<'queued' | 'running' | 'ready' | 'failed' | 'expired'>;
    started_at: Date | null;
    heartbeat_at: Date | null;
    finished_at: Date | null;
    size_bytes: ColumnType<string | null, number | null, number | null>;
    sha256: string | null;
    schema_version: string | null;
    error: string | null;
    expires_at: Date | null;
    purged_at: Date | null;
  };
}
