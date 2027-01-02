// The caption face is the one theme value that adds a property only when chosen: `body` must keep
// every existing stylesheet byte-identical (and so its hash and URL), `mono` adds exactly one line.
// Rejected: asserting through the token grammar below alone, which never renders a mono theme
// because no preset chooses one. That grammar (`theme tokens`) holds the stylesheet complete,
// finite and inside its own properties for the presets and for random valid themes; it stood in
// the block conformance suite until that suite reached its size ceiling.
import { existsSync, readFileSync, statSync } from 'node:fs';
import {
  CARD_HOVERS,
  CARD_STYLES,
  CHROME_ROLES,
  chartColours,
  DEFAULT_THEME,
  FONTS,
  FONT_KEYS,
  hasWeight,
  THEME_PRESETS,
  THEME_RANGES,
  THEME_ROLES,
  Theme,
  contrastRatio,
  focusHalo,
  resolveTheme,
  type CardHover,
  type CardStyle,
  type Palette,
  type ResolvedTheme,
} from '@mycel/core';
import { describe, expect, it } from 'vitest';
import { fontFaces, specimenCss } from './font-files.js';
import {
  CAPTION_MONO,
  PAGE_TRANSITION_RULE,
  preloadFonts,
  STEPS,
  themeCss,
  themeHash,
  withItalicPreload,
} from './tokens.js';

const themes: ResolvedTheme[] = [DEFAULT_THEME, ...Object.values(THEME_PRESETS)];

describe('caption font tokens', () => {
  it('sets no caption face for body, nor for a theme stored before the choice', async () => {
    for (const theme of themes) {
      const body = themeCss({ ...theme, captionFont: 'body' });
      const { captionFont: _, ...stored } = theme;
      const before = themeCss(stored as ResolvedTheme);
      expect(body).not.toContain('--font-caption');
      expect(body).toBe(before);
      expect(await themeHash(body)).toBe(await themeHash(before));
    }
  });

  it('sets the system monospace once, in :root and not per colour scheme, for mono', () => {
    for (const theme of themes) {
      const body = themeCss(theme);
      const mono = themeCss({ ...theme, captionFont: 'mono' });
      const line = `--font-caption: ${CAPTION_MONO};`;
      expect(mono.split(line)).toHaveLength(2);
      expect(mono.indexOf(line)).toBeLessThan(mono.indexOf('@media (prefers-color-scheme: dark)'));
      expect(mono.replace(`  ${line}\n`, '')).toBe(body);
      expect(CAPTION_MONO).toBe('ui-monospace, SFMono-Regular, Menlo, Consolas, monospace');
    }
  });
});

// MY-283: capitals are two tokens the base styles read for headings and buttons; `normal`, and
// a theme stored before the choice, render byte for byte as before.
describe('heading case tokens', () => {
  it('adds the case and its tracking for upper only', async () => {
    for (const theme of themes) {
      const { headingCase: _, ...stored } = theme;
      const normal = themeCss({ ...theme, headingCase: 'normal' });
      expect(normal).not.toContain('--heading-case');
      expect(normal).toBe(themeCss(stored as ResolvedTheme));
      const upper = themeCss({ ...theme, headingCase: 'upper' });
      expect(upper).toContain('--heading-case: uppercase;');
      expect(upper).toContain('--heading-tracking: 0.04em;');
      expect(await themeHash(upper)).not.toBe(await themeHash(normal));
    }
  });
});

// A panel, card or image takes the theme's whole corner; a button or field stops at 12 px, or a
// site with soft cards gets pills for fields. Up to there the stylesheet says nothing about
// controls, so a site keeps its stylesheet, its hash and its URL.
describe('corner tokens', () => {
  it('stops the corner of a control at 12 px, and adds no line up to there', () => {
    const line = '  --radius-control: 0.75rem;\n';
    for (const theme of themes) {
      const at = (radius: number) => themeCss({ ...theme, radius });
      const rest = (css: string) => css.replace(/--radius: [\d.]+rem;/, '--radius: _;');
      for (const [radius, rem] of [
        [0, '0'],
        [4, '0.25'],
        [12, '0.75'],
      ] as const) {
        expect(at(radius)).toContain(`  --radius: ${rem}rem;\n`);
        expect(at(radius)).not.toContain('--radius-control');
        expect(rest(at(radius)), `${radius}: the corner and nothing else`).toBe(rest(at(0)));
      }
      for (const [radius, rem] of [
        [12.5, '0.7813'],
        [16, '1'],
        [24, '1.5'],
      ] as const) {
        const css = at(radius);
        expect(css).toContain(`  --radius: ${rem}rem;\n${line}`);
        expect(css.split('--radius-control')).toHaveLength(2);
        expect(rest(css).replace(line, ''), `${radius}: one line more`).toBe(rest(at(0)));
      }
    }
  });
});

// MY-266: the site's chrome only uses pairs the theme check already measured. Over random valid
// themes, in both palettes, the header and footer are copies of their chosen role pair and the
// header's call to action is the primary pair, inverted on a primary header; its active pair
// stays readable. Random primary and accent pairs, so a pair just above the floor is covered.
describe('chrome tokens', () => {
  const token = (block: string, name: string) =>
    new RegExp(`--chrome-${name}: (#[a-f0-9]{6});`, 'i').exec(block)![1]!;
  const pairOf = (block: string, part: string) => ({
    foreground: token(block, `${part}-fg`),
    background: token(block, `${part}-bg`),
  });

  it('copies the chosen role pairs and inverts the primary action only on a primary header', () => {
    let seed = 266;
    const next = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0);
    const colour = () => '#' + (next() & 0xffffff).toString(16).padStart(6, '0');
    const pick = () => CHROME_ROLES[next() % CHROME_ROLES.length]!;
    const readable = () => {
      for (;;) {
        const pair = { foreground: colour(), background: colour() };
        if (contrastRatio(pair.foreground, pair.background) >= 4.5) return pair;
      }
    };
    let checked = 0;
    // Stop at 300 accepted themes: with the halo (MY-272) far more random themes pass the check,
    // and each one renders a full stylesheet.
    for (let i = 0; i < 3000 && checked < 300; i++) {
      const theme = structuredClone(DEFAULT_THEME);
      for (const mode of ['light', 'dark'] as const) {
        theme.palettes[mode].primary = readable();
        theme.palettes[mode].accent = readable();
      }
      theme.chrome = { header: pick(), footer: pick() };
      // Only what a write accepts: a focus band must also hold on the random backgrounds.
      if (!Theme.safeParse(theme).success) continue;
      const blocks = themeCss(theme).split(':root {').slice(1);
      for (const [index, mode] of (['light', 'dark'] as const).entries()) {
        const p = theme.palettes[mode];
        const block = blocks[index]!;
        const header = pairOf(block, 'header');
        const footer = pairOf(block, 'footer');
        expect(header).toEqual(p[theme.chrome.header]);
        expect(footer).toEqual(p[theme.chrome.footer]);
        // One of the two focus bands, ring or halo, holds on the header and the footer (MY-272).
        for (const pair of [header, footer])
          expect(
            Math.max(
              contrastRatio(p.focus, pair.background),
              contrastRatio(focusHalo(p), pair.background)
            )
          ).toBeGreaterThanOrEqual(3);
        const action = pairOf(block, 'action');
        expect(action).toEqual(
          theme.chrome.header === 'primary'
            ? { foreground: p.primary.background, background: p.primary.foreground }
            : p.primary
        );
        expect(action.background).not.toBe(header.background);
      }
      checked++;
    }
    expect(checked).toBeGreaterThan(100);
  });
});

describe('theme tokens', () => {
  const PROPERTIES = [
    ...THEME_ROLES.flatMap((r) => [`--color-${r}-fg`, `--color-${r}-bg`]),
    '--color-primary-active-fg',
    '--color-primary-active-bg',
    '--color-caption-fg',
    '--color-surface-caption-fg',
    '--color-kicker-fg',
    '--color-surface-kicker-fg',
    '--color-surface-band-bg',
    '--podcast-fg',
    '--podcast-bg',
    ...['form-fg', 'form-bg', 'progress-fg', 'progress-bg', 'progress-fill'].map(
      (part) => `--campaign-${part}`
    ),
    '--color-link',
    '--color-focus',
    '--color-focus-halo',
    '--font-body',
    '--font-heading',
    '--heading-weight',
    ...STEPS.map((n) => (n < 0 ? `--step--${-n}` : `--step-${n}`)),
    '--measure',
    '--radius',
    '--density',
    ...[1, 2, 3, 4].flatMap((k) => ['fg', 'bg', 'bar'].map((t) => `--card-${k}-${t}`)),
    ...['header', 'footer', 'action'].flatMap((part) => [
      `--chrome-${part}-fg`,
      `--chrome-${part}-bg`,
    ]),
    ...['series-1', 'series-2', 'series-3', 'rest', 'accent'].map((slot) => `--chart-${slot}`),
  ];
  it('keeps the text of a panel readable on the band inside it', () => {
    for (const theme of Object.values(THEME_PRESETS)) {
      const css = themeCss(resolveTheme({ ...theme }));
      // The light palette and the dark one, each with its own pair.
      const of = (name: string) =>
        [...css.matchAll(new RegExp(`--color-surface-${name}: (#[a-f0-9]{6});`, 'gi'))].map(
          (m) => m[1]!
        );
      const [text, band] = [of('fg'), of('band-bg')];
      expect(band.length).toBe(text.length);
      band.forEach((b, i) => expect(contrastRatio(text[i]!, b)).toBeGreaterThanOrEqual(4.5));
    }
  });

  // Measured with apca-w3 (not a dependency: its licence), so both caption colours are held to Lc 75.
  it('gives a caption the quietest colour that still reads as small text', () => {
    const caption = (role: 'body' | 'surface', start: string, text: string, background: string) => {
      const theme = structuredClone(DEFAULT_THEME);
      theme.palettes.light[role] = { foreground: text, background };
      if (role === 'body') theme.palettes.light.muted = { foreground: start, background };
      const name = role === 'body' ? 'caption-fg' : 'surface-caption-fg';
      return new RegExp(`--color-${name}: (#[a-f0-9]{6});`, 'i').exec(themeCss(theme))![1];
    };
    // On the page it starts from the muted colour. Lc 80.7, and 79.5 where muted itself stops at
    // 72.6; then three dark pages: Lc -76.7, -77.3 and -76.7, where muted stops at -61.1, -50.3
    // and -73.8 and the caption was -40.4, -35.2 and -48.1 until 2027-01.
    for (const [start, text, page, colour] of [
      ['#55555c', '#1b1b1f', '#ffffff', '#616167'],
      ['#505050', '#111111', '#e5e5e5', '#3e3e3e'],
      ['#b4b4bb', '#f2f2f0', '#16161a', '#cfcfd2'],
      ['#94a3b8', '#e2e8f0', '#0f1b2a', '#c9d2de'],
      ['#c7cad1', '#f4f5f4', '#141312', '#cccfd5'],
    ] as const)
      expect(caption('body', start, text, page), `${start} on ${page}`).toBe(colour);
    // On a surface it starts from the text: Lc 80.2, -78.2 and -77.6. The last text stops at Lc
    // 71.6 itself (4.5:1, which a theme may have), so its caption has that colour and no less.
    for (const [text, surface, colour] of [
      ['#1b1b1f', '#f3f3f0', '#515153'],
      ['#f2f2f0', '#24242a', '#d5d5d4'],
      ['#e2e8f0', '#16263a', '#ced5de'],
      ['#767676', '#ffffff', '#767676'],
    ] as const)
      expect(caption('surface', text, text, surface), `${text} on ${surface}`).toBe(colour);
  });

  it('keeps a caption quieter than the text and at AA, on page and surface, light and dark', () => {
    for (const theme of themes) {
      const palettes = themeCss(theme).split(':root {').slice(1);
      for (const [index, mode] of (['light', 'dark'] as const).entries())
        for (const [name, role] of [
          ['caption-fg', 'body'],
          ['surface-caption-fg', 'surface'],
        ] as const) {
          const { foreground, background } = theme.palettes[mode][role];
          const caption = new RegExp(`--color-${name}: (#[a-f0-9]{6});`).exec(
            palettes[index]!
          )![1]!;
          const ratio = contrastRatio(caption, background);
          expect(ratio, `${mode} ${name}`).toBeGreaterThanOrEqual(4.5);
          expect(ratio, `${mode} ${name}`).toBeLessThan(contrastRatio(foreground, background));
        }
    }
  });

  // Pairs measured with apca-w3 (not a dependency: its licence), so the rule is held to Lc 75.
  it('sets a card heading in the primary colour only where small text reads in it', () => {
    const kicker = (primary: string, background: string, foreground: string) => {
      const theme = structuredClone(DEFAULT_THEME);
      theme.palettes.light.primary.background = primary;
      theme.palettes.light.surface = { foreground, background };
      return /--color-surface-kicker-fg: (#[a-f0-9]{6});/i.exec(themeCss(theme))![1];
    };
    // Lc 82.2, 82.6 and -101.0.
    const reads = [
      ['#1d4ed8', '#ffffff'],
      ['#14532d', '#eef2f7'],
      ['#ffff00', '#1f1d1c'],
    ] as const;
    // Lc 0, 28.4, 55.8, -15.4, 48.2 (7:1 in WCAG) and 70.3.
    const fails = [
      ['#ffff00', '#ffffff'],
      ['#8dd3f6', '#ffffff'],
      ['#ec731d', '#ffffff'],
      ['#1f5f86', '#16263a'],
      ['#000000', '#ec731d'],
      ['#008a3e', '#ffffff'],
    ] as const;
    for (const [primary, background] of reads)
      expect(kicker(primary, background, '#010203'), `${primary} on ${background}`).toBe(primary);
    for (const [primary, background] of fails)
      expect(kicker(primary, background, '#010203'), `${primary} on ${background}`).toBe('#010203');
  });

  it('gives a featured podcast the primary pair only where running text reads on it', () => {
    const panel = ([foreground, background]: readonly [string, string]) => {
      const theme = structuredClone(DEFAULT_THEME);
      theme.palettes.light.primary = { foreground, background };
      theme.palettes.light.surface = { foreground: '#010203', background: '#fdfeff' };
      const css = themeCss(theme);
      return ['fg', 'bg'].map(
        (k) => new RegExp(`--podcast-${k}: (#[a-f0-9]{6});`, 'i').exec(css)![1]
      );
    };
    // White on a dark blue and on Otterdam's green, near black on a pale blue.
    for (const pair of [
      ['#ffffff', '#15243f'],
      ['#ffffff', '#0f5257'],
      ['#000000', '#c9e6f6'],
    ] as const)
      expect(panel(pair)).toEqual(pair);
    // Black on a full orange is 7:1 in WCAG and Lc 48; white on a middle green fails too.
    for (const pair of [
      ['#000000', '#ec731d'],
      ['#ffffff', '#3f9a4c'],
    ] as const)
      expect(panel(pair)).toEqual(['#010203', '#fdfeff']);
  });

  // The grammar of the output: declarations of our own properties with hex colours, plain
  // numbers with a unit, our font names and the @font-face rules of our own files.
  const family = FONT_KEYS.map((k) => FONTS[k].family).join('|');
  const declaration = new RegExp(
    `^--[a-z0-9-]+: (#[0-9a-f]{6}|-?\\d+(\\.\\d+)?(rem|ch)?|'(${family})', (system-ui, -apple-system, 'Segoe UI', sans-serif|Georgia, 'Times New Roman', serif));$`,
    'i'
  );
  // The lines of a card choice: fixed literals that name roles of the palette and set sizes, so no
  // colour of their own and no unchecked contrast.
  const cardLine =
    /^--overview-card-([a-z-]+: (var\(--(color|space|radius)[a-z0-9-]*\)|calc\(1\.75 \* var\(--space-1\)\)|transparent|currentColor|0)( (var\(--space-1\)|0))*|ratio: 16 \/ 9|zoom: 1|hover-line-width: 3px);$/;

  function problems(theme: ResolvedTheme): string[] {
    const css = themeCss(theme);
    const out: string[] = [];
    if (/NaN|Infinity|undefined|e[+-]\d/.test(css)) out.push('non-finite or exponent number');
    for (const p of PROPERTIES) if (!css.includes(`${p}:`)) out.push(`missing ${p}`);
    for (const line of css.split('\n').map((l) => l.trim())) {
      if (!line || line === '}' || line === ':root {' || line === 'color-scheme: light dark;')
        continue;
      if (line === '@media (prefers-color-scheme: dark) {') continue;
      // The page transition rule is a fixed literal, never built from a theme value (MY-269).
      if (PAGE_TRANSITION_RULE.split('\n').some((l) => l.trim() === line)) continue;
      if (line.startsWith("@font-face { font-family: '") && line.includes("src: url('/fonts/"))
        continue;
      if (cardLine.test(line)) continue;
      if (!declaration.test(line)) out.push(`outside the grammar: ${line}`);
    }
    return out;
  }

  it('maps the default theme and every preset completely', () => {
    for (const theme of [DEFAULT_THEME, ...Object.values(THEME_PRESETS)])
      expect(problems(theme as ResolvedTheme)).toEqual([]);
  });

  it('keeps interactive tokens readable even for a pair just above the contrast floor', () => {
    const boundary = structuredClone(DEFAULT_THEME);
    boundary.palettes.light.primary = { foreground: '#767676', background: '#ffffff' };
    for (const theme of [DEFAULT_THEME, ...Object.values(THEME_PRESETS), boundary]) {
      const css = themeCss(theme);
      const palettes = css.split(':root {').slice(1);
      for (const [index, mode] of (['light', 'dark'] as const).entries())
        for (const role of ['primary'] as const) {
          const token = (suffix: string) =>
            new RegExp(`--color-${role}-${suffix}: (#[a-f0-9]{6});`, 'i').exec(
              palettes[index]!
            )![1]!;
          const pair = theme.palettes[mode][role];
          const fg = token('active-fg');
          const bg = token('active-bg');
          expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(4.5);
          // Active feedback is a real colour change, never a foreground/background inversion.
          expect([fg, bg]).not.toEqual([pair.foreground, pair.background]);
          expect([fg, bg]).not.toEqual([pair.background, pair.foreground]);
        }
    }
  });

  // The action row: four card positions take the theme's accent walk round; without one a filled card is
  // primary and a bar accent, as before. The button on a filled card is its pair inverted
  // (action-row.css), so its contrast is the card's.
  it('walks the card accents over four positions', () => {
    const slot = (css: string, k: number, t: string) =>
      new RegExp(`--card-${k}-${t}: (#[a-f0-9]{6});`, 'i').exec(css)![1]!;
    const plain = themeCss(DEFAULT_THEME);
    const { primary, accent } = DEFAULT_THEME.palettes.light;
    for (const k of [1, 2, 3, 4]) {
      expect(slot(plain, k, 'bg')).toBe(primary.background);
      expect(slot(plain, k, 'bar')).toBe(accent.background);
    }
    const walk = [
      { foreground: '#ffffff', background: '#d32f2f' },
      { foreground: '#ffffff', background: '#2e7d32' },
      { foreground: '#1b1b1f', background: '#f2c14e' },
    ];
    const theme = structuredClone(DEFAULT_THEME);
    theme.palettes.light.cardAccents = walk;
    const css = themeCss(theme);
    expect([1, 2, 3, 4].map((k) => slot(css, k, 'bg'))).toEqual(
      [0, 1, 2, 0].map((i) => walk[i]!.background)
    );
    expect([1, 2, 3, 4].map((k) => slot(css, k, 'bar'))).toEqual(
      [0, 1, 2, 0].map((i) => walk[i]!.background)
    );
    expect(problems(theme)).toEqual([]);
  });

  it('keeps active feedback for arbitrary readable colour pairs', () => {
    let seed = 131;
    const colour = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return '#' + (seed & 0xffffff).toString(16).padStart(6, '0');
    };
    let checked = 0;
    for (let i = 0; i < 1500; i++) {
      const foreground = colour(),
        background = colour();
      if (contrastRatio(foreground, background) < 4.5) continue;
      const theme = structuredClone(DEFAULT_THEME);
      theme.palettes.light.primary = { foreground, background };
      const css = themeCss(theme);
      const fg = /--color-primary-active-fg: (#[a-f0-9]{6});/i.exec(css)![1]!;
      const bg = /--color-primary-active-bg: (#[a-f0-9]{6});/i.exec(css)![1]!;
      expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(4.5);
      expect([fg, bg]).not.toEqual([foreground, background]);
      checked++;
    }
    expect(checked).toBeGreaterThan(100);
  });

  it('maps an optional CTA highlight and preserves the separate radius for buttons', () => {
    const theme = structuredClone(DEFAULT_THEME);
    theme.palettes.light.ctaHighlight = { foreground: '#ffffff', background: '#c700bf' };
    theme.buttonShape = 'pill';
    const css = themeCss(theme);
    expect(css).toContain('--button-radius: 999px;');
    expect(css).toContain('--radius: 0.25rem;');
    expect(css).toContain('--cta-highlight-bg: #c700bf;');
    expect(css).toContain(`--cta-highlight-bg: ${theme.palettes.dark.primary.background};`);
    const { buttonShape: _, ...old } = DEFAULT_THEME;
    expect(themeCss(old as ResolvedTheme)).toBe(themeCss(DEFAULT_THEME));
  });

  it('gives the announcement bar the highlight pair, turned around on a header of that colour', () => {
    const pairs = (theme: ResolvedTheme) => {
      const all = (name: string) =>
        [...themeCss(theme).matchAll(new RegExp(`--${name}: (#[0-9a-f]{6});`, 'gi'))].map((m) =>
          m[1]!.toLowerCase()
        );
      const [fg, bg, header] = ['announcement-fg', 'announcement-bg', 'chrome-header-bg'].map(all);
      return ['light', 'dark'].map((_, i) => ({ fg: fg![i], bg: bg![i], header: header![i] }));
    };
    for (const theme of themes)
      for (const role of CHROME_ROLES) {
        const bars = pairs({ ...theme, chrome: { ...theme.chrome, header: role } });
        (['light', 'dark'] as const).forEach((mode, i) => {
          const palette = theme.palettes[mode];
          const highlight = palette.ctaHighlight ?? palette.primary;
          const { fg, bg, header } = bars[i]!;
          // One of the two measured pairs' ways round, and never the header's own background.
          expect([fg, bg].sort()).toEqual(
            [highlight.foreground, highlight.background].map((c) => c.toLowerCase()).sort()
          );
          expect(bg, `${role} ${mode}`).not.toBe(header);
          if (role === 'primary' && !palette.ctaHighlight)
            expect(bg).toBe(highlight.foreground.toLowerCase());
        });
      }
  });

  it('adds an article card choice as fixed lines, and nothing for the surface card at 3:2', () => {
    const { cardStyle: _, cardImage: __, cardHover: ___, ...old } = DEFAULT_THEME;
    const base = themeCss(DEFAULT_THEME);
    expect(themeCss(old as ResolvedTheme)).toBe(base);
    expect(base).not.toContain('--overview-card-');
    const added = (theme: ResolvedTheme) => {
      const before = new Set(base.split('\n'));
      return themeCss(theme)
        .split('\n')
        .filter((line) => !before.has(line))
        .map((line) => line.trim());
    };
    expect(added({ ...DEFAULT_THEME, cardImage: '16:9' })).toEqual([
      '--overview-card-ratio: 16 / 9;',
    ]);
    for (const cardStyle of CARD_STYLES) {
      const lines = added({ ...DEFAULT_THEME, cardStyle });
      expect(lines.length > 0, cardStyle).toBe(cardStyle !== 'surface');
      for (const line of lines) expect(line, cardStyle).toMatch(cardLine);
    }
    // A card on the page's own pair reads its facts in the caption colour made for that pair.
    for (const cardStyle of ['outline', 'plain'] as const)
      expect(added({ ...DEFAULT_THEME, cardStyle })).toContain(
        '--overview-card-meta: var(--color-caption-fg);'
      );
    // A card without a surface marks its title in the primary pair when pointed at (MY-309): a
    // checked pair, not the link colour, which may be the text colour itself.
    expect(added({ ...DEFAULT_THEME, cardStyle: 'plain' })).toEqual(
      expect.arrayContaining([
        '--overview-card-mark-fg: var(--color-primary-fg);',
        '--overview-card-mark-bg: var(--color-primary-bg);',
      ])
    );
    expect(added({ ...DEFAULT_THEME, cardStyle: 'plain' }).join('\n')).not.toContain('color-link');
    // The primary card inverts its own pair when pointed at, the same contrast the other way.
    expect(added({ ...DEFAULT_THEME, cardStyle: 'primary' })).toEqual(
      expect.arrayContaining([
        '--overview-card-hover-fg: var(--color-primary-bg);',
        '--overview-card-hover-bg: var(--color-primary-fg);',
      ])
    );
  });

  // The table of `cardHover`. Read as overview.css reads the lines, each with the value it falls
  // back to there, so an absent line counts too; overview-card-styles.ts holds the browser to the
  // same table.
  it('answers a pointer as the theme chose, per card style', () => {
    const card = (cardStyle: CardStyle, cardHover: CardHover) => {
      const css = themeCss({ ...DEFAULT_THEME, cardStyle, cardHover });
      const lines = css.split('\n').filter((l) => l.includes('--overview-card-'));
      for (const l of lines) expect(l.trim(), `${cardStyle}, ${cardHover}`).toMatch(cardLine);
      const names = lines.map((l) => l.trim().split(':')[0]);
      expect(new Set(names).size, `${cardStyle}, ${cardHover}: one line each`).toBe(names.length);
      const read = (name: string, fallback: string) =>
        (new RegExp(`--overview-card-${name}: ([^;]+);`).exec(css)?.[1] ?? fallback).replace(
          /var\(--color-([a-z-]+)\)/,
          '$1'
        );
      return {
        rest: {
          panel: [read('fg', 'surface-fg'), read('bg', 'surface-bg')],
          facts: read('meta', 'surface-caption-fg'),
          line: ['1px', read('line', 'transparent')],
          mark: ['inherit', 'transparent'],
        },
        pointed: {
          panel: [read('hover-fg', 'primary-fg'), read('hover-bg', 'primary-bg')],
          facts: read('hover-meta', 'currentColor'),
          line: [read('hover-line-width', '1px'), read('hover-line', 'transparent')],
          mark: [read('mark-fg', 'inherit'), read('mark-bg', 'transparent')],
        },
        zoom: read('zoom', '1.05'),
      };
    };
    const none = { line: ['1px', 'transparent'], mark: ['inherit', 'transparent'] };
    for (const cardStyle of CARD_STYLES) {
      const pair = ['primary-fg', 'primary-bg'];
      const other = cardStyle === 'primary' ? pair.toReversed() : pair;
      const { rest, ...fill } = card(cardStyle, 'fill');
      expect(fill, `${cardStyle}, fill`).toEqual({
        pointed:
          cardStyle === 'plain'
            ? { ...none, panel: rest.panel, facts: 'currentColor', mark: pair }
            : { ...none, panel: other, facts: 'currentColor' },
        zoom: '1.05',
      });
      expect(card(cardStyle, 'still')).toEqual({ rest, ...fill, zoom: '1' });
      // A card without a panel already marks its title; the others keep theirs as it is at rest.
      const kept = (change: Partial<typeof rest>) =>
        cardStyle === 'plain'
          ? { rest, ...fill }
          : { rest, pointed: { ...rest, ...change }, zoom: '1.05' };
      const line = cardStyle === 'primary' ? 'primary-fg' : 'primary-bg';
      expect(card(cardStyle, 'line'), `${cardStyle}, line`).toEqual(kept({ line: ['3px', line] }));
      expect(card(cardStyle, 'image'), `${cardStyle}, image`).toEqual(kept({ mark: other }));
    }
    // `fill` is the default, without a line of its own for a card on a surface.
    const base = themeCss(DEFAULT_THEME);
    for (const cardHover of CARD_HOVERS)
      expect(themeCss({ ...DEFAULT_THEME, cardHover }) === base, cardHover).toBe(
        cardHover === 'fill'
      );
  });

  it('loads Source Serif only for the serif pair, and both palettes explicitly', () => {
    expect(themeCss(DEFAULT_THEME)).not.toContain('Mycel Serif');
    const editorial = themeCss(THEME_PRESETS.editorial as ResolvedTheme);
    expect(editorial).toContain("font-family: 'Mycel Serif'");
    expect(editorial).toContain(`--color-link: ${THEME_PRESETS.editorial.palettes.dark.link};`);
  });

  it('declares only the two chosen families, each file of the catalogue on disk', () => {
    for (const heading of FONT_KEYS)
      for (const body of FONT_KEYS) {
        const css = themeCss({ ...DEFAULT_THEME, headingFont: heading, bodyFont: body });
        const declared = new Set(
          [...css.matchAll(/@font-face \{ font-family: '([^']+)'/g)].map((m) => m[1])
        );
        expect(declared).toEqual(new Set([FONTS[heading].family, FONTS[body].family]));
      }
    for (const key of FONT_KEYS)
      for (const face of fontFaces(key))
        expect(existsSync(new URL(`../../../static${face.file}`, import.meta.url)), face.file).toBe(
          true
        );
  });

  // The admin's font picker (MY-261 PR 2) serves the generated stylesheet as a static file.
  it('keeps the font picker stylesheet equal to its generator, a face and a rule per font', () => {
    const file = new URL('../../../static/_admin/font-specimens.css', import.meta.url);
    const css = specimenCss();
    expect(readFileSync(file, 'utf8'), 'regenerate static/_admin/font-specimens.css').toBe(css);
    for (const key of FONT_KEYS) {
      expect(css).toContain(
        `.ui-font-specimen[data-font='${key}'] { font-family: '${FONTS[key].family}'`
      );
      expect(css).toContain(`@font-face { font-family: '${FONTS[key].family}';`);
    }
    expect(css).not.toContain('italic');
  });

  it('preloads the body regular first, then the heading at its weight, and its italic only', () => {
    const theme = { ...DEFAULT_THEME, bodyFont: 'poppins', headingFont: 'vesper-libre' } as const;
    expect(preloadFonts({ ...theme, headingWeight: 700 })).toEqual([
      '/fonts/poppins/poppins-latin-400.woff2',
      '/fonts/vesper-libre/vesper-libre-latin-700.woff2',
    ]);
    expect(preloadFonts({ ...DEFAULT_THEME, headingWeight: 800 })).toEqual([
      '/fonts/inter/inter-latin-roman.woff2',
    ]);
    const page = (fonts: string[], body: string) =>
      `<head>${fonts.map((f) => `<link rel="preload" href="${f}" as="font">`).join('')}</head><body>${body}</body>`;
    const poppins = withItalicPreload(
      page(preloadFonts({ ...theme, headingWeight: 700 }), '<em>x</em>')
    );
    expect(poppins).toContain('href="/fonts/poppins/poppins-latin-400-italic.woff2"');
    expect(poppins).not.toContain('vesper-libre-latin-400');
    const quicksand = page(preloadFonts({ ...DEFAULT_THEME, bodyFont: 'quicksand' }), '<em>x</em>');
    expect(withItalicPreload(quicksand)).toBe(quicksand);
  });

  // On a slow phone the default font is most of what stands before the largest element: the whole
  // Inter with every stylistic alternate (159 KB) held a full article at 0.98, and the weights
  // below 400 that no theme can choose (17 KB) at 0.99. A new Inter version built without the
  // recipe in docs/reference/fonts.md turns this red.
  it('keeps the default font light: every first visit downloads it', () => {
    const bytes = (style: string) =>
      statSync(new URL(`../../../static/fonts/inter/inter-latin-${style}.woff2`, import.meta.url))
        .size;
    expect(bytes('roman')).toBeLessThan(57_000);
    expect(bytes('italic')).toBeLessThan(40_000);
  });

  it('stays inside the grammar for random valid themes', () => {
    // A seeded generator: reproducible, and every value inside the validated ranges.
    let seed = 42;
    const random = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
    const between = (min: number, max: number) => min + random() * (max - min);
    for (let i = 0; i < 200; i += 1) {
      const theme: ResolvedTheme = {
        ...DEFAULT_THEME,
        headingFont: FONT_KEYS[Math.floor(random() * FONT_KEYS.length)]!,
        bodyFont: FONT_KEYS[Math.floor(random() * FONT_KEYS.length)]!,
        baseSize: between(THEME_RANGES.baseSize.min, THEME_RANGES.baseSize.max),
        scaleRatio: between(THEME_RANGES.scaleRatio.min, THEME_RANGES.scaleRatio.max),
        measure: between(THEME_RANGES.measure.min, THEME_RANGES.measure.max),
        radius: between(THEME_RANGES.radius.min, THEME_RANGES.radius.max),
        density: between(THEME_RANGES.density.min, THEME_RANGES.density.max),
        headingWeight: ([400, 500, 600, 700, 800] as const)[Math.floor(random() * 5)]!,
      };
      // A static heading font only has some weights; the write refuses the rest.
      if (!hasWeight(theme.headingFont, theme.headingWeight)) theme.headingWeight = 700;
      // The same values a write would accept (contrast is unchanged from the default).
      expect(Theme.safeParse(theme).success).toBe(true);
      expect(problems(theme)).toEqual([]);
    }
  });
});

// MY-324 PR C: the chart colours are those the theme check measured, chosen or derived, per mode.
describe('chart tokens', () => {
  const slot = (block: string, name: string) =>
    new RegExp(`--chart-${name}: (#[0-9a-f]{6});`).exec(block)?.[1];

  it('writes the checked chart colours of each palette into its own block', () => {
    for (const theme of themes) {
      const [light, dark] = themeCss(theme).split('@media (prefers-color-scheme: dark)');
      for (const [mode, block] of [
        ['light', light!],
        ['dark', dark!],
      ] as const) {
        const colours = chartColours(theme.palettes[mode]);
        expect(slot(block, 'series-1')).toBe(colours.series1);
        expect(slot(block, 'series-2')).toBe(colours.series2);
        expect(slot(block, 'series-3')).toBe(colours.series3);
        expect(slot(block, 'rest')).toBe(colours.rest);
        expect(slot(block, 'accent')).toBe(colours.accent);
      }
    }
  });

  it('takes a chosen colour in its own mode and leaves the other mode derived', () => {
    const chosen = structuredClone(DEFAULT_THEME);
    chosen.palettes.light.chart = { series1: '#0f766e' };
    const [light, dark] = themeCss(chosen).split('@media (prefers-color-scheme: dark)');
    expect(slot(light!, 'series-1')).toBe('#0f766e');
    expect(slot(dark!, 'series-1')).toBe(chartColours(DEFAULT_THEME.palettes.dark).series1);
    expect(themeCss(chosen)).not.toBe(themeCss(DEFAULT_THEME));
  });
});

describe('page transitions (MY-269)', () => {
  it('turns cross-document transitions on by default, inside the reduced-motion query', () => {
    for (const theme of themes) {
      const css = themeCss(theme);
      expect(css.split(PAGE_TRANSITION_RULE)).toHaveLength(2);
      expect(PAGE_TRANSITION_RULE).toMatch(
        /^@media \(prefers-reduced-motion: no-preference\) \{\s*@view-transition \{\s*navigation: auto;/
      );
      // A theme stored before the choice reads as on.
      const { pageTransitions: _, ...stored } = theme;
      expect(themeCss(stored as ResolvedTheme)).toBe(css);
    }
  });

  it('leaves the rule out entirely when a site switched them off', () => {
    for (const theme of themes) {
      const off = themeCss({ ...theme, pageTransitions: 'off' });
      expect(off).not.toContain('view-transition');
      expect(off).toBe(themeCss(theme).replace(`${PAGE_TRANSITION_RULE}\n`, ''));
    }
  });
});

// A heading colour and a pair for one panel. What overview.css, headings.css and
// page-split.css make of these lines is measured in a browser (e2e/lib/overview/brand-colours.ts).
describe('heading colour and panel pairs', () => {
  const NAVY = { foreground: '#ffffff', background: '#10233f' };
  const withPalettes = (
    light: Partial<Palette>,
    dark: Partial<Palette> = {},
    rest: Partial<ResolvedTheme> = {}
  ): ResolvedTheme => ({
    ...DEFAULT_THEME,
    ...rest,
    palettes: {
      light: { ...DEFAULT_THEME.palettes.light, ...light },
      dark: { ...DEFAULT_THEME.palettes.dark, ...dark },
    },
  });
  /** The lines a theme adds to the same theme without the new fields, and that it drops none. */
  const added = (theme: ResolvedTheme, base: ResolvedTheme = DEFAULT_THEME) => {
    const lines = themeCss(theme).split('\n');
    let at = 0;
    const before = themeCss(base).split('\n');
    const extra = lines.filter((l) => (l === before[at] ? (at++, false) : true));
    expect(at, 'every line of before, in order').toBe(before.length);
    return extra.map((l) => l.trim());
  };

  it('leaves the stylesheet of a theme without them as it was', () => {
    for (const theme of themes)
      expect(themeCss(theme)).not.toMatch(
        /--color-heading|--lead-story|--split-header|overview-card-(hover-)?title|\.overview/
      );
  });

  it('names the heading colour in both modes, and on a card only where the card keeps its panel', () => {
    expect(added(withPalettes({ heading: '#1f4f8f' }, { heading: '#9cc3f5' }))).toEqual([
      '--color-heading: #1f4f8f;',
      '--overview-card-title: var(--color-heading);',
      '--color-heading: #9cc3f5;',
    ]);
    // The mode without one takes the other's away instead of inheriting it.
    expect(added(withPalettes({ heading: '#1f4f8f' }))).toContain('--color-heading: initial;');
    for (const cardStyle of CARD_STYLES)
      for (const cardHover of CARD_HOVERS) {
        const css = themeCss(withPalettes({ heading: '#1f4f8f' }, {}, { cardStyle, cardHover }));
        const label = `${cardStyle}, ${cardHover}`;
        expect(css.includes('--overview-card-title:'), label).toBe(cardStyle !== 'primary');
        expect(css.includes('--overview-card-hover-title:'), label).toBe(
          cardStyle !== 'primary' && (cardHover === 'line' || cardHover === 'image')
        );
      }
  });

  it('gives the split header its own pair, and turns a button round that would vanish in it', () => {
    expect(added(withPalettes({ splitHeader: NAVY }))).toEqual([
      '--split-header-fg: #ffffff;',
      '--split-header-bg: #10233f;',
      '--split-header-action-fg: initial;',
      '--split-header-action-bg: initial;',
      ...['fg', 'bg', 'action-fg', 'action-bg'].map((name) => `--split-header-${name}: initial;`),
    ]);
    const { primary } = DEFAULT_THEME.palettes.light;
    expect(added(withPalettes({ splitHeader: primary }))).toEqual(
      expect.arrayContaining([
        `--split-header-action-fg: ${primary.background};`,
        `--split-header-action-bg: ${primary.foreground};`,
      ])
    );
  });

  it('sets the lead story apart in the modes that have a pair, whatever style the cards have', () => {
    const rule = '.overview-opening .overview-item:first-child {';
    const query = (theme: ResolvedTheme) => {
      const lines = themeCss(theme).split('\n');
      return lines[lines.indexOf(rule) - 1];
    };
    expect(query(withPalettes({ leadStory: NAVY }))).toBe(
      '@media not (prefers-color-scheme: dark) {'
    );
    expect(query(withPalettes({}, { leadStory: NAVY }))).toBe(
      '@media (prefers-color-scheme: dark) {'
    );
    expect(query(withPalettes({ leadStory: NAVY }, { leadStory: NAVY }))).toBe('}');
    for (const cardStyle of CARD_STYLES)
      for (const cardHover of CARD_HOVERS) {
        const css = themeCss(withPalettes({ leadStory: NAVY }, {}, { cardStyle, cardHover }));
        const [root, lead] = css.split(rule) as [string, string];
        const block = lead.slice(0, lead.indexOf('}'));
        const names = [...block.matchAll(/(--overview-card-[a-z-]+):/g)].map((m) => m[1]!);
        expect(new Set(names).size, 'one line each').toBe(names.length);
        // Nothing of the site's other cards reaches the story: each of their lines is answered,
        // but for the image's shape and its zoom, which every card of a site shares.
        const others = [...root.matchAll(/(--overview-card-[a-z-]+):/g)].map((m) => m[1]!);
        expect(names, `${cardStyle}, ${cardHover}`).toEqual(
          expect.arrayContaining(
            others.filter((n) => !['--overview-card-ratio', '--overview-card-zoom'].includes(n))
          )
        );
        expect(block).toContain('--overview-card-bg: var(--lead-story-bg);');
      }
    // Its facts and its kicker are as readable on it as on any card.
    const css = themeCss(withPalettes({ leadStory: NAVY }));
    for (const name of ['meta', 'kicker']) {
      const colour = new RegExp(`--lead-story-${name}: (#[0-9a-f]{6});`).exec(css)![1]!;
      expect(contrastRatio(colour, NAVY.background), name).toBeGreaterThanOrEqual(4.5);
    }
  });
});
