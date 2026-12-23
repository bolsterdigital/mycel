// A site's house style as the image editor takes it: a `draft-1` brand profile per
// colour mode, plus where the editor's assets are. Built from the same reads the admin and an agent have
// (`site.theme.get`, `site.brand.get`, `site.font.list`); the site comes from the principal,
// never from the request.
//
// The reads are transactions of their own, so a theme saved in between could pair the old colours
// with the new logo. The marks (theme version, logo version, the fonts' hashes) are read again
// after the assets and a difference starts over, a few times at most.
//
// A site's own uploaded font never goes into an image: its licence row confirms self-hosting on
// named domains and nothing about pictures that leave the site. The profile names the theme's
// catalogue font instead, as the share card does (core `site-fonts.ts`), and `ownFonts` says so,
// so that the page asks the editor first. Rejected: replacing the font without a word, and
// refusing every site with its own font, which can make a share card today.
import { createHash } from 'node:crypto';
import type { Runtime } from '@mycel/api/compose';
import {
  FONTS,
  useCases,
  type FontKey,
  type Principal,
  type ResolvedTheme,
  type SiteFont,
  type SiteFontRole,
  type ThemeMode,
} from '@mycel/core';
import type { DraftBrandProfile } from 'dreamkit-image-editor/profile';
import { fontFaces, romanFile } from '#lib/theme/font-files.js';

/** The body text's weight: a theme has none of its own, and every catalogue font has this one. */
const BODY_WEIGHT = 400;
const ATTEMPTS = 3;

/** The part of a theme an image is made with. */
type ImageTheme = Pick<ResolvedTheme, 'palettes' | 'headingFont' | 'headingWeight' | 'bodyFont'>;

export interface HouseStyleSources {
  theme(): Promise<{ version: number; value: ImageTheme }>;
  logo(): Promise<{ version: number; bytes: Uint8Array | null }>;
  logoVersion(): Promise<number>;
  fonts(): Promise<readonly SiteFont[]>;
}

export interface HouseStyle {
  /** Changes with everything the style is made of; an open design keeps the one it started with. */
  key: string;
  /** False for a site that still has the default theme. */
  chosen: boolean;
  /** Light and dark, in that order. */
  profiles: [DraftBrandProfile, ...DraftBrandProfile[]];
  /** The file and CSS weight of each `key:weight` the profiles name. */
  fonts: Record<string, { url: string; weight: string }>;
  /** Null without a logo. */
  logo: string | null;
  /** The site's own fonts that may not go into an image, and the family that stands in. */
  ownFonts: { role: SiteFontRole; family: string; instead: string }[];
}

const sha256 = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex');
const marks = (theme: number, logo: number, fonts: readonly SiteFont[]) =>
  JSON.stringify([
    theme,
    logo,
    fonts.map((f) => [f.role, f.family, f.faces.map((x) => x.sha256).sort()]),
  ]);
/** A slug may hold double or trailing hyphens; a profile id may not. */
const identifier = (slug: string) => slug.split('-').filter(Boolean).join('-');

/** The style of one site, or null when it kept changing while it was read. */
export async function houseStyle(
  slug: string,
  names: Record<ThemeMode, string>,
  read: HouseStyleSources
): Promise<HouseStyle | null> {
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const [theme, logo, fonts] = await Promise.all([read.theme(), read.logo(), read.fonts()]);
    const before = marks(theme.version, logo.version, fonts);
    const [again, logoAgain, fontsAgain] = await Promise.all([
      read.theme(),
      read.logoVersion(),
      read.fonts(),
    ]);
    if (before !== marks(again.version, logoAgain, fontsAgain)) continue;
    return styleOf(slug, names, theme, logo, fonts, sha256(before).slice(0, 16));
  }
  return null;
}

function styleOf(
  slug: string,
  names: Record<ThemeMode, string>,
  theme: { version: number; value: ImageTheme },
  logo: { version: number; bytes: Uint8Array | null },
  uploaded: readonly SiteFont[],
  key: string
): HouseStyle {
  const { value } = theme;
  const fonts: HouseStyle['fonts'] = {};
  const face = (font: FontKey, weight: number) => {
    const url = romanFile(font, weight);
    fonts[`${font}:${weight}`] = {
      url,
      weight: fontFaces(font).find((f) => f.file === url)!.weight,
    };
    return {
      family: FONTS[font].family,
      weight,
      face: { kind: 'catalog' as const, key: font },
    };
  };
  const typography = {
    heading: face(value.headingFont, value.headingWeight),
    body: face(value.bodyFont, BODY_WEIGHT),
  };
  const pair = ({ background, foreground }: { background: string; foreground: string }) => ({
    background,
    foreground,
  });
  const profile = (mode: ThemeMode): DraftBrandProfile => ({
    schema: 'dreamkit.brand-profile/draft-1',
    profileId: `${identifier(slug)}-${mode}`,
    // Positive by contract, while a site without a theme of its own is at version 0.
    revision: theme.version + 1,
    name: names[mode],
    colors: {
      primary: pair(value.palettes[mode].primary),
      secondary: pair(value.palettes[mode].accent),
    },
    typography,
    ...(logo.bytes && { logo: { id: `logo-${logo.version}`, sha256: sha256(logo.bytes) } }),
  });
  return {
    key,
    chosen: theme.version > 0,
    profiles: [profile('light'), profile('dark')],
    fonts,
    logo: logo.bytes ? `/admin/${slug}/preview/_brand/logo/${logo.version}.webp` : null,
    ownFonts: uploaded.map(({ role, family }) => ({
      role,
      family,
      instead: FONTS[role === 'heading' ? value.headingFont : value.bodyFont].family,
    })),
  };
}

/** The reads of the site `principal` belongs to. */
export function houseStyleSources(
  { invoker, uow }: Pick<Runtime, 'invoker' | 'uow'>,
  principal: Principal
): HouseStyleSources {
  return {
    theme: () => invoker.run(useCases.getSiteTheme, principal, {}),
    // The use case gives the metadata only; the preview's logo route reads the bytes the same way.
    logo: async () => {
      const { version, asset } = await uow.run(principal, (ctx) => ctx.brandAssets.get('logo'));
      return { version, bytes: asset?.bytes ?? null };
    },
    logoVersion: async () =>
      (await invoker.run(useCases.getBrandAsset, principal, { kind: 'logo' })).version,
    fonts: async () => (await invoker.run(useCases.listSiteFonts, principal, {})).fonts,
  };
}
