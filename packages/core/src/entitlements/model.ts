// Entitlements (ADR 015): what one tenant may use, as data on the tenant. There is one edition;
// a hoster narrows it per tenant with this document, never with code or a plan name. Keys are
// the dotted names ADR 015 rule 2 uses, flat, so `entitlements['supporters.max']` reads like the
// ADR and a check names exactly one key.
//
// Two readings of one document. Written (platform API, CLI) it is strict: a partial document is
// fine, an unknown key or a wrong type is refused. Read (from `tenants.entitlements`) it is
// lenient and merged over the defaults: unknown keys are ignored and missing ones get the
// default, so an older build reads a newer document and an empty document means "everything".
// Rejected: a `plan` name in the document (ADR 015 rule 2, rejected alternatives) and
// `remove_branding` on by default (then no self-host shows the credit that ADR 015 rule 5 turns
// on by default; a self-hoster who does not want it sets `remove_branding: true` with
// `npm run platform`).

import { z } from 'zod';
import type { SiteVisibility } from '../visibility/model.js';

const Switch = z.boolean();
const Limit = z.number().int().nonnegative();

export const FEATURE_SWITCHES = [
  'mailing.enabled',
  'donations.enabled',
  'custom_domain',
  'public_site',
  'api_keys',
  'remove_branding',
  'single_step_login',
  'ai.assist',
] as const;
export type FeatureSwitch = (typeof FEATURE_SWITCHES)[number];

export const LIMITS = [
  'supporters.max',
  'mail.monthly_max',
  'mail.monthly_ceiling',
  'mail.bulk_per_minute',
  'mail.bulk_per_day',
  'media.storage_max_bytes',
  'video.storage_max_bytes',
  'video.stored_max_minutes',
  'operators.max',
  'custom_domains.max',
  'ai.monthly_max',
  'ai.pending_max',
  'ai.operator_hourly_max',
] as const;
export const LimitName = z.enum(LIMITS);
export type LimitName = z.infer<typeof LimitName>;

/**
 * The limits a hoster can make soft for one tenant (ADR 015 rule 9): growth runs on past them
 * and the hoster reads by how much. Only what a healthy site outgrows; storage, operators,
 * domains and assistance are nets against abuse and stay hard, so their names are refused here.
 */
export const SOFTENABLE_LIMITS = ['supporters.max', 'mail.monthly_max'] as const;
export type SoftenableLimit = (typeof SOFTENABLE_LIMITS)[number];

/** A switch, or one block type: `blocks.hero` is on unless the document says `false`. */
export type FeatureName = FeatureSwitch | `blocks.${string}`;

export const Entitlements = z
  .object({
    'mailing.enabled': Switch,
    'donations.enabled': Switch,
    custom_domain: Switch,
    /** Off, the site is closed whatever its own setting says (ADR 047 rule 1). */
    public_site: Switch,
    api_keys: Switch,
    remove_branding: Switch,
    /** Off, a login without a second step does not open this site's admin (ADR 015 rule 10). */
    single_step_login: Switch,
    'ai.assist': Switch,
    blocks: z.record(z.string(), Switch),
    /** The limits that do not refuse for this tenant; empty, every limit is hard. */
    soft_limits: z.array(z.enum(SOFTENABLE_LIMITS)),
    'supporters.max': Limit,
    'mail.monthly_max': Limit,
    /** Where a soft `mail.monthly_max` refuses after all: a mail costs money, a supporter none. */
    'mail.monthly_ceiling': Limit,
    'mail.bulk_per_minute': Limit,
    /** Newsletters per 24 hours from the site's own domain; 0 leaves it to the mailer. */
    'mail.bulk_per_day': Limit,
    'media.storage_max_bytes': Limit,
    'video.storage_max_bytes': Limit,
    'video.stored_max_minutes': Limit,
    'operators.max': Limit,
    'custom_domains.max': Limit,
    'ai.monthly_max': Limit,
    'ai.pending_max': Limit,
    'ai.operator_hourly_max': Limit,
  })
  .strict();
export type Entitlements = z.infer<typeof Entitlements>;

/** What a hoster writes: any subset of the keys, each valid, nothing unknown. */
export const EntitlementsDocument = Entitlements.partial();
export type EntitlementsDocument = z.infer<typeof EntitlementsDocument>;

/**
 * Everything on, generous limits, and the footer credit shown (`remove_branding: false`, ADR 015
 * rule 5): a self-hoster never has to think about this (ADR 015 rule 2).
 */
export const DEFAULT_ENTITLEMENTS: Entitlements = Object.freeze({
  'mailing.enabled': true,
  'donations.enabled': true,
  custom_domain: true,
  public_site: true,
  api_keys: true,
  remove_branding: false,
  single_step_login: true,
  'ai.assist': true,
  blocks: Object.freeze({}) as Record<string, boolean>,
  // Every limit is hard unless the hoster says otherwise: a trial and a self-host refuse as before.
  soft_limits: Object.freeze([]) as unknown as SoftenableLimit[],
  'supporters.max': 1_000_000,
  'mail.monthly_max': 1_000_000,
  // No room above the limit: a soft mail limit without a ceiling of its own stays hard.
  'mail.monthly_ceiling': 0,
  // Newsletter throughput (ADR 010 rule 8): bulk messages a tenant's editions start per minute.
  'mail.bulk_per_minute': 120,
  // 0: what the mailer allows a new account (`BulkMailPolicy.dailyMax`), none where it caps nothing.
  'mail.bulk_per_day': 0,
  'media.storage_max_bytes': 50 * 1024 ** 3,
  'video.storage_max_bytes': 10 * 1024 ** 3,
  'video.stored_max_minutes': 120,
  'operators.max': 50,
  'custom_domains.max': 20,
  'ai.monthly_max': 2_000,
  // The assistance throttles (TODO #53): proposals pending in the last ten minutes, and proposals
  // one operator requested in the last hour. The values the code held before they became data.
  'ai.pending_max': 3,
  'ai.operator_hourly_max': 30,
});

/** From this share of a limit the admin warns, so there is time to ask the hoster for more. */
export const LIMIT_WARN_SHARE = 0.8;
/** Mail warns earlier: one busy day can use a tenth of a month, and a quota takes days to raise. */
export const MAIL_WARN_SHARE = 0.7;
export const nearLimit = (used: number, max: number, share = LIMIT_WARN_SHARE): boolean =>
  used >= max * share;

/**
 * The effective entitlements of a stored document: each known key that is valid wins, anything
 * else is the default. The document was validated when it was written; leniency here only
 * protects a tenant's site from a hand-edited row or a key a newer build added.
 */
export function effectiveEntitlements(stored: unknown): Entitlements {
  const doc = stored && typeof stored === 'object' ? (stored as Record<string, unknown>) : {};
  const shape = Entitlements.shape;
  const out: Record<string, unknown> = { ...DEFAULT_ENTITLEMENTS, blocks: {} };
  for (const key of Object.keys(shape) as (keyof typeof shape)[]) {
    if (key === 'blocks') continue;
    const parsed = shape[key].safeParse(doc[key]);
    if (parsed.success) out[key] = parsed.data;
  }
  const blocks = doc['blocks'];
  if (blocks && typeof blocks === 'object')
    for (const [type, on] of Object.entries(blocks))
      if (typeof on === 'boolean') (out['blocks'] as Record<string, boolean>)[type] = on;
  return out as Entitlements;
}

/** Not an entitlement (ADR 015 rule 7): set by the hoster, decides whether commands run. */
export const TenantStatus = z.enum(['active', 'suspended']);
export type TenantStatus = z.infer<typeof TenantStatus>;

/**
 * What a front loads with the tenant before a tenant context exists. Entitlements and status go on
 * the Principal; `visibility` is the front's own question (`siteIsOpen`), asked before there is one.
 */
export interface TenantAccess {
  entitlements: Entitlements;
  status: TenantStatus;
  visibility: SiteVisibility;
}

export const DEFAULT_ACCESS: TenantAccess = Object.freeze({
  entitlements: DEFAULT_ENTITLEMENTS,
  status: 'active' as const,
  visibility: 'public' as const,
});
