// Where a theme's corner goes on a rendered page (docs/reference/theme.md § In CSS): a surface
// takes all of it, a field or a button follows up to 12 px, and a pill button stays a pill. A
// control is known by its element, not by a list of classes, so one that is added later and
// reads the corner of the surfaces is named on the first page that shows it. The page's theme
// stylesheet makes way for the one a site with that theme gets; a corner under the limit catches
// a control that reads the limit without falling back on the theme's own corner.
// Rejected: a site of its own with round corners, which shows only the controls someone thought
// of putting on it, and screenshots, which do not say what a corner should have been.
import { DEFAULT_THEME, THEME_RANGES } from '@mycel/core';
import type { Page } from '@playwright/test';
import { themeCss } from '../../../src/lib/theme/tokens';

const CONTROL_MAX = 12;
const THEMES = [
  { radius: 8, buttonShape: 'theme' },
  { radius: THEME_RANGES.radius.max, buttonShape: 'theme' },
  { radius: THEME_RANGES.radius.max, buttonShape: 'pill' },
] as const;

/** What a visitor operates, apart from the browser's own checkbox and radio and the honeypot. */
const CONTROLS =
  'button, input:not([type="hidden"], [type="checkbox"], [type="radio"], .hp *), select, ' +
  'textarea, summary, label, .button, .site-header a';
/** A button of the theme, with its class or known by what it does: a form's own button once lacked
 *  the class, and with it the pill. */
const BUTTONS = '.button, button[type="submit"]';
/** Panels and cards, not a story without a frame; the play button lies over the whole picture and
 *  has its corners. */
const SURFACES =
  '.overview-card:not(.recent-story), .campaign-action, .form-card, .cta-card, .site-dropdown, ' +
  '.video-play';

/** Every control and surface with another corner than its theme gives it, in words. */
export async function cornerProblems(page: Page): Promise<string[]> {
  const problems: string[] = [];
  for (const { radius, buttonShape } of THEMES)
    problems.push(
      ...(await page.evaluate(
        ({ css, radius, control, pill, controls, buttons, surfaces }) => {
          const link = document.querySelector<HTMLLinkElement>('link[href*="/_theme/"]')!;
          const sheet = new CSSStyleSheet();
          sheet.replaceSync(css);
          link.sheet!.disabled = true;
          document.adoptedStyleSheets.push(sheet);
          // Corners are in rem: read them back at the default text size.
          const scale = parseFloat(getComputedStyle(document.documentElement).fontSize) / 16;
          const corners = (e: Element) => {
            const s = getComputedStyle(e);
            return [
              s.borderStartStartRadius,
              s.borderStartEndRadius,
              s.borderEndEndRadius,
              s.borderEndStartRadius,
            ].map((c) => (c.endsWith('%') ? Infinity : Math.round(parseFloat(c) / scale)));
          };
          const found: string[] = [];
          const check = (e: Element, right: (corner: number) => boolean, wanted: string) => {
            const all = [...new Set(corners(e))];
            if (all.every(right)) return;
            const classes = [...e.classList].filter((c) => !c.startsWith('svelte-'));
            const name = [e.localName, ...classes].join('.');
            found.push(
              `${name} has ${all.join(' and ')} px, not ${wanted}, at radius ${radius}` +
                (pill ? ' with pill buttons' : '')
            );
          };
          // A disc or a pill by its own rule, such as an arrow of a carousel.
          const round = (corner: number) => corner > 100;
          const all = [...document.querySelectorAll(controls)].filter((e) => !e.matches(surfaces));
          for (const e of all)
            if (e.matches(buttons))
              if (pill) check(e, round, 'a pill');
              else check(e, (c) => c === control, `${control}`);
            else if (e.matches('input, select, textarea'))
              check(e, (c) => c === control || round(c), `${control}`);
            else check(e, (c) => c === 0 || c === control || round(c), `${control}`);
          const panels = document.querySelectorAll(surfaces);
          for (const e of panels) check(e, (c) => c === radius, `${radius}`);
          if (!all.length || !panels.length) found.push('no control or no surface to measure');
          document.adoptedStyleSheets.pop();
          link.sheet!.disabled = false;
          return found;
        },
        {
          css: themeCss({ ...DEFAULT_THEME, radius, buttonShape }),
          radius,
          control: Math.min(radius, CONTROL_MAX),
          pill: buttonShape === 'pill',
          controls: CONTROLS,
          buttons: BUTTONS,
          surfaces: SURFACES,
        }
      ))
    );
  return [...new Set(problems)];
}
