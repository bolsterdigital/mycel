// What the chart core draws a site's chart with (MY-324 PR B). The colours here are only the hex
// fallback in the SVG: every coloured element also carries a class by its role, and
// `theme/blocks/chart.css` ties those classes to variables derived from the site's theme, light
// and dark, and to system colours under forced colours. The fonts are a fallback too: the CSS sets
// the site's own. Rejected: the theme's hexes in the render model (six callers of
// `resolveDocument` would have to load the theme, and the CSS wins over them anyway); PR C
// (MY-324) adds the site's own series colours as theme values behind the same variables.
import type { ChartLanguage, ChartTokens } from '@mycel/chart';

export const CHART_TOKENS: ChartTokens = {
  scheme: 'light',
  surface: '#ffffff',
  ink: '#1a1a1a',
  muted: '#595959',
  line: '#8c8c8c',
  grid: '#e3e3e3',
  slots: {
    'series-1': '#1d4ed8',
    'series-2': '#c2410c',
    'series-3': '#404040',
    rest: '#9e9e9e',
    accent: '#7c3aed',
  },
  headingFont: 'system-ui, sans-serif',
  textFont: 'system-ui, sans-serif',
  headingWeight: 700,
  dataRadius: 2,
  surfaceRadius: 6,
  // Generous: a site's own letter, set by the CSS, may run wider than the estimate.
  headingCharWidth: 0.64,
  textCharWidth: 0.58,
};

/** The copy words numbers and its fixed phrases in Dutch and English; another locale reads as English. */
export const chartLanguage = (locale: string): ChartLanguage =>
  locale === 'nl' || locale.startsWith('nl-') ? 'nl' : 'en';
