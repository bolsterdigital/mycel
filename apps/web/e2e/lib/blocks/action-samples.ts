// A public action's hover transition, sampled at five points: the CSS transitions on the element
// are paused once they run and set to 0, 25, 50, 75 and 100 % of their duration, and each sample
// reads the computed colours (also as hex through a canvas, which resolves `color-mix`), the
// text decoration and the lift (`translate`, MY-279). The spec judges the samples; this only
// reads them. Moved out of public-site.spec.ts, whose byte budget is full.
// Rejected: a wall-clock wait between samples (a busy runner finishes a 200 ms transition first).

import type { Locator, Page } from '@playwright/test';
import { forwarded } from '../login';

export interface ActionSample {
  fg: string;
  bg: string;
  fgHex: string;
  bgHex: string;
  decoration: string;
  translate: string;
  animations: number;
}

/** Hover `action` and sample its transition; the caller has moved the pointer away first. */
export async function sampleHover(action: Locator): Promise<ActionSample[]> {
  // Pause at transition start, so a busy runner cannot finish the fade before the test reads it.
  // No product duration or wall-clock wait is changed.
  await action.evaluate((el) =>
    el.addEventListener(
      'transitionrun',
      () => {
        for (const animation of el.getAnimations()) animation.pause();
      },
      { once: true }
    )
  );
  await action.hover();
  return action.evaluate(async (el) => {
    const animations = el.getAnimations();
    await Promise.all(animations.map((a) => a.ready));
    for (const a of animations) a.pause();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext('2d')!;
    const hex = (colour: string) => {
      ctx.fillStyle = colour;
      ctx.fillRect(0, 0, 1, 1);
      return (
        '#' +
        [...ctx.getImageData(0, 0, 1, 1).data]
          .slice(0, 3)
          .map((n) => n.toString(16).padStart(2, '0'))
          .join('')
      );
    };
    return [0, 0.25, 0.5, 0.75, 1].map((fraction) => {
      for (const a of animations) a.currentTime = Number(a.effect!.getTiming().duration) * fraction;
      const css = getComputedStyle(el);
      return {
        fg: css.color,
        bg: css.backgroundColor,
        fgHex: hex(css.color),
        bgHex: hex(css.backgroundColor),
        decoration: css.textDecorationLine,
        translate: css.translate,
        animations: animations.length,
      };
    });
  });
}

/** Ink and fill of a button. */
const pair = (button: Locator) =>
  button.evaluate((el) => {
    const css = getComputedStyle(el);
    return [css.color, css.backgroundColor];
  });

/** That pair at rest and then with the pointer on the button. Under reduced motion it changes at
 *  once, so a button that does not answer is read as such and not as one still on its way. */
export async function restAndHover(button: Locator): Promise<[string[], string[]]> {
  await button.page().emulateMedia({ reducedMotion: 'reduce' });
  const rest = await pair(button);
  await button.hover();
  const pointed = await pair(button);
  await button.page().emulateMedia({ reducedMotion: null });
  return [rest, pointed];
}

/** That pair on a touch screen: at rest, under the `:hover` a finger leaves behind when the page
 *  stays, and while it presses. Rejected: a real tap under an incomplete form. The header can take
 *  a second row when the fonts arrive, and Chromium's message about the empty field takes the hover
 *  away for a moment, so what the test read was a matter of timing. */
export async function onTouchScreen(page: Page, selector: string) {
  const touch = await page
    .context()
    .browser()!
    .newContext({
      hasTouch: true,
      isMobile: true,
      viewport: { width: 390, height: 844 },
      reducedMotion: 'reduce',
      extraHTTPHeaders: forwarded(),
    });
  try {
    const phone = await touch.newPage();
    await phone.goto(page.url());
    const cdp = await touch.newCDPSession(phone);
    await cdp.send('DOM.enable');
    await cdp.send('CSS.enable');
    const { root } = await cdp.send('DOM.getDocument');
    const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector });
    const under = async (...forcedPseudoClasses: string[]) => {
      await cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses });
      return pair(phone.locator(selector));
    };
    return { rest: await under(), left: await under('hover'), pressed: await under('active') };
  } finally {
    await touch.close();
  }
}
