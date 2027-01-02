// The one contrast check of a theme (ADR 013 rule 1, WCAG 2.2): `site.theme.check` reports it and
// `Theme` refuses on it, so the editor's explanation and the write can never disagree. The chart
// colours have a check of their own beside it (`chart-palette.ts`, MY-324), reported per mode. Every
// text pair needs 4.5:1; body text at 7:1 is reported as AAA, not required. Links and a chosen heading
// colour need 4.5:1 on body and surface, the focus indicator 3:1 on every role background it can appear on. Ratios are
// compared unrounded; only the report rounds.
//
// The focus indicator is two bands (MY-272): the ring in the theme's `focus` colour and, inside
// it in the 2 px gap, a halo in whichever body colour stands furthest from `focus`
// (`focusHalo`). The focus colour itself must reach 3:1 on the page (`focus-on-body`), so it stays
// a real brand choice; on every other background one of the two bands is enough, so a dark footer
// can stand beside a light primary colour. Rejected: one colour that must reach 3:1 on every role
// (a dark footer and a light brand colour cannot both pass it), and a focus colour per role (about
// fifty containers with a role background would each set it, and a ring that sits on its parent's
// background would take the colour of its own).

import { z } from 'zod';
import {
  CAMPAIGN_THEME_ROLES,
  PANEL_THEME_ROLES,
  THEME_MODES,
  THEME_RANGES,
  THEME_ROLES,
  ThemeInput,
  type Palette,
  type ResolvedTheme,
  type ThemeMode,
} from './model.js';
import { DEFAULT_THEME } from './presets.js';
import { hasWeight } from './fonts.js';
import { contrastRatio } from './colour.js';
import { ChartPaletteReport, chartPaletteIssues, checkChartPalette } from './chart-palette.js';

export { contrastRatio, luminance } from './colour.js';

export const TEXT_CONTRAST = 4.5;
export const AAA_CONTRAST = 7;
export const FOCUS_CONTRAST = 3;

/** The inner band of the focus indicator: the body colour that contrasts most with `focus`. */
export function focusHalo(p: Palette): string {
  const { foreground, background } = p.body;
  return contrastRatio(p.focus, background) >= contrastRatio(p.focus, foreground)
    ? background
    : foreground;
}

export const ThemePairReport = z.object({
  mode: z.enum(THEME_MODES),
  /** A role (`primary`), a card accent (`cardAccents.0`), or `link-on-`, `heading-on-` and `focus-on-<role>`. */
  role: z.string(),
  /** Rounded to two decimals for display; `passes` used the exact value. */
  ratio: z.number(),
  required: z.number(),
  passes: z.boolean(),
  /** Body text only: whether it also meets 7:1. */
  aaa: z.boolean().optional(),
});
export type ThemePairReport = z.infer<typeof ThemePairReport>;

export const ThemeReport = z.object({
  valid: z.boolean(),
  pairs: z.array(ThemePairReport),
  /**
   * Catalogue keys (`theme.contrast.too-low`), one per failing colour path, and one per chart pair
   * that does not stand apart (`theme.chart.indistinct`, with the other colour and the vision).
   */
  issues: z.array(
    z.object({
      path: z.string(),
      message: z.string(),
      params: z.record(z.string(), z.string()).optional(),
    })
  ),
  /** The chart block's colours per mode, chosen or derived, and their palette check (MY-324). */
  chart: z.array(ChartPaletteReport),
});
export type ThemeReport = z.infer<typeof ThemeReport>;

/** Defaults made explicit; a given value is kept as it is, valid or not, never patched. */
export function resolveTheme(input: ThemeInput): ResolvedTheme {
  const value = <K extends keyof typeof THEME_RANGES>(k: K) => input[k] ?? THEME_RANGES[k].default;
  return {
    version: input.version,
    palettes: input.palettes ?? DEFAULT_THEME.palettes,
    headingFont: input.headingFont ?? DEFAULT_THEME.headingFont,
    bodyFont: input.bodyFont ?? DEFAULT_THEME.bodyFont,
    baseSize: value('baseSize'),
    scaleRatio: value('scaleRatio'),
    measure: value('measure'),
    radius: value('radius'),
    density: value('density'),
    headingWeight: input.headingWeight ?? DEFAULT_THEME.headingWeight,
    dropCap: input.dropCap ?? DEFAULT_THEME.dropCap,
    pageTransitions: input.pageTransitions ?? DEFAULT_THEME.pageTransitions,
    captionFont: input.captionFont ?? DEFAULT_THEME.captionFont,
    headingCase: input.headingCase ?? DEFAULT_THEME.headingCase,
    buttonShape: input.buttonShape ?? DEFAULT_THEME.buttonShape,
    cardStyle: input.cardStyle ?? DEFAULT_THEME.cardStyle,
    cardImage: input.cardImage ?? DEFAULT_THEME.cardImage,
    cardHover: input.cardHover ?? DEFAULT_THEME.cardHover,
    chrome: {
      header: input.chrome?.header ?? DEFAULT_THEME.chrome.header,
      footer: input.chrome?.footer ?? DEFAULT_THEME.chrome.footer,
    },
  };
}

/** Campaign surfaces reuse checked theme pairs when a palette has no campaign colours. */
export function campaignColours(p: Palette) {
  const formFallback =
    p.surface.background.toLowerCase() === p.body.background.toLowerCase() ? p.primary : p.surface;
  const progress = p.campaignProgress ?? p.body;
  return {
    form: p.campaignForm ?? formFallback,
    progress,
    fill: p.campaignProgressFill ?? progress.foreground,
  };
}

function paletteReport(mode: ThemeMode, p: Palette): ThemePairReport[] {
  const pair = (role: string, a: string, b: string, required: number, aaa = false) => {
    const ratio = contrastRatio(a, b);
    return {
      mode,
      role,
      ratio: Math.round(ratio * 100) / 100,
      required,
      passes: ratio >= required,
      ...(aaa ? { aaa: ratio >= AAA_CONTRAST } : {}),
    };
  };
  // The better of the two focus bands on `background`; on the page only the ring itself counts.
  const halo = focusHalo(p);
  const focusPair = (role: string, background: string, ringOnly: boolean) => {
    const ring = pair(role, p.focus, background, FOCUS_CONTRAST);
    const inner = pair(role, halo, background, FOCUS_CONTRAST);
    return ringOnly || ring.passes || !inner.passes ? ring : inner;
  };
  const { progress, fill } = campaignColours(p);
  return [
    ...THEME_ROLES.map((r) =>
      pair(r, p[r].foreground, p[r].background, TEXT_CONTRAST, r === 'body')
    ),
    ...(['body', 'surface'] as const).map((r) =>
      pair(`link-on-${r}`, p.link, p[r].background, TEXT_CONTRAST)
    ),
    ...(['body', 'surface'] as const).flatMap((r) =>
      p.heading ? [pair(`heading-on-${r}`, p.heading, p[r].background, TEXT_CONTRAST)] : []
    ),
    ...PANEL_THEME_ROLES.flatMap((role) => {
      const colours = p[role];
      return colours
        ? [
            pair(role, colours.foreground, colours.background, TEXT_CONTRAST),
            focusPair(`focus-on-${role}`, colours.background, false),
          ]
        : [];
    }),
    ...THEME_ROLES.map((r) => focusPair(`focus-on-${r}`, p[r].background, r === 'body')),
    ...CAMPAIGN_THEME_ROLES.flatMap((role) => {
      const colours = p[role];
      return colours
        ? [
            pair(role, colours.foreground, colours.background, TEXT_CONTRAST),
            ...(role === 'campaignForm'
              ? [focusPair(`focus-on-${role}`, colours.background, false)]
              : []),
          ]
        : [];
    }),
    ...(p.campaignProgressFill
      ? [pair('campaignProgressFill', fill, progress.background, FOCUS_CONTRAST)]
      : []),
    ...(p.ctaHighlight
      ? [
          pair('ctaHighlight', p.ctaHighlight.foreground, p.ctaHighlight.background, TEXT_CONTRAST),
          focusPair('focus-on-ctaHighlight', p.ctaHighlight.background, false),
        ]
      : []),
    // A filled card is text on its accent, and its button the same pair inverted (action row).
    ...(p.cardAccents ?? []).flatMap((a, i) => [
      pair(`cardAccents.${i}`, a.foreground, a.background, TEXT_CONTRAST),
      focusPair(`focus-on-cardAccents.${i}`, a.background, false),
    ]),
  ];
}

/**
 * The contrast report of a structurally valid theme, defaults resolved, plus the one check across
 * fields: a heading weight the heading font has no face for (a static font such as Vesper Libre),
 * which a browser would otherwise fake by smearing the regular face.
 */
export function checkTheme(input: ThemeInput): ThemeReport {
  const theme = resolveTheme(input);
  const pairs = THEME_MODES.flatMap((m) => paletteReport(m, theme.palettes[m]));
  const paths = new Set<string>();
  for (const p of pairs.filter((x) => !x.passes)) {
    const [kind] = p.role.split('-on-');
    paths.add(`palettes.${p.mode}.${kind}`);
  }
  const chart = THEME_MODES.map((m) => checkChartPalette(m, theme.palettes[m]));
  const issues: ThemeReport['issues'] = [
    ...[...paths].map((path) => ({ path, message: 'theme.contrast.too-low' })),
    ...chart.flatMap(chartPaletteIssues),
  ];
  if (!hasWeight(theme.headingFont, theme.headingWeight))
    issues.push({ path: 'headingWeight', message: 'theme.font.weight-unavailable' });
  return { valid: issues.length === 0, pairs, issues, chart };
}

/**
 * A theme as every write stores it: the structure of `ThemeInput`, contrast that passes, every
 * default explicit; `site.theme.update` parses with it (`theme/settings.ts`).
 */
export const Theme = ThemeInput.superRefine((input, ctx) => {
  for (const issue of checkTheme(input).issues)
    ctx.addIssue({
      code: 'custom',
      path: issue.path.split('.'),
      message: issue.message,
      ...(issue.params ? { params: issue.params } : {}),
    });
}).transform(resolveTheme);
export type Theme = z.output<typeof Theme>;
