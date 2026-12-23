// The house style an image is made in, over injected reads: what a profile holds, that a theme
// saved between two reads never mixes with the older one, and that a role with a font of the site's
// own names that file. That the reads stay in the operator's site, and that the
// package draws these profiles, is shown in a browser (e2e/lib/media/image-editor.ts).
import { createHash } from 'node:crypto';
import { DEFAULT_THEME, THEME_PRESETS, FONT_KEYS, FONTS, type SiteFont } from '@mycel/core';
import { describe, expect, it } from 'vitest';
import { houseStyle, type HouseStyleSources } from './house-style.js';

const NAMES = { light: 'Licht', dark: 'Donker' };
const LOGO = new Uint8Array([1, 2, 3]);
const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const sources = (over: Partial<HouseStyleSources> = {}): HouseStyleSources => ({
  theme: async () => ({ version: 3, value: DEFAULT_THEME }),
  logo: async () => ({ version: 12, bytes: LOGO }),
  logoVersion: async () => 12,
  fonts: async () => [],
  ...over,
});
const gottak: SiteFont = {
  role: 'heading',
  family: 'Gottak',
  category: 'sans',
  licence: {
    holder: 'Site',
    source: 'Foundry',
    domains: ['example.org'],
    confirmedAt: '2026-12-01T00:00:00.000Z',
  },
  updatedAt: '2026-12-01T00:00:00.000Z',
  faces: [{ weight: 700, style: 'normal', sha256: 'a'.repeat(64), bytes: 10 }],
};

describe('houseStyle', () => {
  it('takes the primary and accent pair of each mode, the fonts and the logo', async () => {
    const style = (await houseStyle('site', NAMES, sources()))!;
    const { palettes, headingFont, headingWeight, bodyFont } = DEFAULT_THEME;
    expect(style.profiles.map((p) => [p.profileId, p.name, p.revision])).toEqual([
      ['site-light', 'Licht', 4],
      ['site-dark', 'Donker', 4],
    ]);
    for (const [i, mode] of (['light', 'dark'] as const).entries())
      expect(style.profiles[i]!.colors).toEqual({
        primary: palettes[mode].primary,
        secondary: palettes[mode].accent,
      });
    expect(style.profiles[0].typography.heading).toEqual({
      family: FONTS[headingFont].family,
      weight: headingWeight,
      face: { kind: 'catalog', key: headingFont },
    });
    expect(style.profiles[0].logo).toEqual({ id: 'logo-12', sha256: sha(LOGO) });
    expect(style.logo).toBe('/admin/site/preview/_brand/logo/12.webp');
    expect(Object.keys(style.fonts).sort()).toEqual(
      [...new Set([`${headingFont}:${headingWeight}`, `${bodyFont}:400`])].sort()
    );
    expect(style).toMatchObject({ chosen: true, ownFont: false });
  });

  it.each(FONT_KEYS)('names a file of its own for %s in both roles', async (key) => {
    const value = {
      ...DEFAULT_THEME,
      headingFont: key,
      bodyFont: key,
      headingWeight: 700 as const,
    };
    const style = (await houseStyle(
      's',
      NAMES,
      sources({ theme: async () => ({ version: 1, value }) })
    ))!;
    for (const weight of [400, 700])
      expect(style.fonts[`${key}:${weight}`]).toMatchObject({
        url: expect.stringMatching(/^\/fonts\/.+\.woff2$/),
        weight: expect.stringMatching(/^\d00( \d00)?$/),
      });
  });

  it('says that a site has no style or logo of its own', async () => {
    const style = (await houseStyle(
      'a--b-',
      NAMES,
      sources({
        theme: async () => ({ version: 0, value: DEFAULT_THEME }),
        logo: async () => ({ version: 0, bytes: null }),
        logoVersion: async () => 0,
      })
    ))!;
    expect(style).toMatchObject({ chosen: false, logo: null });
    expect(style.profiles[0]).toMatchObject({ profileId: 'a-b-light', revision: 1 });
    expect(style.profiles[0]).not.toHaveProperty('logo');
  });

  it('starts over when the theme changes while it reads, and never mixes two', async () => {
    const [before, after] = [DEFAULT_THEME, Object.values(THEME_PRESETS).at(-1)!];
    let reads = 0;
    const theme = async () =>
      reads++ === 0 ? { version: 1, value: before } : { version: 2, value: after };
    const style = (await houseStyle('site', NAMES, sources({ theme })))!;
    expect(style.profiles[0].revision).toBe(3);
    expect(style.profiles[0].colors.primary).toEqual(after.palettes.light.primary);
  });

  it('gives up on a style that keeps changing', async () => {
    let version = 0;
    const theme = async () => ({ version: ++version, value: DEFAULT_THEME });
    expect(await houseStyle('site', NAMES, sources({ theme }))).toBeNull();
    let logo = 0;
    expect(
      await houseStyle('site', NAMES, sources({ logoVersion: async () => ++logo }))
    ).toBeNull();
  });

  it('draws a role in the own font of the site, in the cut nearest to the theme weight', async () => {
    const [light, bold] = ['b'.repeat(64), 'a'.repeat(64)];
    const faces = [{ ...gottak.faces[0]!, weight: 300, sha256: light }, ...gottak.faces];
    const own = async () => [{ ...gottak, faces }];
    const style = (await houseStyle('site', NAMES, sources({ fonts: own })))!;
    const { headingWeight, bodyFont } = DEFAULT_THEME;
    const id = `heading-700-normal-${bold.slice(0, 16)}`;
    for (const { typography } of style.profiles) {
      expect(typography.heading).toEqual({
        family: 'Gottak',
        weight: headingWeight,
        face: { kind: 'asset', asset: { id, sha256: bold } },
      });
      expect(typography.body.face).toEqual({ kind: 'catalog', key: bodyFont });
    }
    expect(style.fonts[id]).toEqual({
      url: `/admin/site/preview/_font/${id}.woff2`,
      weight: '700',
    });
    expect(style.ownFont).toBe(true);
    expect(style.key).not.toBe((await houseStyle('site', NAMES, sources()))!.key);
  });

  it('keeps the catalogue font for a family without a roman face', async () => {
    const faces = [{ ...gottak.faces[0]!, style: 'italic' as const }];
    const own = async () => [{ ...gottak, faces }];
    const style = (await houseStyle('site', NAMES, sources({ fonts: own })))!;
    expect(style.profiles[0].typography.heading.face.kind).toBe('catalog');
    expect(style.ownFont).toBe(false);
  });
});
