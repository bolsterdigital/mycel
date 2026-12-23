// The chart block's stylesheet (MY-324 PR B) carries the chart core's role rules verbatim, so the
// classes the SVG gets and the rules that colour them cannot drift apart after a new copy of the
// core. Every variable those rules read is set: the five colour slots by the theme stylesheet
// (PR C), the rest for the block, and none of them as a tenant value in this file.
import { readFileSync } from 'node:fs';
import { colourCss } from '@mycel/chart';
import { CHART_GRID_INK, CHART_LINE_INK, DEFAULT_THEME, chartImageColours } from '@mycel/core';
import { describe, expect, it } from 'vitest';
import { themeCss } from './tokens.js';

const css = readFileSync(new URL('./blocks/chart.css', import.meta.url), 'utf8');

describe('chart.css', () => {
  it('holds colourCss() of @mycel/chart as generated', () => {
    const generated = /--- generated: [^\n]*\n([\s\S]*)\n\/\* --- end generated --- \*\//.exec(css);
    // Compared without whitespace: Prettier lays the rules out over lines, the core writes one each.
    const flat = (text: string) => text.replace(/\s+/g, '');
    expect(flat(generated?.[1] ?? '')).toBe(flat(colourCss()));
  });

  it('sets every variable the role rules read, in the default and the forced-colours block', () => {
    const read = new Set(
      [...colourCss().matchAll(/var\((--chart-[a-z0-9-]+)\)/g)].map((m) => m[1]!)
    );
    const [base, forced] = css.split('@media (forced-colors: active)');
    const theme = themeCss(DEFAULT_THEME);
    const [light, dark] = theme.split('@media (prefers-color-scheme: dark)');
    const slots = /^--chart-(series-\d|rest|accent)$/;
    for (const name of read) {
      if (slots.test(name)) {
        expect(light, name).toContain(`${name}: #`);
        expect(dark, name).toContain(`${name}: #`);
        expect(base, name).not.toContain(`${name}:`);
      } else expect(base, name).toContain(`${name}:`);
      expect(forced, name).toContain(`${name}:`);
    }
    expect([...read].filter((n) => slots.test(n))).toHaveLength(5);
    expect(css).not.toMatch(/#[0-9a-f]{3,6}\b/i);
  });

  it('has the colours of the chart as an image: the same caption colour and line mixes', () => {
    const base = readFileSync(new URL('./base.css', import.meta.url), 'utf8');
    const ink = (share: number) =>
      `color-mix(in srgb, var(--color-body-fg) ${Math.round(share * 100)}%, var(--color-body-bg))`;
    expect(css).toContain(`--chart-line: ${ink(CHART_LINE_INK)};`);
    expect(css).toContain('--chart-grid: var(--color-rule);');
    expect(base).toContain(`--color-rule: ${ink(CHART_GRID_INK)};`);
    const [light] = themeCss(DEFAULT_THEME).split('@media (prefers-color-scheme: dark)');
    const image = chartImageColours(DEFAULT_THEME);
    expect(css).toContain('--chart-muted: var(--color-caption-fg);');
    expect(light).toContain(`--color-caption-fg: ${image.muted};`);
    expect(light).toContain(`--chart-series-1: ${image.slots.series1};`);
  });
});
