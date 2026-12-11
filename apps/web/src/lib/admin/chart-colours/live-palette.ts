// The palette of one colour scheme as the theme form holds it now (MY-324 PR C): stored values,
// overlaid by posted ones after a refused save and by picked ones while editing. The chart colours
// are derived from the role colours, so the screen checks this palette with the same core function
// as the write. Rejected: checking only the stored theme (a derived chart colour would not follow
// a primary colour picked a moment ago) and a request per pick (the check is pure and local).
import { CHART_COLOURS, THEME_ROLES, type Palette } from '@mycel/core';

const HEX = /^#[0-9a-f]{6}$/i;

/**
 * `colour(name, fallback)` reads a form field by its posted name (`light.primary.background`). A
 * code that is not a colour yet counts as the stored value; an empty chart colour is derived.
 */
export function livePalette(
  stored: Palette,
  mode: 'light' | 'dark',
  colour: (name: string, fallback: string) => string
): Palette {
  const hex = (name: string, fallback: string) => {
    const v = colour(name, fallback);
    return HEX.test(v) ? v : fallback;
  };
  const pair = (prefix: string, p: { foreground: string; background: string }) => ({
    foreground: hex(`${prefix}.foreground`, p.foreground),
    background: hex(`${prefix}.background`, p.background),
  });
  const chart = Object.fromEntries(
    CHART_COLOURS.flatMap((c) => {
      const v = colour(`${mode}.chart.${c}`, stored.chart?.[c] ?? '');
      return HEX.test(v) ? [[c, v]] : [];
    })
  );
  return {
    ...stored,
    ...Object.fromEntries(THEME_ROLES.map((r) => [r, pair(`${mode}.${r}`, stored[r])])),
    link: hex(`${mode}.link`, stored.link),
    focus: hex(`${mode}.focus`, stored.focus),
    chart,
  };
}
