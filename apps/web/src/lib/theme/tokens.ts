// A theme's values as CSS custom properties (ADR 013 rule 1, brief #8c § 3): the one place a
// `ResolvedTheme` becomes CSS. `base.css` reads only these properties, so a tenant's theme changes
// the look without a line of tenant CSS. Every number is formatted here from a validated range and
// every colour is a validated `#RRGGBB`, so the output has a closed grammar the conformance suite
// checks over random themes.
//
// Served as a stylesheet route with the content hash in its path (`/_theme/<hash>.css`,
// immutable), not as `<style nonce>`: components have no nonce, and a stylesheet is cacheable
// across pages. Both palettes are explicit (light in `:root`, dark under `prefers-color-scheme`),
// never derived. The `@font-face` rules are here too, because the fonts are theme values and a
// site must not load a family it did not choose (`font-files.ts`).
//
// Rejected: component-local CSS and unchecked hover arithmetic. Interaction pairs keep the
// original polarity and are checked along the entire sRGB transition before becoming tokens.

import {
  campaignColours,
  captionForeground,
  chartColours,
  contrastRatio,
  focusHalo,
  FONT_KEYS,
  bandBackground,
  kickerForeground,
  luminance,
  preloadFace,
  readingPair,
  siteFontFile,
  THEME_MODES,
  THEME_ROLES,
  type CardHover,
  type CardStyle,
  type FontCategory,
  type Palette,
  type ResolvedTheme,
  type SiteFontFace,
  type SiteFontRole,
  type ThemeMode,
  mixColours,
} from '@mycel/core';
import {
  faceRule,
  fontFaces,
  fontStack,
  italicFile,
  romanFile,
  siteFaceRule,
  siteFontStack,
} from './font-files.js';

/**
 * A site's uploaded fonts per role (MY-302, ADR 013 amendment of 2026-11-26). A role listed here
 * replaces the theme's catalogue font for that role: its faces are declared, the catalogue font's
 * are not (unless the other role still uses it), so a page never fetches a family it does not
 * show. The catalogue choice stays the face of mail and the share card.
 */
export type UploadedFonts = Partial<
  Record<SiteFontRole, { category: FontCategory; faces: readonly SiteFontFace[] }>
>;
const NO_UPLOADS: UploadedFonts = Object.freeze({});
/** Only a role with at least one face counts; an empty family declares nothing. */
const uploaded = (fonts: UploadedFonts, role: SiteFontRole) =>
  fonts[role]?.faces.length ? fonts[role] : undefined;

/**
 * The system's monospace for captions (`captionFont: 'mono'`): no file to load, so no preload or
 * `@font-face`. Only a theme that chooses it sets `--font-caption`; without it `media-blocks.css`
 * inherits the body face and the stylesheet stays byte for byte what it was.
 */
export const CAPTION_MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

/**
 * The roundest corner of a field or button, in px, as in the roundest preset. A panel or card may
 * be rounder; a field of 44 px high would turn into a pill. Only a theme above it sets
 * `--radius-control`: the CSS falls back on `--radius`, so any other site keeps its stylesheet
 * byte for byte. Rejected: a second number in the theme; how a control relates to its panel is a
 * rule of the design, not a taste per site.
 */
const CONTROL_RADIUS_MAX = 12;

/**
 * The roman files the first paint needs: the body's regular first, then the heading's at its
 * weight (one file when both are the same). `withItalicPreload` relies on that order. An uploaded
 * font's face is a path below the site instead (`SITE_FONT_PREFIX`), never a catalogue file.
 */
export function preloadFonts(
  theme: Pick<ResolvedTheme, 'headingFont' | 'bodyFont' | 'headingWeight'>,
  fonts: UploadedFonts = NO_UPLOADS
): string[] {
  const file = (role: SiteFontRole, key: ResolvedTheme['bodyFont'], weight: number) => {
    const font = uploaded(fonts, role);
    if (!font) return [romanFile(key, weight)];
    const face = preloadFace(font.faces, weight);
    return face ? [`${SITE_FONT_PREFIX}${siteFontFile(role, face)}`] : [];
  };
  return [
    ...new Set([
      ...file('body', theme.bodyFont, 400),
      ...file('heading', theme.headingFont, theme.headingWeight),
    ]),
  ];
}

/**
 * Where an uploaded face lives below the site. A preload of one is this path, which the layout
 * puts under the public site or the preview (`siteFontHref`); a catalogue file is absolute and the
 * same on every host.
 */
export const SITE_FONT_PREFIX = '/_font/';
export const siteFontHref = (preload: string, base: string): string =>
  preload.startsWith(SITE_FONT_PREFIX) ? `${base}${preload}` : preload;

// Elements a browser renders italic by default; no stylesheet here sets `font-style` itself.
const ITALIC_ELEMENT = /<(?:em|i|cite|dfn|var|address)[\s>]/;
// The first font preload of any origin: an uploaded body font (MY-302) comes first and has no
// catalogue italic, so a page with one gets none from here.
const FIRST_FONT_PRELOAD = /<link rel="preload" href="([^"]+)" as="font"[^>]*>/;
/** Each catalogue font's regular body file to its italic, for the fonts that have one. */
const ITALIC_OF = new Map(
  FONT_KEYS.flatMap((key) => {
    const italic = italicFile(key);
    return italic ? [[romanFile(key, 400), italic] as const] : [];
  })
);

/**
 * The body font's italic face as a low-priority preload, after its roman one, on a rendered page
 * whose body uses italic text. Discovered during layout instead, the font is fetched at the
 * highest priority, which Lighthouse counts as render-blocking although `font-display: swap` lets
 * text paint before it arrives: up to 116 KB on the first paint's critical path. Low priority
 * keeps it off that path and out of the LCP image's way. Pages without italic text never fetch it,
 * and neither does a body font without an italic. Only the body face: headings and pull quotes
 * are plain text and never italic. The first font preload is the body's (`preloadFonts`).
 * Rejected: preloading the italic face on every page (wasted bytes on most of them), and listing
 * the italic-emitting components (a new one would silently bring the cost back).
 */
export function withItalicPreload(html: string): string {
  const roman = FIRST_FONT_PRELOAD.exec(html);
  const file = roman && ITALIC_OF.get(roman[1]!);
  if (!roman || !file) return html;
  const body = html.indexOf('<body');
  if (body < 0 || !ITALIC_ELEMENT.test(html.slice(body))) return html;
  const italic = `<link rel="preload" href="${file}" as="font" type="font/woff2" crossorigin="anonymous" fetchpriority="low">`;
  const end = roman.index + roman[0].length;
  return html.slice(0, end) + italic + html.slice(end);
}

/** The `@font-face` rules of the chosen families only; one family when heading and body agree. */
function fontFaceRules(
  theme: Pick<ResolvedTheme, 'headingFont' | 'bodyFont'>,
  fonts: UploadedFonts
): string {
  const catalogue = [
    ...(uploaded(fonts, 'body') ? [] : [theme.bodyFont]),
    ...(uploaded(fonts, 'heading') ? [] : [theme.headingFont]),
  ];
  const site = (['body', 'heading'] as const).flatMap(
    (role) => uploaded(fonts, role)?.faces.map((f) => siteFaceRule(role, f)) ?? []
  );
  return [
    ...[...new Set(catalogue)].flatMap((key) => fontFaces(key).map((f) => faceRule(key, f))),
    ...site,
  ].join('\n');
}

/** Rounded to four decimals and without trailing zeros: `1.25`, `0.9`, never `NaN` or `1e-7`. */
const num = (n: number): string => {
  if (!Number.isFinite(n)) throw new RangeError(`not a finite number: ${n}`);
  return String(Math.round(n * 10_000) / 10_000);
};

// Keep a role's character, rather than fading through an unreadable foreground/background
// inversion. Try a mild softening first, then strengthen the pair when it has no spare contrast.
// Check the sRGB path including rounding; browser fixtures also measure actual interpolated colours.
function interactionPair(pair: Palette['primary']): Palette['primary'] {
  const { foreground: fg, background: bg } = pair;
  const lightText = luminance(fg) > luminance(bg);
  const strongFg = mixColours(fg, lightText ? '#ffffff' : '#000000', 0.12);
  const strongBg = mixColours(bg, lightText ? '#000000' : '#ffffff', 0.12);
  const candidates = [
    { foreground: mixColours(fg, bg, 0.04), background: mixColours(bg, fg, 0.08) },
    { foreground: mixColours(fg, bg, 0.02), background: strongBg },
    { foreground: strongFg, background: mixColours(bg, fg, 0.02) },
    { foreground: strongFg, background: strongBg },
  ];
  return (
    candidates.find((target) =>
      Array.from({ length: 101 }, (_, i) => i / 100).every(
        (t) =>
          contrastRatio(
            mixColours(fg, target.foreground, t),
            mixColours(bg, target.background, t)
          ) >= 4.5
      )
    ) ?? pair
  );
}

/**
 * The colours of an action row, per card position: a row has at most four cards, so four
 * slots, each the theme's accent walk taken round (`k mod n`), and `action-row.css` maps
 * `:nth-child(k)` onto slot k. Without accents a bar is `accent` and a filled card `primary`, as
 * before. The button on a filled card is the card's pair inverted, so its contrast is the card's;
 * the `accent` button it replaced reached 1.1 to 1.5 : 1 on a light card in dark mode. Rejected: a
 * `--cycle-n` class from the renderer (the block would have to know the theme) and computing the
 * walk with `color-mix` (no contrast check can see it).
 */
function cardSlots(p: Palette): string[] {
  const accents = p.cardAccents;
  return [1, 2, 3, 4].flatMap((k) => {
    const card = accents ? accents[(k - 1) % accents.length]! : p.primary;
    const bar = accents ? card.background : p.accent.background;
    return [
      `--card-${k}-fg: ${card.foreground};`,
      `--card-${k}-bg: ${card.background};`,
      `--card-${k}-bar: ${bar};`,
    ];
  });
}

/**
 * The site header and footer as the role pairs the theme chose for them (MY-266), copied, never
 * computed, so their text and focus contrast is what `checkTheme` already measured. The header's
 * first call to action is `--chrome-action-*`: the primary pair, or, on a primary header where a
 * primary button would vanish into the bar, that pair inverted (same contrast); hovered, it inverts
 * like every public button (controls/button.css, MY-279). Rejected: a CSS rule that swaps the
 * button per header role (the stylesheet would have to know which roles look alike) and
 * `color-mix` towards a header colour (no contrast check can see it).
 *
 * `--announcement-*` is the bar above that header (ADR 045): the highlighted call to action's
 * pair, or that pair inverted where the header has the same background, for the same reason.
 */
function chromeTokens(p: Palette, chrome: ResolvedTheme['chrome']): string[] {
  const header = p[chrome.header];
  const footer = p[chrome.footer];
  const action =
    chrome.header === 'primary'
      ? { foreground: p.primary.background, background: p.primary.foreground }
      : p.primary;
  const highlight = p.ctaHighlight ?? p.primary;
  const bar =
    highlight.background.toLowerCase() === header.background.toLowerCase()
      ? { foreground: highlight.background, background: highlight.foreground }
      : highlight;
  return [
    `--announcement-fg: ${bar.foreground};`,
    `--announcement-bg: ${bar.background};`,
    `--chrome-header-fg: ${header.foreground};`,
    `--chrome-header-bg: ${header.background};`,
    `--chrome-footer-fg: ${footer.foreground};`,
    `--chrome-footer-bg: ${footer.background};`,
    `--chrome-action-fg: ${action.foreground};`,
    `--chrome-action-bg: ${action.background};`,
  ];
}

/**
 * The chart block's five colour slots (MY-324), chosen or derived by `chartColours`, the colours
 * `checkTheme` measured: `theme/blocks/chart.css` ties the chart core's role classes to them, so a
 * changed choice reaches every chart with the stylesheet, without rendering a page again. Here and
 * not in chart.css with `color-mix`, which no check can see.
 */
function chartTokens(p: Palette): string[] {
  const c = chartColours(p);
  return [
    `--chart-series-1: ${c.series1};`,
    `--chart-series-2: ${c.series2};`,
    `--chart-series-3: ${c.series3};`,
    `--chart-rest: ${c.rest};`,
    `--chart-accent: ${c.accent};`,
  ];
}

function palette(p: Palette, chrome: ResolvedTheme['chrome']): string[] {
  const { form, progress, fill } = campaignColours(p);
  const ctaHighlight = p.ctaHighlight ?? p.primary;
  const lines = THEME_ROLES.flatMap((role) => [
    `--color-${role}-fg: ${p[role].foreground};`,
    `--color-${role}-bg: ${p[role].background};`,
  ]);
  // The FAQ bar's softened hover (base.css); buttons invert instead (controls/button.css, MY-279).
  const active = interactionPair(p.primary);
  const podcast = readingPair(p.primary, p.surface);
  lines.push(
    `--color-primary-active-fg: ${active.foreground};`,
    `--color-primary-active-bg: ${active.background};`
  );
  lines.push(
    `--color-caption-fg: ${captionForeground(p.muted.foreground, p.body)};`,
    `--color-surface-caption-fg: ${captionForeground(p.surface.foreground, p.surface)};`,
    `--color-kicker-fg: ${kickerForeground(p.primary.background, p.body)};`,
    `--color-surface-kicker-fg: ${kickerForeground(p.primary.background, p.surface)};`,
    `--color-surface-band-bg: ${bandBackground(p.surface)};`,
    `--podcast-fg: ${podcast.foreground};`,
    `--podcast-bg: ${podcast.background};`,
    `--color-link: ${p.link};`,
    `--color-focus: ${p.focus};`,
    `--color-focus-halo: ${focusHalo(p)};`,
    `--cta-highlight-fg: ${ctaHighlight.foreground};`,
    `--cta-highlight-bg: ${ctaHighlight.background};`,
    `--campaign-form-fg: ${form.foreground};`,
    `--campaign-form-bg: ${form.background};`,
    `--campaign-progress-fg: ${progress.foreground};`,
    `--campaign-progress-bg: ${progress.background};`,
    `--campaign-progress-fill: ${fill};`,
    ...cardSlots(p),
    ...chromeTokens(p, chrome),
    ...chartTokens(p)
  );
  return lines;
}

/**
 * An article card's style as the properties overview.css reads (`cardStyle`). Fixed lines per
 * choice, never built from a theme value: each names role pairs of the palette, whose contrast
 * `checkTheme` measured, so they follow the dark palette by themselves. `surface` adds nothing,
 * so a stored theme keeps its stylesheet and its URL. `outline` stands on the page with a line;
 * `plain` has no frame, so the text loses its side inset and the image area gets the corners;
 * `primary` is the primary pair. The facts line and the section above the title take the caption
 * and the kicker colour of the background they stand on.
 * Rejected: a class per style on the page (the markup would have to know the theme).
 */
const CARD_STYLE_LINES: Record<CardStyle, readonly string[]> = {
  surface: [],
  outline: [
    '--overview-card-fg: var(--color-body-fg);',
    '--overview-card-bg: var(--color-body-bg);',
    '--overview-card-meta: var(--color-caption-fg);',
    '--overview-card-kicker: var(--color-kicker-fg);',
    '--overview-card-line: var(--color-rule);',
  ],
  plain: [
    '--overview-card-fg: var(--color-body-fg);',
    '--overview-card-bg: transparent;',
    '--overview-card-meta: var(--color-caption-fg);',
    '--overview-card-kicker: var(--color-kicker-fg);',
    '--overview-card-inset: calc(1.75 * var(--space-1)) 0 0;',
    '--overview-card-image-radius: var(--radius);',
  ],
  primary: [
    '--overview-card-fg: var(--color-primary-fg);',
    '--overview-card-bg: var(--color-primary-bg);',
    '--overview-card-meta: currentColor;',
    '--overview-card-kicker: currentColor;',
  ],
};

/** The primary pair, and the same pair turned round as a button does. */
const PRIMARY = ['var(--color-primary-fg)', 'var(--color-primary-bg)'] as const;
const TURNED = ['var(--color-primary-bg)', 'var(--color-primary-fg)'] as const;
const panel = (fg: string, bg: string, facts?: string) => [
  `--overview-card-hover-fg: ${fg};`,
  `--overview-card-hover-bg: ${bg};`,
  ...(facts ? [`--overview-card-hover-meta: ${facts};`] : []),
];
const mark = (fg: string, bg: string) => [
  `--overview-card-mark-fg: ${fg};`,
  `--overview-card-mark-bg: ${bg};`,
];
const line = (colour: string) => [
  `--overview-card-hover-line: ${colour};`,
  '--overview-card-hover-line-width: 3px;',
];
const SURFACE_STAYS = panel(
  'var(--color-surface-fg)',
  'var(--color-surface-bg)',
  'var(--color-surface-caption-fg)'
);
const PAGE_STAYS = panel('var(--color-body-fg)', 'var(--color-body-bg)', 'var(--color-caption-fg)');
const PLAIN_MARK = [...panel('var(--color-body-fg)', 'transparent'), ...mark(...PRIMARY)];

/**
 * What a card does when pointed at or focused (`cardHover`), per style and again as fixed
 * lines. `fill` turns the panel to the primary pair; for a card on its own surface overview.css
 * does that without a line, so a stored theme keeps its stylesheet here too. `line` and `image`
 * leave the panel as it is at rest and draw a line around the card or mark its title. `plain` has
 * no panel to turn, so every choice marks the title, as it did before there was one (MY-309).
 * `still` is `fill` with the image kept still.
 * Rejected: the title in the link colour for `plain` (a site whose links are its text colour, as
 * Tegenmacht's, then showed nothing at all).
 */
const CARD_HOVER_LINES: Record<
  CardStyle,
  Record<Exclude<CardHover, 'still'>, readonly string[]>
> = {
  surface: {
    fill: [],
    line: [...SURFACE_STAYS, ...line('var(--color-primary-bg)')],
    image: [...SURFACE_STAYS, ...mark(...PRIMARY)],
  },
  outline: {
    fill: [],
    line: [...PAGE_STAYS, ...line('var(--color-primary-bg)')],
    image: [...PAGE_STAYS, '--overview-card-hover-line: var(--color-rule);', ...mark(...PRIMARY)],
  },
  plain: { fill: PLAIN_MARK, line: PLAIN_MARK, image: PLAIN_MARK },
  primary: {
    fill: panel(...TURNED),
    line: [...panel(...PRIMARY), ...line('var(--color-primary-fg)')],
    image: [...panel(...PRIMARY), ...mark(...TURNED)],
  },
};
function cardHoverLines(style: CardStyle = 'surface', hover: CardHover = 'fill') {
  return hover === 'still'
    ? [...CARD_HOVER_LINES[style].fill, '--overview-card-zoom: 1;']
    : CARD_HOVER_LINES[style][hover];
}

/**
 * The heading colour, only for a theme that has one, so any other keeps its stylesheet and
 * its URL. Both palettes name it: `initial` in the one without takes the other's value away, and
 * every reader falls back on the text colour. type/headings.css does the same inside a panel that
 * is neither page nor surface, where nobody measured it.
 */
const hasHeading = (theme: ResolvedTheme) =>
  Boolean(theme.palettes.light.heading ?? theme.palettes.dark.heading);
const headingToken = (theme: ResolvedTheme, mode: ThemeMode) =>
  hasHeading(theme) ? [`--color-heading: ${theme.palettes[mode].heading ?? 'initial'};`] : [];
/** A card's title in that colour: not on a primary card, and pointed at only where the panel stays. */
const headingCardLines = (theme: ResolvedTheme) =>
  hasHeading(theme) && theme.cardStyle !== 'primary'
    ? [
        '--overview-card-title: var(--color-heading);',
        ...(theme.cardHover === 'line' || theme.cardHover === 'image'
          ? ['--overview-card-hover-title: var(--color-heading);']
          : []),
      ]
    : [];

/**
 * The pair of a split page header's panel, only for a theme that has one; `initial` and
 * the fallback to `accent` in page-split.css as above. Its button is the primary pair, turned
 * round where that would vanish into a panel of the same colour, as in the site header.
 */
function splitHeaderTokens(theme: ResolvedTheme, mode: ThemeMode): string[] {
  if (!THEME_MODES.some((m) => theme.palettes[m].splitHeader)) return [];
  const { splitHeader: panel, primary } = theme.palettes[mode];
  const same = panel?.background.toLowerCase() === primary.background.toLowerCase();
  return [
    `--split-header-fg: ${panel?.foreground ?? 'initial'};`,
    `--split-header-bg: ${panel?.background ?? 'initial'};`,
    `--split-header-action-fg: ${same ? primary.background : 'initial'};`,
    `--split-header-action-bg: ${same ? primary.foreground : 'initial'};`,
  ];
}

/** The large story's own pair, with its facts and its kicker as quiet or coloured as they may be. */
function leadStoryTokens({ leadStory, primary }: Palette): string[] {
  if (!leadStory) return [];
  return [
    `--lead-story-fg: ${leadStory.foreground};`,
    `--lead-story-bg: ${leadStory.background};`,
    `--lead-story-meta: ${captionForeground(leadStory.foreground, leadStory)};`,
    `--lead-story-kicker: ${kickerForeground(primary.background, leadStory)};`,
  ];
}

/**
 * That story as a card in its own pair: what `primary` is to the primary pair, so it
 * answers the pointer as the site's other cards do (`cardHover`). A rule on the list item, which
 * the card inherits from: it replaces what `:root` says for all cards, and the card's own rules
 * for pointing and focus still win. `initial` leaves a property to the fallback in overview.css.
 * Only in the modes whose palette has the pair. Rejected: a class on the page (the markup would
 * have to know the theme) and the same list in overview.css, which cannot tell whether a pair was
 * chosen.
 */
function leadStoryRule(theme: ResolvedTheme): string[] {
  const [light, dark] = THEME_MODES.map((m) => theme.palettes[m].leadStory);
  if (!light && !dark) return [];
  const [fg, bg] = ['var(--lead-story-fg)', 'var(--lead-story-bg)'];
  const stays = panel(fg, bg, 'var(--lead-story-meta)');
  const hover = {
    fill: panel(bg, fg),
    line: [...stays, ...line(fg)],
    image: [...stays, ...mark(bg, fg)],
  }[theme.cardHover === 'still' || !theme.cardHover ? 'fill' : theme.cardHover];
  const lines = [
    `--overview-card-fg: ${fg};`,
    `--overview-card-bg: ${bg};`,
    '--overview-card-meta: var(--lead-story-meta);',
    '--overview-card-kicker: var(--lead-story-kicker);',
    ...[
      'title',
      'line',
      'inset',
      'image-radius',
      'hover-title',
      'hover-meta',
      'hover-line',
      'hover-line-width',
      'mark-fg',
      'mark-bg',
    ]
      .map((name) => `--overview-card-${name}`)
      .filter((name) => !hover.some((l) => l.startsWith(`${name}:`)))
      .map((name) => `${name}: initial;`),
    ...hover,
  ];
  const rule = `.overview-opening .overview-item:first-child {\n  ${lines.join('\n  ')}\n}`;
  if (light && dark) return [rule];
  return [`@media ${light ? 'not ' : ''}(prefers-color-scheme: dark) {\n${rule}\n}`];
}

/** Steps below and above the base size, from `baseSize * scaleRatio^n`, in rem of 16 px. */
export const STEPS = [-1, 0, 1, 2, 3, 4] as const;
const stepName = (n: number) => (n < 0 ? `--step--${-n}` : `--step-${n}`);

/**
 * Cross-document view transitions (MY-269): both pages of a same-origin click carry this rule, so
 * the browser cross-fades between them, with the header and footer standing still under their
 * fixed names (`site-chrome.css`). Only for a reader who has not asked for reduced motion, and
 * only in the theme stylesheet, so a site that switched it off has no rule at all instead of a
 * rule to override. A browser without support navigates as before. Rejected: SvelteKit's
 * `onNavigate` (the public site has no client router, `csr = false`) and a script that starts
 * the transition (the at-rule needs none).
 */
export const PAGE_TRANSITION_RULE =
  '@media (prefers-reduced-motion: no-preference) {\n  @view-transition {\n    navigation: auto;\n  }\n}';

const modeTokens = (theme: ResolvedTheme, mode: ThemeMode) => [
  ...palette(theme.palettes[mode], theme.chrome),
  ...headingToken(theme, mode),
  ...splitHeaderTokens(theme, mode),
  ...leadStoryTokens(theme.palettes[mode]),
];

export function themeCss(theme: ResolvedTheme, fonts: UploadedFonts = NO_UPLOADS): string {
  const body = uploaded(fonts, 'body');
  const heading = uploaded(fonts, 'heading');
  const sizes = STEPS.map(
    (n) => `${stepName(n)}: ${num((theme.baseSize * theme.scaleRatio ** n) / 16)}rem;`
  );
  const root = [
    ...modeTokens(theme, 'light'),
    `--font-body: ${body ? siteFontStack('body', body.category) : fontStack(theme.bodyFont)};`,
    `--font-heading: ${heading ? siteFontStack('heading', heading.category) : fontStack(theme.headingFont)};`,
    ...(theme.captionFont === 'mono' ? [`--font-caption: ${CAPTION_MONO};`] : []),
    `--heading-weight: ${theme.headingWeight};`,
    // Capitals set a little wider, or they read as a block (MY-283), and large ones smaller, since
    // they fill the line's height; absent is as written.
    ...(theme.headingCase === 'upper'
      ? ['--heading-case: uppercase;', '--heading-tracking: 0.04em;', '--heading-scale: 0.86;']
      : []),
    ...sizes,
    `--measure: ${num(theme.measure)}ch;`,
    `--radius: ${num(theme.radius / 16)}rem;`,
    ...(theme.radius > CONTROL_RADIUS_MAX
      ? [`--radius-control: ${num(CONTROL_RADIUS_MAX / 16)}rem;`]
      : []),
    ...(theme.buttonShape === 'pill' ? ['--button-radius: 999px;'] : []),
    // Absent (a theme stored before the choice) is the surface card with a 3:2 image, filled when
    // pointed at.
    ...(CARD_STYLE_LINES[theme.cardStyle] ?? []),
    ...cardHoverLines(theme.cardStyle, theme.cardHover),
    ...headingCardLines(theme),
    ...(theme.cardImage === '16:9' ? ['--overview-card-ratio: 16 / 9;'] : []),
    `--density: ${num(theme.density)};`,
    'color-scheme: light dark;',
  ];
  const indent = (lines: string[], by: string) => lines.map((l) => `${by}${l}`).join('\n');
  return [
    fontFaceRules(theme, fonts),
    `:root {\n${indent(root, '  ')}\n}`,
    `@media (prefers-color-scheme: dark) {\n  :root {\n${indent(modeTokens(theme, 'dark'), '    ')}\n  }\n}`,
    ...leadStoryRule(theme),
    ...(theme.pageTransitions === 'off' ? [] : [PAGE_TRANSITION_RULE]),
    '',
  ].join('\n');
}

/** A short content hash for the stylesheet path; a changed theme is a new URL. */
export async function themeHash(css: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(css));
  return [...new Uint8Array(digest)]
    .slice(0, 8)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
