// WCAG 2.2 relative luminance and contrast of opaque `#RRGGBB` colours, and mixing two of them: the
// arithmetic every check of a theme shares, the role pairs (`contrast.ts`) and the chart colours
// (`chart-palette.ts`), in a module of its own so neither imports the other. The caption colour is
// here because the site's stylesheet and the chart as an image (`chart-image.ts`) both draw it.
// Rejected: a copy in each (two formulas that may one day disagree about the same pair).

/** WCAG relative luminance of an opaque `#RRGGBB` colour. */
export function luminance(hex: string): number {
  const channel = (i: number) => {
    const c = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(0) + 0.7152 * channel(1) + 0.0722 * channel(2);
}

/** The contrast ratio of two colours, from 1 to 21, unrounded. */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** The colour a fraction of the way from `a` to `b` in sRGB, rounded, as CSS `color-mix` does. */
export const mixColours = (a: string, b: string, fraction: number): string =>
  '#' +
  [1, 3, 5]
    .map((i) =>
      Math.round(
        parseInt(a.slice(i, i + 2), 16) * (1 - fraction) +
          parseInt(b.slice(i, i + 2), 16) * fraction
      )
        .toString(16)
        .padStart(2, '0')
    )
    .join('');

/**
 * Whether text of a caption's size reads in `text` on `background`: at least Lc 75 in APCA. The
 * WCAG ratio cannot say so (black on a full orange is 7:1 and Lc 48), so this bounds the text's
 * luminance by the background's: one line for dark text, two for light text, each on the safe
 * side of Lc 75. Measured with `apca-w3` on 2027-01-02: a search downhill from thousands of random
 * pairs ends at Lc 75.3 for both, with no pair under 4.7:1, and about six in ten of the random
 * pairs that reach Lc 75 pass. A caption takes the quietest colour this lets through, so a limit
 * that is half a point short shows. Rejected: `apca-w3` itself (its licence is not an open one and
 * covers web content only) and a rewrite of its formula, which that licence does not allow.
 */
const readsSmall = (text: string, background: string): boolean => {
  const [ink, paper] = [luminance(text), luminance(background)];
  return ink <= 0.35 * paper - 0.225 || ink >= Math.min(0.6 + 3 * paper, 0.66 + 2 * paper);
};

/**
 * The colour of a caption, a credit and a card's facts: `start`, as quiet as text of that size may
 * be. It moves towards the background by up to a quarter of the way (P185-79), as far as it still
 * reads. A start that does not read, as the muted colour of most dark palettes, moves towards the
 * pair's text colour instead, no further than it must; where that does not read either, it is the
 * most the pair has. Here and not with `color-mix` in the stylesheet, which cannot know the
 * result's contrast. Rejected: the muted colour at 4.5:1, which a dark screen showed at Lc 35 to 48.
 */
export function captionForeground(
  start: string,
  pair: { foreground: string; background: string }
): string {
  const { foreground, background } = pair;
  for (let percent = 25; percent >= 0; percent--) {
    const quieter = mixColours(start, background, percent / 100);
    if (readsSmall(quieter, background)) return quieter;
  }
  for (let percent = 1; percent < 100; percent++) {
    const stronger = mixColours(start, foreground, percent / 100);
    if (readsSmall(stronger, background)) return stronger;
  }
  return foreground;
}

/**
 * The pair a coloured panel with running text takes: `panel` where small text reads in its
 * foreground, else `fallback`. A theme's primary pair is checked at 4.5:1 for a button's label,
 * which a full orange or green passes and a paragraph does not read on.
 */
export const readingPair = <P extends { foreground: string; background: string }>(
  panel: P,
  fallback: P
): P => (readsSmall(panel.foreground, panel.background) ? panel : fallback);

/**
 * A band inside a panel, a step darker (lighter on a dark panel): up to 7% of the way from the
 * panel to its text, as far as running text keeps its contrast on it. The panel's own colour
 * where there is none to spare.
 */
export function bandBackground(pair: { foreground: string; background: string }): string {
  const { foreground, background } = pair;
  const small = readsSmall(foreground, background);
  const step = [7, 6, 5, 4, 3, 2, 1].find((t) => {
    const band = mixColours(background, foreground, t / 100);
    return small ? readsSmall(foreground, band) : contrastRatio(foreground, band) >= 4.6;
  });
  return step ? mixColours(background, foreground, step / 100) : background;
}

/**
 * The small heading above a card's title (its section): the site's primary colour where small
 * text reads in it on that background, else the text colour. A light or middle primary (yellow,
 * cyan) is a fine panel and poor lettering.
 */
export const kickerForeground = (
  primary: string,
  pair: { foreground: string; background: string }
): string => (readsSmall(primary, pair.background) ? primary : pair.foreground);
