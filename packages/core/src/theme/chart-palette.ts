// A site's chart colours (MY-324, ADR 013 rule 1): five slots per colour scheme, each a theme
// value the site may choose or leave to the platform, and one check over what the chart block
// will actually draw. The slots are those of the chart core (`@mycel/chart/check` CHART_SLOTS):
// three series, the grey for the rest and the one accent.
//
// The check has two parts. Every slot reaches 3:1 on the page (WCAG 1.4.11, non-text contrast),
// and the colours a chart can set side by side stay apart: in normal vision and in the three
// common colour vision deficiencies, simulated as Machado, Oliveira and Fernandes (2009) at full
// severity and measured as a distance in OKLab, the method and thresholds of the data
// visualisation palette validator the chart core's own house styles were checked with. A chart
// always prints its numbers beside the shapes and its table under them, so a deficiency pair
// needs the validator's floor (6), not its target (8); normal vision has no such relief (15).
// The pairs: the three series and the grey with one another, and the accent with the grey. The
// accent is the one thing that stands out among grey context; it may equal a series, as in the
// chart core's own house styles.
//
// An absent slot is derived from the palette (`chartColours`): the colourful side of a role,
// darkened or lightened with its own hue until it reaches 3:1, kept only when it is another hue
// and stands apart from the slots before it, else the brand hue turned round the colour wheel or
// a spare hue; the rest is a neutral grey. Only a chosen colour can make a theme invalid: a
// derived one that falls short is reported, never refused, so a theme stored before these values
// keeps parsing. Rejected: deriving in CSS (`color-mix`, which no check can see, as before this
// module), refusing a derived failure (a stored theme would stop rendering for a colour nobody
// chose), and a fixed chart palette per site (a brand's own blue would stand beside an unrelated
// one).

import { z } from 'zod';
import { contrastRatio, luminance as lum } from './colour.js';
import { THEME_MODES, type Palette, type ThemeMode } from './model.js';

/** The colour slots of a chart, in the order the chart core numbers them. */
export const CHART_COLOURS = ['series1', 'series2', 'series3', 'rest', 'accent'] as const;
export type ChartColour = (typeof CHART_COLOURS)[number];

/** The three common colour vision deficiencies, and normal vision. */
export const CHART_VISIONS = ['normal', 'protan', 'deutan', 'tritan'] as const;
export type ChartVision = (typeof CHART_VISIONS)[number];

/** Non-text contrast of every slot on the page (WCAG 2.2, 1.4.11). */
export const CHART_CONTRAST = 3;
/** OKLab distance ×100 two colours side by side keep, per vision. */
export const CHART_DISTANCE: Record<ChartVision, number> = {
  normal: 15,
  protan: 6,
  deutan: 6,
  tritan: 6,
};

/** The pairs a chart can set side by side. */
export const CHART_PAIRS: readonly (readonly [ChartColour, ChartColour])[] = [
  ['series1', 'series2'],
  ['series1', 'series3'],
  ['series2', 'series3'],
  ['series1', 'rest'],
  ['series2', 'rest'],
  ['series3', 'rest'],
  ['accent', 'rest'],
];

// -- colour arithmetic ----------------------------------------------------------------------------

type Rgb = readonly number[];

const channels = (hex: string): Rgb =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toGamma = (c: number) => {
  const v = Math.min(1, Math.max(0, c));
  return v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055;
};
const linear = (hex: string): Rgb => channels(hex).map(toLinear);
const toHex = (rgb: Rgb) =>
  '#' +
  rgb
    .map((c) =>
      Math.round(Math.min(1, Math.max(0, c)) * 255)
        .toString(16)
        .padStart(2, '0')
    )
    .join('');

// Machado, Oliveira & Fernandes (2009), severity 1.0, on linear sRGB.
const DEFICIENCY: Record<Exclude<ChartVision, 'normal'>, readonly Rgb[]> = {
  protan: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
  deutan: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881],
  ],
  tritan: [
    [1.255528, -0.076749, -0.178779],
    [-0.078411, 0.930809, 0.147602],
    [0.004733, 0.691367, 0.3039],
  ],
};

const seen = (hex: string, vision: ChartVision): Rgb => {
  const rgb = linear(hex);
  if (vision === 'normal') return rgb;
  const [r = 0, g = 0, b = 0] = rgb;
  return DEFICIENCY[vision].map(([x = 0, y = 0, z = 0]) =>
    Math.min(1, Math.max(0, x * r + y * g + z * b))
  );
};

function oklab([r = 0, g = 0, b = 0]: Rgb): Rgb {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function fromOklab([L = 0, a = 0, b = 0]: Rgb): Rgb {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

/** OKLab chroma: how far a colour is from grey. */
const chroma = (hex: string) => {
  const [, a = 0, b = 0] = oklab(linear(hex));
  return Math.hypot(a, b);
};

/** The OKLab hue angle in degrees. */
const hue = (hex: string) => {
  const [, a = 0, b = 0] = oklab(linear(hex));
  return (Math.atan2(b, a) * 180) / Math.PI;
};

/** The angle between two hues, from 0 to 180 degrees. */
const hueGap = (x: string, y: string) => {
  const d = Math.abs(hue(x) - hue(y)) % 360;
  return d > 180 ? 360 - d : d;
};

/** A colour in OKLab as seen in each vision, so a colour compared often is converted once. */
type Appearance = Record<ChartVision, Rgb>;
const appearance = (hex: string): Appearance =>
  Object.fromEntries(CHART_VISIONS.map((v) => [v, oklab(seen(hex, v))])) as Appearance;
const between = (x: Rgb, y: Rgb) => 100 * Math.hypot(...x.map((v, i) => v - (y[i] ?? 0)));

/** The distance of two colours as seen with `vision`, in OKLab ×100, unrounded. */
export function chartDistance(a: string, b: string, vision: ChartVision): number {
  return between(oklab(seen(a, vision)), oklab(seen(b, vision)));
}

/** The colour at OKLab lightness `L`, chroma `c` and hue angle `h` (radians), in sRGB gamut. */
function inGamut(L: number, c: number, h: number): string {
  // Lower the chroma until the colour fits sRGB, so lightness and hue stay the ones asked for.
  for (let k = 1; k > 0; k -= 0.05) {
    const rgb = fromOklab([L, c * k * Math.cos(h), c * k * Math.sin(h)]);
    if (rgb.every((v) => v >= -1e-4 && v <= 1 + 1e-4)) return toHex(rgb.map(toGamma));
  }
  return toHex(fromOklab([L, 0, 0]).map(toGamma));
}

/** `hex` turned `degrees` round the OKLab hue circle at its own lightness and chroma. */
function turned(hex: string, degrees: number): string {
  const [L = 0, a = 0, b = 0] = oklab(linear(hex));
  return inGamut(L, Math.hypot(a, b), Math.atan2(b, a) + (degrees * Math.PI) / 180);
}

/**
 * `hex` a fraction `t` of the way to the lightness of `to`, with its own hue and chroma: a light
 * brand blue becomes a deeper blue, not the grey-blue a mix with the text colour gives.
 */
function shade(hex: string, to: string, t: number): string {
  const [L = 0, a = 0, b = 0] = oklab(linear(hex));
  const [target = 0] = oklab(linear(to));
  return inGamut(L + (target - L) * t, Math.hypot(a, b), Math.atan2(b, a));
}

// -- derivation ---------------------------------------------------------------------------------

/** Below this OKLab chroma a colour reads as grey, so it cannot carry a series. */
const GREYISH = 0.06;

/**
 * How far apart in hue derived series stay. Two shades of one hue pass the distance check on
 * lightness alone, but read as a scale, not as three things.
 */
const HUE_GAP = 45;

/** How many steps of 5% past its first passing step a candidate may move towards the text. */
const STEPS_BEYOND = 6;

/**
 * Hues for a palette with too few colours of its own (a site in black and white, or one brand
 * colour): a blue, an orange, a teal, a pink, a violet and a red, each brought onto the page
 * like any other candidate.
 */
const SPARE_HUES = ['#0072b2', '#d55e00', '#009e73', '#cc79a7', '#7c3aed', '#b8403a'];

/** The rotations of series 1 tried for series 2 and 3, before the spare hues. */
const TURNS = [180, 150, -150, 120, -120, 90, -90, 60, -60];

/** The more colourful side of a role pair: the brand colour, whichever side the scheme puts it. */
const colourful = (pair: { foreground: string; background: string }) =>
  chroma(pair.foreground) > chroma(pair.background) ? pair.foreground : pair.background;

/**
 * `hex` and its steps of 5% towards the lightness of the text colour that reach 3:1 on the page,
 * nearest first, at most `STEPS_BEYOND` past the first; none when even the text's lightness does
 * not (a hue that loses its contrast to the sRGB gamut), and then the next candidate is tried.
 * Lazy: the theme is parsed on every read, and the first candidate usually fits.
 */
function* onPage(hex: string, page: string, ink: string): Generator<string> {
  let taken = 0;
  for (let i = 0; i <= 20 && taken <= STEPS_BEYOND; i++) {
    const c = shade(hex, ink, i / 20);
    if (contrastRatio(c, page) < CHART_CONTRAST) continue;
    taken++;
    yield c;
  }
}

/**
 * The neutral grey closest to the page that reaches 3:1 on it, on the side of the text colour, so
 * it recedes in both modes and carries no hue of a tinted page into the series' way.
 */
function restGrey(page: string, ink: string): string {
  const darker = lum(ink) < lum(page);
  for (let i = 0; i <= 255; i++) {
    const v = (darker ? 255 - i : i) / 255;
    const grey = toHex([v, v, v]);
    const onTextSide = darker ? lum(grey) < lum(page) : lum(grey) > lum(page);
    if (onTextSide && contrastRatio(grey, page) >= CHART_CONTRAST) return grey;
  }
  return ink;
}

/** Whether `c` is a colour of its own beside the series before it: not grey, another hue. */
const ownHue = (c: string, series: readonly string[]) =>
  chroma(c) >= GREYISH && series.every((s) => chroma(s) < GREYISH || hueGap(c, s) >= HUE_GAP);

/** Whether `c` stands apart from every colour in `others`, in every vision. */
const apart = (c: string, others: readonly Appearance[]) => {
  const own = appearance(c);
  return others.every((o) =>
    CHART_VISIONS.every((v) => between(own[v], o[v]) >= CHART_DISTANCE[v])
  );
};

/**
 * The chart colours of one palette: each chosen one as it is, each absent one derived, in this
 * order. The rest is the grey between page and text closest to the page that reaches 3:1, so it
 * recedes in both modes. Series 1 is the primary colour, series 2 the accent, series 3 another
 * colour of the palette; each brought onto the page, and each taken only when it is a colour (not
 * a grey) and stands apart from the slots before it, else the next candidate: the other colours of
 * the palette, series 1 turned round the colour wheel, then the spare hues. The accent is the link
 * colour, else series 1. Pure, so the renderer and the check read the same colours.
 */
export function chartColours(p: Palette): Record<ChartColour, string> {
  const page = p.body.background;
  const ink = p.body.foreground;
  const chosen = p.chart ?? {};
  const own = [
    p.primary,
    p.accent,
    ...(p.cardAccents ?? []),
    ...(p.ctaHighlight ? [p.ctaHighlight] : []),
    ...(p.campaignForm ? [p.campaignForm] : []),
    p.warning,
  ]
    .map(colourful)
    .concat(p.link, p.focus);
  // The first step of the first candidate that is a colour of another hue and stands apart; a
  // candidate keeps its hue and only grows a little darker or lighter, so series 1 is the brand
  // colour in both modes. Only when no candidate has another hue may a shade of one already
  // taken stand in (a palette of one brand colour on a page few colours reach 3:1 on).
  const first = (
    candidates: readonly string[],
    rest: string,
    series: readonly string[],
    fallback: string
  ) => {
    const others = [rest, ...series].map(appearance);
    const fits = (c: string) => chroma(c) >= GREYISH && apart(c, others);
    const tried: string[] = [];
    for (const candidate of candidates)
      for (const step of onPage(candidate, page, ink)) {
        if (fits(step) && ownHue(step, series)) return step;
        tried.push(step);
      }
    return tried.find(fits) ?? fallback;
  };

  const rest = chosen.rest ?? restGrey(page, ink);
  const series1 =
    chosen.series1 ?? first([colourful(p.primary), p.link, ...own, ...SPARE_HUES], rest, [], ink);
  const turns = TURNS.map((d) => turned(series1, d));
  const series2 =
    chosen.series2 ??
    first([colourful(p.accent), ...own, ...turns, ...SPARE_HUES], rest, [series1], ink);
  const series3 =
    chosen.series3 ?? first([...own, ...turns, ...SPARE_HUES], rest, [series1, series2], ink);
  const accent = chosen.accent ?? first([p.link, series1], rest, [], series1);
  return { series1, series2, series3, rest, accent };
}

// -- the check ------------------------------------------------------------------------------------

/** One slot on the page. */
export const ChartContrast = z.object({
  colour: z.enum(CHART_COLOURS),
  value: z.string(),
  /** Whether the site chose it; a derived colour is reported, never refused. */
  chosen: z.boolean(),
  /** Rounded to two decimals for display; `passes` used the exact value. */
  ratio: z.number(),
  required: z.number(),
  passes: z.boolean(),
});
export type ChartContrast = z.infer<typeof ChartContrast>;

/** One pair, in the vision where it comes closest to (or falls furthest below) its threshold. */
export const ChartDistinction = z.object({
  a: z.enum(CHART_COLOURS),
  b: z.enum(CHART_COLOURS),
  /** Whether the site chose at least one of the two. */
  chosen: z.boolean(),
  vision: z.enum(CHART_VISIONS),
  /** OKLab distance ×100 in that vision, rounded to one decimal; `passes` used the exact value. */
  distance: z.number(),
  required: z.number(),
  passes: z.boolean(),
});
export type ChartDistinction = z.infer<typeof ChartDistinction>;

/** The chart colours of one colour scheme, as the chart block draws them, and their check. */
export const ChartPaletteReport = z.object({
  mode: z.enum(THEME_MODES),
  colours: z.object({
    series1: z.string(),
    series2: z.string(),
    series3: z.string(),
    rest: z.string(),
    accent: z.string(),
  }),
  contrast: z.array(ChartContrast),
  distinctions: z.array(ChartDistinction),
});
export type ChartPaletteReport = z.infer<typeof ChartPaletteReport>;

/** The chart colours of one palette and how they do on the page and beside one another. */
export function checkChartPalette(mode: ThemeMode, p: Palette): ChartPaletteReport {
  const colours = chartColours(p);
  const isChosen = (c: ChartColour) => p.chart?.[c] !== undefined;
  const contrast = CHART_COLOURS.map((colour) => {
    const ratio = contrastRatio(colours[colour], p.body.background);
    return {
      colour,
      value: colours[colour],
      chosen: isChosen(colour),
      ratio: Math.round(ratio * 100) / 100,
      required: CHART_CONTRAST,
      passes: ratio >= CHART_CONTRAST,
    };
  });
  const distinctions = CHART_PAIRS.map(([a, b]) => {
    // The vision with the least room above its threshold names the pair.
    const room = (v: ChartVision) => chartDistance(colours[a], colours[b], v) - CHART_DISTANCE[v];
    const vision = CHART_VISIONS.reduce((worst, v) => (room(v) < room(worst) ? v : worst));
    const distance = chartDistance(colours[a], colours[b], vision);
    return {
      a,
      b,
      chosen: isChosen(a) || isChosen(b),
      vision,
      distance: Math.round(distance * 10) / 10,
      required: CHART_DISTANCE[vision],
      passes: distance >= CHART_DISTANCE[vision],
    };
  });
  return { mode, colours, contrast, distinctions };
}

/**
 * The refusals of a chart palette: one per chosen colour below 3:1 and one per pair with a chosen
 * colour that does not stand apart, at the chosen colour's path. A derived colour that falls short
 * is in the report and refuses nothing.
 */
export function chartPaletteIssues(
  report: ChartPaletteReport
): { path: string; message: string; params?: Record<string, string> }[] {
  const at = (colour: ChartColour) => `palettes.${report.mode}.chart.${colour}`;
  return [
    ...report.contrast
      .filter((c) => c.chosen && !c.passes)
      .map((c) => ({ path: at(c.colour), message: 'theme.chart.contrast-too-low' })),
    ...report.distinctions
      .filter((d) => d.chosen && !d.passes)
      .map((d) => {
        // The path is a colour the site chose; the other one of the pair goes in the params.
        const [own, other] = report.contrast.find((c) => c.colour === d.b)?.chosen
          ? [d.b, d.a]
          : [d.a, d.b];
        return {
          path: at(own),
          message: 'theme.chart.indistinct',
          params: { with: other, vision: d.vision },
        };
      }),
  ];
}
