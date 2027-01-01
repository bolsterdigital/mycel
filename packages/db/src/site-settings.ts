// The row stays tenant scoped under forced RLS. Every setting on it (theme, chrome, general,
// images, retention, mail sender, paywall, analytics, integrations, logo, font) is a value with its own version, written through one compare-and-set (`writeVersioned`). A
// column that was never written is null and reads as the current default, so the first write of
// one setting does not freeze the defaults of the others (TODO #53). Rejected: read, then
// unconditional update; and one upsert per setting, which drifted into three copies.
import type { Kysely, Updateable } from 'kysely';
import {
  StoredAnalyticsSettings,
  DEFAULT_ANALYTICS,
  type AnalyticsSettingsRepository,
  DEFAULT_INTEGRATIONS,
  IntegrationSettings,
  type IntegrationSettingsRepository,
  DEFAULT_CHROME,
  DEFAULT_GENERAL,
  DEFAULT_IMAGES,
  DEFAULT_MAIL_SENDER,
  DEFAULT_PAYWALL,
  DEFAULT_RETENTION,
  DEFAULT_THEME,
  MailSender,
  Paywall,
  SiteChrome,
  SiteGeneral,
  SiteImages,
  SiteRetention,
  Theme,
  type SiteSettingsRepository,
  type BrandAssetsRepository,
  type BrandKind,
  type BrandAsset,
} from '@mycel/core';
import type { Database } from './infra/schema.js';
import { oncePerRead } from './infra/shared-reads.js';

type Row = Database['site_settings'];
type VersionColumn =
  | 'theme_version'
  | 'chrome_version'
  | 'general_version'
  | 'images_version'
  | 'retention_version'
  | 'analytics_version'
  | 'integrations_version'
  | 'mail_sender_version'
  | 'paywall_version'
  | 'logo_version'
  | 'font_version';

/**
 * Writes `changes` and moves `version` from `baseVersion` to the next, or returns null when the
 * stored version is another. At version 0 the row may not exist yet: the insert makes it, with
 * every other column at its default, and a competing first write meets the conflict clause.
 */
async function writeVersioned(
  db: Kysely<Database>,
  tenantId: string,
  version: VersionColumn,
  baseVersion: number,
  changes: Updateable<Row>
): Promise<number | null> {
  const set = { ...changes, [version]: baseVersion + 1 };
  const row =
    baseVersion > 0
      ? await db
          .updateTable('site_settings')
          .set(set)
          .where('tenant_id', '=', tenantId)
          .where(version, '=', baseVersion)
          .returning(version)
          .executeTakeFirst()
      : await db
          .insertInto('site_settings')
          .values({ ...set, tenant_id: tenantId })
          .onConflict((oc) =>
            oc
              .column('tenant_id')
              .doUpdateSet(set)
              .where(`site_settings.${version}`, '=', baseVersion)
          )
          .returning(version)
          .executeTakeFirst();
  return row?.[version] ?? null;
}

/**
 * Everything on the row but the two files: one page asks for most of it, each setting through a
 * use case of its own, so the reads of a request share one statement (`oncePerRead`).
 */
const settingsRow = (db: Kysely<Database>, tenantId: string) =>
  oncePerRead(db, 'site_settings', () =>
    db
      .selectFrom('site_settings')
      .select([
        'theme',
        'theme_version',
        'chrome',
        'chrome_version',
        'general',
        'general_version',
        'images',
        'images_version',
        'retention',
        'retention_version',
        'analytics',
        'analytics_version',
        'integrations',
        'integrations_version',
        'mail_sender',
        'mail_sender_version',
        'paywall',
        'paywall_version',
        'logo_width',
        'logo_height',
        'logo_version',
        'font_licence',
        'font_version',
      ])
      .select((eb) => [
        eb('logo_bytes', 'is not', null).as('has_logo'),
        eb('font_bytes', 'is not', null).as('has_font'),
      ])
      .where('tenant_id', '=', tenantId)
      .executeTakeFirst()
  );

export function siteSettingsRepository(
  db: Kysely<Database>,
  tenantId: string
): SiteSettingsRepository {
  return {
    async theme() {
      const row = await settingsRow(db, tenantId);
      return {
        version: row?.theme_version ?? 0,
        value: row?.theme == null ? DEFAULT_THEME : Theme.parse(row.theme),
      };
    },
    async chrome() {
      const row = await settingsRow(db, tenantId);
      return {
        version: row?.chrome_version ?? 0,
        value: row?.chrome == null ? DEFAULT_CHROME : SiteChrome.parse(row.chrome),
      };
    },
    updateTheme: (baseVersion, value) =>
      writeVersioned(db, tenantId, 'theme_version', baseVersion, { theme: JSON.stringify(value) }),
    updateChrome: (baseVersion, value) =>
      writeVersioned(db, tenantId, 'chrome_version', baseVersion, {
        chrome: JSON.stringify(value),
      }),
    async general() {
      const row = await settingsRow(db, tenantId);
      // A zone the runtime stopped knowing (a tzdata update) falls back, as an operator's does
      // (`preferencesOf`), rather than failing every admin page of the site.
      const parsed = row?.general == null ? null : SiteGeneral.safeParse(row.general);
      return {
        version: row?.general_version ?? 0,
        value: parsed?.success ? parsed.data : DEFAULT_GENERAL,
      };
    },
    updateGeneral: (baseVersion, value) =>
      writeVersioned(db, tenantId, 'general_version', baseVersion, {
        general: JSON.stringify(value),
      }),
    async images() {
      const row = await settingsRow(db, tenantId);
      return {
        version: row?.images_version ?? 0,
        value: row?.images == null ? DEFAULT_IMAGES : SiteImages.parse(row.images),
      };
    },
    updateImages: (baseVersion, value) =>
      writeVersioned(db, tenantId, 'images_version', baseVersion, {
        images: JSON.stringify(value),
      }),
    async retention() {
      const row = await settingsRow(db, tenantId);
      // A stored term this version no longer accepts reads as the default, which is the longest
      // term on offer: a document that fails to parse must never shorten what is kept.
      const parsed = row?.retention == null ? null : SiteRetention.safeParse(row.retention);
      return {
        version: row?.retention_version ?? 0,
        value: parsed?.success ? parsed.data : DEFAULT_RETENTION,
      };
    },
    updateRetention: (baseVersion, value) =>
      writeVersioned(db, tenantId, 'retention_version', baseVersion, {
        retention: JSON.stringify(value),
      }),
    async mailSender() {
      const row = await settingsRow(db, tenantId);
      // A stored value this version no longer accepts reads as the site's name and the
      // installation's address: a newsletter still goes out, under a sender that exists.
      const parsed = row?.mail_sender == null ? null : MailSender.safeParse(row.mail_sender);
      return {
        version: row?.mail_sender_version ?? 0,
        value: parsed?.success ? parsed.data : DEFAULT_MAIL_SENDER,
      };
    },
    updateMailSender: (baseVersion, value) =>
      writeVersioned(db, tenantId, 'mail_sender_version', baseVersion, {
        mail_sender: JSON.stringify(value),
      }),
    async paywall() {
      const row = await settingsRow(db, tenantId);
      // A stored value this version cannot read fails. Reading it as `none` would start new
      // articles open on a site that closes them, and nobody would see it happen.
      return {
        version: row?.paywall_version ?? 0,
        value: row?.paywall == null ? DEFAULT_PAYWALL : Paywall.parse(row.paywall),
      };
    },
    updatePaywall: (baseVersion, value) =>
      writeVersioned(db, tenantId, 'paywall_version', baseVersion, {
        paywall: JSON.stringify(value),
      }),
  };
}

/**
 * The measurement setting (docs/reference/analytics.md) on the same row. A stored value this version no longer
 * accepts reads as off: a document that fails to parse must never switch a tracker on.
 */
export function analyticsSettingsRepository(
  db: Kysely<Database>,
  tenantId: string
): AnalyticsSettingsRepository {
  return {
    async get() {
      const row = await settingsRow(db, tenantId);
      const parsed =
        row?.analytics == null ? null : StoredAnalyticsSettings.safeParse(row.analytics);
      return {
        version: row?.analytics_version ?? 0,
        value: parsed?.success ? parsed.data : DEFAULT_ANALYTICS,
      };
    },
    update: (baseVersion, value) =>
      writeVersioned(db, tenantId, 'analytics_version', baseVersion, {
        analytics: JSON.stringify(value),
      }),
  };
}

/**
 * The managed-integration setting (docs/reference/integrations.md) on the same row. A stored value
 * this version no longer accepts reads as everything off: a document that fails to parse must
 * never switch an integration on.
 */
export function integrationSettingsRepository(
  db: Kysely<Database>,
  tenantId: string
): IntegrationSettingsRepository {
  return {
    async get() {
      const row = await settingsRow(db, tenantId);
      const parsed =
        row?.integrations == null ? null : IntegrationSettings.safeParse(row.integrations);
      return {
        version: row?.integrations_version ?? 0,
        value: parsed?.success ? parsed.data : DEFAULT_INTEGRATIONS,
      };
    },
    update: (baseVersion, value) =>
      writeVersioned(db, tenantId, 'integrations_version', baseVersion, {
        integrations: JSON.stringify(value),
      }),
  };
}

export function brandAssetsRepository(
  db: Kysely<Database>,
  tenantId: string
): BrandAssetsRepository {
  return {
    async get(kind: BrandKind) {
      // One kind's columns only: the other kind's bytea never leaves the database for this read.
      if (kind === 'logo') {
        const row = await db
          .selectFrom('site_settings')
          .select(['logo_bytes', 'logo_width', 'logo_height', 'logo_version'])
          .where('tenant_id', '=', tenantId)
          .executeTakeFirst();
        const asset: BrandAsset | null = row?.logo_bytes
          ? {
              bytes: row.logo_bytes,
              contentType: 'image/webp',
              width: row.logo_width,
              height: row.logo_height,
              licence: null,
            }
          : null;
        return { version: row?.logo_version ?? 0, asset };
      }
      const row = await db
        .selectFrom('site_settings')
        .select(['font_bytes', 'font_licence', 'font_version'])
        .where('tenant_id', '=', tenantId)
        .executeTakeFirst();
      const asset: BrandAsset | null = row?.font_bytes
        ? {
            bytes: row.font_bytes,
            contentType: 'font/woff2',
            width: null,
            height: null,
            licence: row.font_licence,
          }
        : null;
      return { version: row?.font_version ?? 0, asset };
    },
    async describe(kind) {
      const row = await settingsRow(db, tenantId);
      return kind === 'logo'
        ? {
            version: row?.logo_version ?? 0,
            asset: row?.has_logo
              ? {
                  contentType: 'image/webp',
                  width: row.logo_width,
                  height: row.logo_height,
                  licence: null,
                }
              : null,
          }
        : {
            version: row?.font_version ?? 0,
            asset: row?.has_font
              ? { contentType: 'font/woff2', width: null, height: null, licence: row.font_licence }
              : null,
          };
    },
    replace: (kind, baseVersion, asset) =>
      kind === 'logo'
        ? writeVersioned(db, tenantId, 'logo_version', baseVersion, {
            logo_bytes: asset ? Buffer.from(asset.bytes) : null,
            logo_width: asset?.width ?? null,
            logo_height: asset?.height ?? null,
          })
        : writeVersioned(db, tenantId, 'font_version', baseVersion, {
            font_bytes: asset ? Buffer.from(asset.bytes) : null,
            font_licence: asset?.licence ?? null,
          }),
  };
}
