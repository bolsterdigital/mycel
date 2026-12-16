// WCAG 2.2 relative luminance and contrast of opaque `#RRGGBB` colours: the arithmetic every check
// of a theme shares, the role pairs (`contrast.ts`) and the chart colours (`chart-palette.ts`), in a
// module of its own so neither imports the other. Rejected: a copy in each (two formulas that may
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
