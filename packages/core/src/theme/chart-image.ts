// The colours a chart is drawn in when it is an image: a PNG in a mail or a link preview
// cannot follow the reader's colour scheme or a stylesheet, so it takes the light palette's values
// once. They are the ones the site's chart gets: the slots from `chartColours`, the caption colour
// the theme stylesheet writes, and the two line mixes of `theme/blocks/chart.css` (45% of the text)
// and `--color-rule` in `base.css` (22%). A web test holds those percentages to the stylesheets.
// Rejected: reading the CSS in the adapter (an adapter would depend on a front), and a fixed
// neutral palette (the image would not look like the site it came from).

import { chartColours, type ChartColour } from './chart-palette.js';
import { captionForeground, mixColours } from './colour.js';
import type { ResolvedTheme } from './model.js';

/** How much of the text colour a line and a grid line keep over the page. */
export const CHART_LINE_INK = 0.45;
export const CHART_GRID_INK = 0.22;

/** Every colour of a chart image, as `#rrggbb`. */
export interface ChartImageColours {
  surface: string;
  ink: string;
  muted: string;
  line: string;
  grid: string;
  slots: Record<ChartColour, string>;
}

/** The light colours of a resolved theme for a chart image. */
export function chartImageColours(theme: Pick<ResolvedTheme, 'palettes'>): ChartImageColours {
  const p = theme.palettes.light;
  const { background: surface, foreground: ink } = p.body;
  return {
    surface,
    ink,
    muted: captionForeground(p.muted.foreground, surface),
    line: mixColours(surface, ink, CHART_LINE_INK),
    grid: mixColours(surface, ink, CHART_GRID_INK),
    slots: chartColours(p),
  };
}
