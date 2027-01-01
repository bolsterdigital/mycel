// The theme module's ports: versioned site settings (theme, chrome, general, images) and brand assets, both
// tenant-owned rows under RLS, plus the processor that turns uploaded bytes into a brand asset.
// Here, like every module, so `TransactionContext` grows in one file per module. Rejected:
// augmenting it from the service files, which hid a port among use cases.

import type { z } from 'zod';
import type { BrandAsset, BrandKind } from './assets.js';
import type { Theme } from './contrast.js';
import type { SiteRetention, SiteRetentionInput } from '../ops/retention.js';
import type { MailSender } from '../mailing/domain/sender.js';
import type { Paywall } from '../content/paywall/model.js';
import type { SiteChrome, SiteGeneral, SiteImages } from './settings.js';
import type { SiteFont, SiteFontFamilyInput, SiteFontRole, SiteFontStyle } from './site-fonts.js';

export interface SiteSettingsRepository {
  theme(): Promise<{ version: number; value: z.output<typeof Theme> }>;
  chrome(): Promise<{ version: number; value: SiteChrome }>;
  updateTheme(baseVersion: number, value: z.output<typeof Theme>): Promise<number | null>;
  updateChrome(baseVersion: number, value: SiteChrome): Promise<number | null>;
  general(): Promise<{ version: number; value: SiteGeneral }>;
  updateGeneral(baseVersion: number, value: SiteGeneral): Promise<number | null>;
  images(): Promise<{ version: number; value: SiteImages }>;
  updateImages(baseVersion: number, value: SiteImages): Promise<number | null>;
  retention(): Promise<{ version: number; value: SiteRetention }>;
  updateRetention(baseVersion: number, value: SiteRetentionInput): Promise<number | null>;
  /** Who the site's newsletters are from (`mailing/domain/sender.ts`). */
  mailSender(): Promise<{ version: number; value: MailSender }>;
  updateMailSender(baseVersion: number, value: MailSender): Promise<number | null>;
  /** How the site asks readers to sign up or pay (`content/paywall/model.ts`). */
  paywall(): Promise<{ version: number; value: Paywall }>;
  updatePaywall(baseVersion: number, value: Paywall): Promise<number | null>;
}

export interface BrandProcessor {
  logo(bytes: Uint8Array, contentType: string): Promise<BrandAsset>;
  font(bytes: Uint8Array): Promise<void>;
  /**
   * A square, opaque PNG of `size` pixels: the logo derivative centred on `background` (a CSS
   * colour), for the touch icon and the web app manifest.
   */
  icon(logo: Uint8Array, size: number, background: string): Promise<Uint8Array>;
}
/** One face to store, already parsed and with its bytes checked by the caller. */
export interface SiteFontFaceWrite {
  family: SiteFontFamilyInput;
  weight: number;
  style: SiteFontStyle;
  bytes: Uint8Array;
  /** Hex sha256 of `bytes`. */
  sha256: string;
  /** Replace the role's family and every face it had; without it, a different name is refused. */
  replaceFamily: boolean;
  /** When the licence was confirmed: the moment of this upload. */
  now: Date;
}
/**
 * A site's uploaded fonts in the tenant context. Both writers use the same two writes: the
 * platform's command (`mycel fonts`) and the use cases a hoster's key may call (`site-fonts.ts`).
 */
export interface SiteFontsRepository {
  list(): Promise<SiteFont[]>;
  /**
   * Add or replace one face with its family and licence. Holds the role against a second writer
   * and applies `checkSiteFontFace` to what is stored at that moment, so two uploads cannot
   * together pass the bounds.
   */
  put(face: SiteFontFaceWrite): Promise<SiteFont>;
  /**
   * Remove one face, or the whole family when `face` is null; removing the last face removes the
   * family. False when there was nothing to remove.
   */
  remove(
    role: SiteFontRole,
    face: { weight: number; style: SiteFontStyle } | null
  ): Promise<boolean>;
  /** One face's bytes, by role, weight and style; null when the site has no such face. */
  face(
    role: SiteFontRole,
    weight: number,
    style: SiteFontStyle
  ): Promise<{ bytes: Uint8Array; sha256: string } | null>;
}
export interface BrandAssetsRepository {
  get(kind: BrandKind): Promise<{ version: number; asset: BrandAsset | null }>;
  /** `get` without the file itself, which every page asks for and none of them needs. */
  describe(kind: BrandKind): Promise<{ version: number; asset: Omit<BrandAsset, 'bytes'> | null }>;
  replace(kind: BrandKind, baseVersion: number, asset: BrandAsset | null): Promise<number | null>;
}

declare module '../ports.js' {
  interface TransactionContext {
    siteSettings: SiteSettingsRepository;
    brandAssets: BrandAssetsRepository;
    brandProcessor: BrandProcessor;
    siteFonts: SiteFontsRepository;
  }
}
