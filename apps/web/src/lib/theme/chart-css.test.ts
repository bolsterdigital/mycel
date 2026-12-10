// The chart block's stylesheet (MY-324 PR B) carries the chart core's role rules verbatim, so the
// classes the SVG gets and the rules that colour them cannot drift apart after a new copy of the
// core. Every variable those rules read is set for the block, and none is a tenant value.
import { readFileSync } from 'node:fs';
import { colourCss } from '@mycel/chart';
import { describe, expect, it } from 'vitest';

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
      [...colourCss().matchAll(/var\((--chart-[a-z0-9-]+)\)/g)].map((m) => m[1])
    );
    const [base, forced] = css.split('@media (forced-colors: active)');
    for (const name of read) {
      expect(base, name).toContain(`${name}:`);
      expect(forced, name).toContain(`${name}:`);
    }
    expect(css).not.toMatch(/#[0-9a-f]{3,6}\b/i);
  });
});
