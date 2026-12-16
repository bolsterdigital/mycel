// The chart colours of a theme (MY-324 PR C): every preset derives a palette that passes, a
// chosen colour is kept and checked, a hostile choice is refused with one message per pair, and a
// derived colour that falls short refuses nothing (a stored theme keeps parsing).
import { describe, expect, it } from 'vitest';
import {
  CHART_COLOURS,
  CHART_DISTANCE,
  CHART_PAIRS,
  chartColours,
  chartDistance,
  checkChartPalette,
} from './chart-palette.js';
import { contrastRatio } from './colour.js';
import { checkTheme, Theme } from './contrast.js';
import { THEME_MODES, type Palette } from './model.js';
import { DEFAULT_THEME, THEME_PRESETS } from './presets.js';

const THEMES = { default: DEFAULT_THEME, ...THEME_PRESETS };
const light = DEFAULT_THEME.palettes.light;
const withChart = (p: Palette, chart: Palette['chart']): Palette => ({ ...p, chart });

describe('the distance arithmetic', () => {
  it('matches the palette validator: red and green apart in normal vision, close for deutans', () => {
    // Reference values of the dataviz validator (Machado 2009, OKLab ×100) for this pair.
    expect(chartDistance('#d62728', '#2ca02c', 'normal')).toBeCloseTo(33.77, 1);
    expect(chartDistance('#d62728', '#2ca02c', 'deutan')).toBeCloseTo(3.89, 1);
    expect(chartDistance('#d62728', '#2ca02c', 'tritan')).toBeCloseTo(34.67, 1);
    expect(chartDistance('#2d6cb5', '#2d6cb5', 'protan')).toBe(0);
  });
});

describe('derived chart colours', () => {
  for (const [name, theme] of Object.entries(THEMES))
    for (const mode of THEME_MODES)
      it(`${name} ${mode}: every slot reaches 3:1 and every pair stands apart in four visions`, () => {
        const report = checkChartPalette(mode, theme.palettes[mode]);
        expect(report.contrast.filter((c) => !c.passes)).toEqual([]);
        expect(report.distinctions.filter((d) => !d.passes)).toEqual([]);
        expect(report.distinctions).toHaveLength(CHART_PAIRS.length);
        expect([...report.contrast, ...report.distinctions].every((x) => !x.chosen)).toBe(true);
      });

  it('makes series 1 the primary colour when it already reaches 3:1 on the page', () => {
    expect(chartColours(light).series1).toBe(light.primary.background);
  });

  it('keeps the rest a neutral grey just past 3:1, so it recedes in light and dark', () => {
    for (const mode of THEME_MODES) {
      const p = DEFAULT_THEME.palettes[mode];
      const { rest } = chartColours(p);
      expect(rest.slice(1, 3)).toBe(rest.slice(3, 5));
      expect(rest.slice(3, 5)).toBe(rest.slice(5, 7));
      expect(contrastRatio(rest, p.body.background)).toBeGreaterThanOrEqual(3);
      expect(contrastRatio(rest, p.body.background)).toBeLessThan(3.1);
    }
  });

  it('finds three colours on a page in black and white', () => {
    const mono: Palette = {
      ...light,
      primary: { foreground: '#ffffff', background: '#111111' },
      accent: { foreground: '#111111', background: '#eeeeee' },
      warning: { foreground: '#111111', background: '#dddddd' },
      link: '#111111',
      focus: '#111111',
    };
    const report = checkChartPalette('light', mono);
    expect(report.contrast.every((c) => c.passes)).toBe(true);
    expect(report.distinctions.every((d) => d.passes)).toBe(true);
  });
});

describe('chosen chart colours', () => {
  it('keeps a chosen colour as it is and derives the others around it', () => {
    const p = withChart(light, { series1: '#0f766e' });
    const colours = chartColours(p);
    expect(colours.series1).toBe('#0f766e');
    const report = checkChartPalette('light', p);
    expect(report.contrast.find((c) => c.colour === 'series1')?.chosen).toBe(true);
    expect(report.distinctions.every((d) => d.passes)).toBe(true);
  });

  it('refuses a hostile palette with one message per failing colour and per pair', () => {
    // Red beside green (a deutan sees one colour), a series on the page (no contrast) and an
    // accent that is the grey's twin.
    const chart = {
      series1: '#d62728',
      series2: '#2ca02c',
      series3: '#f7f7f7',
      rest: '#767676',
      accent: '#777777',
    };
    const theme = {
      version: 1 as const,
      palettes: { ...DEFAULT_THEME.palettes, light: withChart(light, chart) },
    };
    const report = checkTheme(theme);
    expect(report.valid).toBe(false);
    const chartIssues = report.issues.filter((i) => i.path.startsWith('palettes.light.chart'));
    expect(chartIssues).toContainEqual({
      path: 'palettes.light.chart.series3',
      message: 'theme.chart.contrast-too-low',
    });
    expect(chartIssues).toContainEqual({
      path: 'palettes.light.chart.series2',
      message: 'theme.chart.indistinct',
      params: { with: 'series1', vision: 'deutan' },
    });
    expect(chartIssues).toContainEqual({
      path: 'palettes.light.chart.rest',
      message: 'theme.chart.indistinct',
      params: { with: 'accent', vision: 'normal' },
    });
    const failingPairs = report.chart[0]!.distinctions.filter((d) => !d.passes);
    expect(chartIssues.filter((i) => i.message === 'theme.chart.indistinct')).toHaveLength(
      failingPairs.length
    );
    const parsed = Theme.safeParse(theme);
    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues.map((i) => i.path.join('.'))).toEqual(
      chartIssues.map((i) => i.path)
    );
  });

  it('names the vision a pair fails in, and passes it at the threshold', () => {
    const report = checkChartPalette(
      'light',
      withChart(light, { series1: '#d62728', series2: '#2ca02c' })
    );
    const pair = report.distinctions.find((d) => d.a === 'series1' && d.b === 'series2')!;
    expect(pair).toMatchObject({
      vision: 'deutan',
      required: CHART_DISTANCE.deutan,
      passes: false,
    });
  });

  it('refuses nothing for a derived colour that falls short, so a stored theme keeps parsing', () => {
    // A mid-grey page: few colours reach 3:1 on it, and the derivation may not find five.
    const page: Palette = {
      ...light,
      body: { foreground: '#ffffff', background: '#767676' },
      muted: { foreground: '#ffffff', background: '#767676' },
      link: '#ffffff',
      focus: '#ffffff',
    };
    const report = checkChartPalette('light', page);
    expect(report.distinctions.some((d) => !d.passes && !d.chosen)).toBe(true);
    const theme = { version: 1 as const, palettes: { ...DEFAULT_THEME.palettes, light: page } };
    const issues = checkTheme(theme).issues.filter((i) => i.path.includes('.chart.'));
    expect(issues).toEqual([]);
    for (const c of CHART_COLOURS) expect(report.colours[c]).toMatch(/^#[0-9a-f]{6}$/);
  });
});
