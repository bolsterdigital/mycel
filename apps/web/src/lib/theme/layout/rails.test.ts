// The rails are numbers in two languages: rails.ts for `sizes`, the lightbox and the browser tests,
// base.css for the page. Rejected: generating the declarations, a build step for three numbers.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FRAME_REM, GUTTER_REM, HALF_GAP_REM, TITLE_REM, WIDE_REM } from './rails.js';

const css = readFileSync(new URL('../base.css', import.meta.url), 'utf8');

describe('the rails', () => {
  it('are the same numbers in rails.ts and in base.css', () => {
    const declared = [...css.matchAll(/--(\w+)-width: ([\d.]+)rem;/g)].map(([, rail, rem]) => [
      rail,
      Number(rem),
    ]);
    expect(Object.fromEntries(declared)).toEqual({
      frame: FRAME_REM,
      wide: WIDE_REM,
      title: TITLE_REM,
    });
  });

  it('share one gutter formula, in the units of the screen and of the page', () => {
    const { min, max } = GUTTER_REM;
    for (const unit of ['vw', 'cqi'])
      expect(css).toContain(`--gutter: clamp(min(${min}rem, 4${unit}), 3.125${unit}, ${max}rem);`);
  });

  it('share the gap between the halves of the frame', () => {
    const page = readFileSync(new URL('./wide-page.css', import.meta.url), 'utf8');
    const { min, max } = HALF_GAP_REM;
    expect(page).toContain(`--half-gap: clamp(${min}rem, 4.5cqi, ${max}rem);`);
  });
});
