// The drawing entry, in English: a chart (`ChartSpec`, see check.ts) and a site's tokens in, the
// figure out as HTML text with inline SVG: the title, the drawing twice (wide and narrow; the
// site's CSS shows one by the width of its container), the table in a `<details>`, the note and
// the source. No DOM, no Node, no framework, no `style` attribute (Mycel's CSP refuses them), so
// the same call serves a SvelteKit page, a server render and later the share image.
//
// Colour can follow the site: with `colourClasses` every coloured element also carries a class
// by its role (`kern-vul-r1`), and `colourCss` gives the rules that tie those classes to CSS
// variables, so dark mode, a theme per site and forced colours win over the hex fallback.
//
// The copy in `datavis/` keeps its Dutch names; only this file and check.ts translate them. The
// chart itself (`ChartSpec`, `checkChart`, the types and slots) comes from `@mycel/chart/check`.
// Rejected: re-exporting the copy's own entry (`datavis/kern/index.ts`) under its Dutch names
// (every consumer in Mycel would then write `huisstijl`, `taal` and `kleuren`).

import type { Tokens } from './datavis/huisstijlen.js';
import { inKern, samenvatting, svg, type KernGrafiek } from './datavis/kern/grafiek.js';
import { figuurHtml, tabelHtml } from './datavis/kern/html.js';
import { FORMATEN, kader, type Formaat } from './datavis/kern/kader.js';
import type { Letter } from './datavis/kern/tekst.js';
import { kleurCss, type KleurRol } from './datavis/kern/kleur.js';
import {
  CHART_SLOTS,
  KERN_SLOTS,
  toKern,
  type ChartLanguage,
  type ChartSlot,
  type ChartSpec,
} from './check.js';

export type { ChartLanguage };

/** A site's chart style, for one colour scheme: every colour as `#rrggbb`. */
export interface ChartTokens {
  scheme: 'light' | 'dark';
  surface: string;
  ink: string;
  muted: string;
  line: string;
  grid: string;
  slots: Record<ChartSlot, string>;
  /** CSS font stacks; the first family is the site's. */
  headingFont: string;
  textFont: string;
  headingWeight: number;
  /** Corner radius of bars and waffle cells, and of surfaces, in pixels. */
  dataRadius: number;
  surfaceRadius: number;
  /**
   * Average glyph width in em, to estimate text where the drawing has no font to measure. Be
   * generous: room to spare beats an overlap.
   */
  headingCharWidth: number;
  textCharWidth: number;
}

/** The copy's tokens; it refuses a colour that is not `#rrggbb`, naming the token. */
function kernTokens(t: ChartTokens): Tokens {
  const kleuren = Object.fromEntries(
    CHART_SLOTS.map((slot) => [KERN_SLOTS[slot], t.slots[slot]])
  ) as Tokens['kleuren'];
  return {
    schema: t.scheme,
    vlak: t.surface,
    inkt: t.ink,
    gedempt: t.muted,
    lijn: t.line,
    raster: t.grid,
    kleuren,
    letterKop: t.headingFont,
    letterTekst: t.textFont,
    gewichtKop: t.headingWeight,
    hoekData: t.dataRadius,
    hoekVlak: t.surfaceRadius,
    breedteKop: t.headingCharWidth,
    breedteTekst: t.textCharWidth,
  };
}

/** The six types only; `checkChart` refuses the rest before a spec gets here. */
function drawable(spec: ChartSpec): KernGrafiek {
  const g = toKern(spec);
  if (!inKern(g)) throw new Error(`Chart "${spec.id}": type ${spec.type} is not drawn`);
  return g;
}

/**
 * An id that is safe inside an attribute: lower-case letters, digits and hyphens. The copy puts
 * the id unescaped into `id=` and `aria-labelledby=` (datavis `figuurHtml`, `svg`) and
 * `checkChart` does not refuse one, so every id reaches the copy through this.
 */
export function safeId(raw: string): string {
  const id = raw
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '');
  return id || 'chart';
}

/** The id the copy gets: the caller's, else one made from the spec's, always made safe. */
const idOf = (spec: ChartSpec, id: string | undefined) =>
  id === undefined ? `chart-${safeId(spec.id)}` : safeId(id);

export interface FigureOptions {
  tokens: ChartTokens;
  /** Numbers, months and the fixed phrases (table toggle, summary). Default `nl`. */
  language?: ChartLanguage;
  /** A class by role beside every colour, for `colourCss`. Default off. */
  colourClasses?: boolean;
  /** Width of the wide and the narrow drawing. Default 560 and 300. */
  widths?: readonly [number, number];
  tableOpen?: boolean;
  /**
   * Prefix of the ids in the figure; unique on the page. Default `chart-<spec.id>`. Either is
   * reduced to `[a-z0-9-]` (`safeId`).
   */
  id?: string;
}

/**
 * The whole figure. Throws a `TabelFout` (its `melding` is the first issue) when `checkChart`
 * would not return an empty list: render only what was checked.
 */
export function figureHtml(spec: ChartSpec, o: FigureOptions): string {
  return figuurHtml(drawable(spec), {
    huisstijl: kernTokens(o.tokens),
    taal: o.language,
    kleurKlassen: o.colourClasses,
    breedtes: o.widths,
    tabelOpen: o.tableOpen,
    id: idOf(spec, o.id),
  });
}

/** The drawing alone, `width` pixels wide (default 560), with its own title and description. */
export function chartSvg(
  spec: ChartSpec,
  o: Omit<FigureOptions, 'widths' | 'tableOpen'> & { width?: number }
): string {
  return svg(drawable(spec), {
    huisstijl: kernTokens(o.tokens),
    taal: o.language,
    kleurKlassen: o.colourClasses,
    breedte: o.width,
    id: idOf(spec, o.id),
  });
}

/** The table in its `<details>`, the text alternative that belongs with every chart. */
export function tableHtml(
  spec: ChartSpec,
  o: { language?: ChartLanguage; open?: boolean } = {}
): string {
  return tabelHtml(toKern(spec), { taal: o.language, open: o.open });
}

/** The chart in one sentence, as the drawing's `<desc>` says it. */
export const summary = (spec: ChartSpec, language: ChartLanguage = 'nl') =>
  samenvatting(drawable(spec), language);

/**
 * The chart in words for whoever does not see the image: title, the chart in one sentence, source.
 * The copy's `altTekst`, except that a part which ends a sentence itself ("Who gets a seat?")
 * gets no second full stop.
 */
export const altText = (spec: ChartSpec, language: ChartLanguage = 'nl'): string =>
  [spec.title, summary(spec, language)]
    .map((part) => (/[.?!…]$/.test(part.trimEnd()) ? part.trimEnd() : `${part}.`))
    .concat(spec.source)
    .join(' ');

/** The still image's shapes, by their English name; the sizes are the copy's. */
const FRAMES = { og: 'og', square: 'vierkant' } as const satisfies Record<string, Formaat>;
export type FrameFormat = keyof typeof FRAMES;

/** The pixel size of a frame. */
export const frameSize = (format: FrameFormat): { width: number; height: number } => {
  const { breedte, hoogte } = FORMATEN[FRAMES[format]];
  return { width: breedte, height: hoogte };
};

/**
 * A font as the frame reads it: outlines and widths per character, one glyph per character of the
 * string, in order. A glyph with id 0 is missing, and its whole line becomes `<text>`.
 */
export type FrameFont = Letter;

export interface FrameOptions {
  tokens: ChartTokens;
  format: FrameFormat;
  language?: ChartLanguage;
  /** Titles and big numbers, running text, and names and values that stand out. */
  fonts: { heading: FrameFont; text: FrameFont; strong: FrameFont };
  /** A `data:` URL with its size, at the bottom right. */
  logo?: { href: string; width: number; height: number } | null;
  /** Stands where the logo would, when there is none. */
  wordmark?: string | null;
}

/**
 * The chart as a still image: an SVG of exactly `frameSize(format)` with the title above, the
 * drawing between, note and source below. Every line of text is a path from `fonts`, so a
 * rasteriser needs no font. Throws like `figureHtml` on a chart `checkChart` refuses.
 */
export function frameSvg(spec: ChartSpec, o: FrameOptions): string {
  return kader(drawable(spec), {
    huisstijl: kernTokens(o.tokens),
    formaat: FRAMES[o.format],
    taal: o.language,
    doel: 'png',
    letters: { kop: o.fonts.heading, tekst: o.fonts.text, vet: o.fonts.strong },
    logo: o.logo && { href: o.logo.href, breedte: o.logo.width, hoogte: o.logo.height },
    woordmerk: o.wordmark ?? undefined,
  });
}

/** A colour role: the surfaces and lines of the tokens, and the slots. */
export type ColourRole = 'surface' | 'ink' | 'muted' | 'line' | 'grid' | ChartSlot;

const ROLE = {
  vlak: 'surface',
  inkt: 'ink',
  gedempt: 'muted',
  lijn: 'line',
  raster: 'grid',
  ...(Object.fromEntries(CHART_SLOTS.map((s) => [KERN_SLOTS[s], s])) as Record<
    (typeof KERN_SLOTS)[ChartSlot],
    ChartSlot
  >),
} as const satisfies Record<KleurRol, ColourRole>;

/**
 * The CSS that ties the role classes to variables, for every role and every mix the drawing
 * makes (the light ground of a hatched bar). `variable` names the variable of a role, default
 * `--chart-<role>`; `fallback` puts the tokens in each `var()`, so a missing variable still
 * draws in the site's colours.
 */
export function colourCss(
  o: { variable?: (role: ColourRole) => string; fallback?: ChartTokens } = {}
): string {
  const variable = o.variable ?? ((role: ColourRole) => `--chart-${role}`);
  return kleurCss({
    variabele: (rol) => variable(ROLE[rol]),
    ...(o.fallback ? { terugval: kernTokens(o.fallback) } : {}),
  });
}
