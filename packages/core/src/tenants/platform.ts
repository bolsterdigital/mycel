// The rules of the platform operations (ADR 002 rule 4, ADR 015 rule 4, TODO #53 PR 4): what a
// new tenant may be called, which locales and entitlements it may start with, and which statuses
// exist. The platform API, the `mycel` CLI and the tenant import all create tenants through
// packages/db/src/platform.ts, which calls these before it writes, so a refusal reads the same
// on every route and the memory adapter could hold a tenant to the same rules.
//
// What stays in the adapter is what only storage knows: whether the slug or its hostname is
// already taken, decided by the insert under mycel_platform.
// Rejected: tenant creation as a registry use case. A use case runs under a tenant's principal
// and is an MCP tool and an OpenAPI route (ADR 009 rule 7); creating a tenant has no tenant yet,
// and ADR 002 rule 4 keeps platform operations on their own code path and role, which a
// `platform:admin` capability on a tenant's API key would undo.

import { DEFAULT_ENTITLEMENTS, EntitlementsDocument, TenantStatus } from '../entitlements/model.js';
import { UseCaseError } from '../errors.js';
import { Locale } from '../i18n/locale.js';
import { SiteVisibility } from '../visibility/model.js';
import { platformHostname, platformOriginHost } from './model.js';
import type { PlatformConfig } from './ports.js';

/** A slug is the first label of the platform hostname, so it is a DNS label of 2 to 63 characters. */
export const TENANT_SLUG = /^[a-z0-9][a-z0-9-]{1,62}$/;

/** A tenant creation never names a locale list it cannot serve; `nl` is the default site locale. */
export const DEFAULT_TENANT_LOCALES: readonly string[] = ['nl'];

export interface TenantDraft {
  slug: string;
  name: string;
  locales: readonly string[];
  /** Defaults to the first locale. */
  defaultLocale?: string | undefined;
  entitlements?: unknown;
  /** Defaults to `public`; `closed` starts a site only its team can see (ADR 047 rule 2). */
  visibility?: unknown;
}

/** A tenant as it will be written: every default filled in, its platform hostname derived. */
export interface PlannedTenant {
  slug: string;
  name: string;
  locales: string[];
  defaultLocale: string;
  entitlements: EntitlementsDocument;
  visibility: SiteVisibility;
  hostname: string;
}

/** The stored entitlements document as the hoster sent it: valid, nothing unknown. */
export function parseEntitlementsDocument(document: unknown): EntitlementsDocument {
  const parsed = EntitlementsDocument.safeParse(document);
  if (!parsed.success)
    throw new UseCaseError(
      'invalid_input',
      'entitlements do not match the schema',
      parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }))
    );
  softMailHasCeiling(parsed.data);
  return parsed.data;
}

/**
 * A soft mail limit names its ceiling, at or above the limit the same document reads to, and a
 * ceiling stands above a soft limit only (ADR 015 rule 9). Refused when written, so a hoster
 * never stores a document that reads as something else: read, soft mail without a ceiling is hard.
 */
function softMailHasCeiling(document: EntitlementsDocument): void {
  const ceiling = document['mail.monthly_ceiling'];
  const refuse = (message: string) =>
    new UseCaseError('invalid_input', `mail.monthly_ceiling: ${message}`, [
      { path: 'mail.monthly_ceiling', message },
    ]);
  if (!document.soft_limits?.includes('mail.monthly_max')) {
    if (ceiling !== undefined) throw refuse('only above a soft mail.monthly_max');
    return;
  }
  if (ceiling === undefined) throw refuse('required when mail.monthly_max is soft');
  if (ceiling < (document['mail.monthly_max'] ?? DEFAULT_ENTITLEMENTS['mail.monthly_max']))
    throw refuse('must not be under mail.monthly_max');
}

export function parseTenantStatus(status: unknown): TenantStatus {
  const parsed = TenantStatus.safeParse(status);
  if (!parsed.success)
    throw new UseCaseError('invalid_input', 'status must be active or suspended', [
      { path: 'status', message: 'invalid' },
    ]);
  return parsed.data;
}

export function parseSiteVisibility(visibility: unknown): SiteVisibility {
  const parsed = SiteVisibility.safeParse(visibility);
  if (!parsed.success)
    throw new UseCaseError('invalid_input', 'visibility must be public or closed', [
      { path: 'visibility', message: 'invalid' },
    ]);
  return parsed.data;
}

/**
 * Check a new tenant and fill in its defaults. Refuses a slug that is no DNS label, entitlements
 * outside the schema, a locale that is no `Locale` (ADR 007; the API schema checks the same
 * first, the CLI and the import rely on this), a default locale outside the list, and a slug whose platform hostname is
 * the host of the platform origin or a development host (the admin lives there).
 */
export function planTenant(
  draft: TenantDraft,
  platform: Pick<PlatformConfig, 'domain' | 'devHosts' | 'platformOrigin'>
): PlannedTenant {
  if (!TENANT_SLUG.test(draft.slug))
    throw new UseCaseError('invalid_input', `slug must match ${TENANT_SLUG.source}`, [
      { path: 'slug', message: 'invalid' },
    ]);
  const entitlements = parseEntitlementsDocument(draft.entitlements ?? {});
  const visibility = parseSiteVisibility(draft.visibility ?? 'public');
  const hostname = platformHostname(draft.slug, platform.domain);
  if (
    hostname === platformOriginHost(platform.platformOrigin) ||
    platform.devHosts.includes(hostname)
  )
    throw new UseCaseError(
      'conflict',
      `the slug "${draft.slug}" collides with the platform address`
    );
  const locales = draft.locales.length ? [...draft.locales] : [...DEFAULT_TENANT_LOCALES];
  const badLocales = locales.flatMap((locale, i) => {
    const parsed = Locale.safeParse(locale);
    return parsed.success
      ? []
      : [{ path: `locales.${i}`, message: parsed.error.issues[0]?.message ?? 'invalid' }];
  });
  if (badLocales.length)
    throw new UseCaseError('invalid_input', 'locales must be BCP 47 tags', badLocales);
  const defaultLocale = draft.defaultLocale ?? locales[0]!;
  if (!locales.includes(defaultLocale))
    throw new UseCaseError('invalid_input', 'defaultLocale must be one of locales', [
      { path: 'defaultLocale', message: 'invalid' },
    ]);
  return {
    slug: draft.slug,
    name: draft.name,
    locales,
    defaultLocale,
    entitlements,
    visibility,
    hostname,
  };
}
