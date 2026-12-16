// `site.theme.check` (ADR 013 consequences): the contrast report an editor shows live and an agent
// calls before proposing colours, with the chart colours' palette check beside it (MY-324). A query without storage: it checks a draft before
// `site.theme.update` stores it, and both parse with `Theme`, the same check. A shape error (a colour
// that is not `#RRGGBB`, a size out of range) is `invalid_input`; a well-formed theme whose
// contrast fails is a report with `valid: false`, so the editor can explain it.

import { z } from 'zod';
import { defineUseCase } from '../registry.js';
import { ThemeReport, checkTheme } from './contrast.js';
import { ThemeInput } from './model.js';
import { DEFAULT_THEME } from './presets.js';

export const checkThemeUseCase = defineUseCase({
  name: 'site.theme.check',
  kind: 'query',
  description:
    'Check the contrast of a theme in light and dark mode, and the chart colours: every chart colour at 3:1 on the page and the ones side by side apart in normal vision and three colour vision deficiencies. Reports every pair, the chart colours chosen or derived, and which ones fail, without storing anything.',
  requires: 'content:read',
  input: z.object({ theme: ThemeInput }).strict(),
  output: ThemeReport,
  examples: [
    { input: { theme: DEFAULT_THEME }, note: 'The default theme: every pair passes.' },
    {
      input: {
        theme: {
          palettes: {
            light: {
              ...DEFAULT_THEME.palettes.light,
              primary: { foreground: '#ffffff', background: '#f2c14e' },
            },
            dark: DEFAULT_THEME.palettes.dark,
          },
        },
      },
      note: 'White on yellow: valid is false and the issue names palettes.light.primary.',
    },
    {
      input: {
        theme: {
          palettes: {
            light: {
              ...DEFAULT_THEME.palettes.light,
              chart: { series1: '#d62728', series2: '#2ca02c' },
            },
            dark: DEFAULT_THEME.palettes.dark,
          },
        },
      },
      note: 'Red beside green as chart series: valid is false, with theme.chart.indistinct at palettes.light.chart.series2 for deuteranopia.',
    },
    { input: { theme: { headingFont: 'mycel-serif', baseSize: 20 } } },
  ],
  handler: async (_ctx, { theme }) => checkTheme(theme),
});
