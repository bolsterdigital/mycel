// The gallery flows of the image that opens larger (`static/_image/lightbox.js`), for media.spec.ts.

import { expect, type Page } from '@playwright/test';

/**
 * One finger over the enlarged photo, from its middle. Touch input as the browser gets it from a
 * screen, so `touch-action` decides here too who the gesture belongs to: without it the browser
 * takes the finger for its own scrolling and the script never sees it lift.
 */
export async function swipe(page: Page, dx: number, dy = 0): Promise<void> {
  // While the photo grows from the page the browser's snapshot lies over the dialog, and gets the
  // finger.
  await expect(page.locator('.lightbox-shared-image')).toHaveCount(0);
  const box = (await page.locator('.lightbox-stage').boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const cdp = await page.context().newCDPSession(page);
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', part = 0) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: type === 'touchEnd' ? [] : [{ x: x + dx * part, y: y + dy * part }],
    });
  await send('touchStart');
  for (const part of [0.25, 0.5, 0.75, 1]) await send('touchMove', part);
  await send('touchEnd');
  await cdp.detach();
}

/** Opens and closes a gallery image from the keyboard, with view transitions or without them. */
export async function exerciseKeyboardLightbox(
  page: Page,
  path: string,
  mode: 'animated' | 'unsupported'
): Promise<void> {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const captures: string[][] = [];
  if (mode === 'unsupported') {
    await page.addInitScript(() => {
      Object.defineProperty(document, 'startViewTransition', { value: undefined });
    });
  } else {
    await page.exposeFunction('recordLightboxCapture', (names: string[]) => captures.push(names));
    await page.addInitScript(() => {
      const start = document.startViewTransition.bind(document);
      document.startViewTransition = (update) => {
        const transition = start(update);
        void transition.ready.then(() => {
          const group = document.getAnimations().find((animation) => {
            return (
              (animation.effect as KeyframeEffect).pseudoElement ===
              '::view-transition-group(lightbox-image)'
            );
          });
          const root = document.documentElement;
          const effect = group?.effect;
          const widths =
            effect instanceof KeyframeEffect
              ? effect.getKeyframes().map((frame) => String(frame['width']))
              : [];
          return Reflect.get(
            window,
            'recordLightboxCapture'
          )([
            ...widths,
            getComputedStyle(root, '::view-transition-old(lightbox-image)').display,
            getComputedStyle(root, '::view-transition-new(lightbox-image)').display,
          ]);
        });
        return transition;
      };
    });
  }
  await page.goto(path);
  const link = page.locator('section.gallery a.enlarge').first();
  const dialog = page.getByRole('dialog', { name: 'Beeld groter bekijken' });
  const named = page.locator('.lightbox-shared-image');
  const capturedWidth = expect.stringMatching(/^\d+(\.\d+)?px$/);
  await link.focus();
  // Only a loaded thumbnail animates; the test below opens one that is still loading.
  await expect
    .poll(() =>
      link.locator('img').evaluate((i: HTMLImageElement) => (i.complete ? i.naturalWidth : 0))
    )
    .toBeGreaterThan(0);
  await page.keyboard.press('Enter');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Sluiten' })).toBeFocused();
  if (mode === 'animated') {
    await expect.poll(() => captures[0]).toEqual([capturedWidth, capturedWidth, 'none', 'block']);
    expect(parseFloat(captures[0]![0]!)).toBeLessThan(parseFloat(captures[0]![1]!));
  }
  await expect(named).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(link).toBeFocused();
  if (mode === 'animated') {
    await expect.poll(() => captures[1]).toEqual([capturedWidth, capturedWidth, 'block', 'none']);
    expect(parseFloat(captures[1]![0]!)).toBeGreaterThan(parseFloat(captures[1]![1]!));
  }
  await expect(named).toHaveCount(0);
}

/**
 * Opens a gallery image before its lazy thumbnail is in. The image in the dialog has no
 * size yet, so an animation would shrink the picture to nothing: the dialog opens and closes at
 * once, and animates again when the image has loaded. The images are held here, because on a fast
 * machine the race shows up once in ten to twenty runs.
 */
export async function exerciseLoadingLightbox(page: Page, path: string): Promise<void> {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.addInitScript(() => {
    const start = document.startViewTransition.bind(document);
    document.startViewTransition = (update) => {
      document.documentElement.dataset['animated'] = '';
      return start(update);
    };
  });
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/w\d+\.(avif|webp)$/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto(path, { waitUntil: 'domcontentloaded' });
  const link = page.locator('section.gallery a.enlarge').first();
  const dialog = page.getByRole('dialog', { name: 'Beeld groter bekijken' });
  const animated = page.locator('html[data-animated]');
  // The script is a module: its listener is there once its stylesheet link is.
  await expect(page.locator('link[href$="/_image/lightbox.css"]')).toHaveCount(1);
  await link.focus();
  await page.keyboard.press('Enter');
  await expect(dialog.getByRole('button', { name: 'Sluiten' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(link).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeVisible();
  await expect(animated).toHaveCount(0);
  release();
  await expect
    .poll(async () => (await dialog.locator('img.lightbox-image').boundingBox())?.width ?? 0)
    .toBeGreaterThan(0);
  // Loaded by now, so closing animates again.
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(animated).toHaveCount(1);
}
