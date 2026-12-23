// WCAG 2.2 relative luminance and contrast of opaque `#RRGGBB` colours, and mixing two of them: the
// arithmetic every check of a theme shares, the role pairs (`contrast.ts`) and the chart colours
// (`chart-palette.ts`), in a module of its own so neither imports the other. The caption colour is
// here because the site's stylesheet and the chart as an image (`chart-image.ts`) both draw it. Rejected: a copy in each (two formulas that may
// one day disagree about the same pair).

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
 * Captions are quieter than the surrounding text (P185-79): move the foreground towards the
 * actual background by up to a quarter of the way. A pair with no contrast to spare keeps its
 * original foreground. Here and not with `color-mix` in the stylesheet, which
 * cannot know the result's contrast.
 */
export function captionForeground(foreground: string, background: string): string {
  const step = Array.from({ length: 26 }, (_, i) => (25 - i) / 100).find(
    (t) => contrastRatio(mixColours(foreground, background, t), background) >= 4.6
  );
  return step ? mixColours(foreground, background, step) : foreground;
}
