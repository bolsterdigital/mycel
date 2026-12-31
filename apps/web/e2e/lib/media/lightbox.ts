// The gallery flows of the image that opens larger (`static/_image/lightbox.js`), for media.spec.ts.

import { expect, type Locator, type Page } from '@playwright/test';
import { GALLERY_ROWS } from '@mycel/core';
import { expectNoAxeViolations } from '../axe';
import { layoutGate, setTextSize } from '../layout';

/** The enlarged photo in view; the others stand beside it, out of reach. */
const PHOTO = '.lightbox-slide:not([inert]) .lightbox-image';
const DIALOG = 'Beeld groter bekijken';

/** Waits until the photo at `place` fills a sideways list, which is a moment after a slide starts. */
export const expectInView = (list: Locator, place: number): Promise<void> =>
  expect
    .poll(
      () =>
        list.evaluate((el) => {
          const at = el.getBoundingClientRect().left;
          return [...el.children].findIndex(
            (photo) => Math.abs(photo.getBoundingClientRect().left - at) < 2
          );
        }),
      { intervals: [50] }
    )
    .toBe(place);

/**
 * One finger over the enlarged photo, across `part` of the strip's width: to the left below zero.
 * Touch input as the browser gets it from a screen, so the browser decides here too what the
 * gesture does. Gives how far the photo has gone along before the finger lifts. Past half the width
 * the strip goes on to the next photo, however slow the finger was. Ask for well past it: on a busy
 * machine the photo stays up to a tenth of the width behind the finger.
 *
 * The finger comes to rest before it lifts. Lifted while it moves, it throws the strip as fast as
 * the events were sent, which without time between them no finger can: Chromium's first frame then
 * lands beyond the next photo, and the strip stops at the one after. At either end the throw stays
 * alive unseen, and carries on after a key has the strip stand elsewhere.
 */
export async function swipe(page: Page, part: number): Promise<number> {
  // While the photo grows from the page the browser's snapshot lies over the dialog, and gets the
  // finger.
  await expect(page.locator('.lightbox-shared-image')).toHaveCount(0);
  const strip = (await page.locator('.lightbox-strip').boundingBox())!;
  const photo = (await page.locator(PHOTO).elementHandle())!;
  const from = (await photo.boundingBox())!.x;
  const dx = strip.width * part;
  const x = strip.x + (strip.width - dx) / 2;
  const y = strip.y + strip.height / 2;
  const cdp = await page.context().newCDPSession(page);
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', done = 0) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: type === 'touchEnd' ? [] : [{ x: x + dx * done, y }],
    });
  await send('touchStart');
  for (const done of [0.25, 0.5, 0.75, 1]) await send('touchMove', done);
  // Chromium sees that a finger stopped by a move that comes more than 40 ms after the one before,
  // so a pause alone still throws.
  await page.waitForTimeout(100);
  await send('touchMove', 0.99);
  const moved = (await photo.boundingBox())!.x - from;
  await send('touchEnd');
  await cdp.detach();
  return moved;
}

/**
 * Walks an enlarged gallery on a phone, by finger, key and button. The example's photos are repeated
 * to the most a gallery holds, each with an address of its own for its larger file and a link in
 * its caption.
 */
export async function exerciseGalleryWalk(page: Page, path: string): Promise<void> {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(path);
  await page.locator('section.gallery .gallery-list').evaluate((list, total) => {
    const photos = [...list.children];
    while (list.children.length < total)
      list.append(photos[list.children.length % photos.length]!.cloneNode(true));
    list
      .querySelectorAll<HTMLAnchorElement>('a.enlarge')
      .forEach((link, i) => (link.href += `?larger=${i + 1}`));
    // A maker or a licence can be a link, which none of the example's is.
    for (const caption of list.querySelectorAll('figcaption')) {
      const link = document.createElement('a');
      link.href = '#licence';
      link.textContent = 'CC BY 4.0';
      caption.append(' ', link);
    }
  }, GALLERY_ROWS);
  /** The photos whose larger file is loaded or on its way. */
  const larger = () =>
    page.evaluate(() =>
      performance
        .getEntriesByType('resource')
        .map(({ name }) => Number(/\?larger=(\d+)$/.exec(name)?.[1]))
        .filter(Boolean)
        .sort((a, b) => a - b)
    );
  const links = page.locator('section.gallery a.enlarge');
  await expect(links).toHaveCount(GALLERY_ROWS);
  await links.nth(1).click();
  const dialog = page.getByRole('dialog', { name: DIALOG });
  const strip = dialog.locator('.lightbox-strip');
  const photo = dialog.locator(PHOTO);
  const count = dialog.locator('.lightbox-count');
  const previous = dialog.getByRole('button', { name: 'Vorige afbeelding' });
  const next = dialog.getByRole('button', { name: 'Volgende afbeelding' });
  /** The count says photo `n`, and that one stands still in the strip. */
  const at = async (n: number) => {
    await expect(count).toHaveText(`Afbeelding ${n} van ${GALLERY_ROWS}`);
    await expectInView(strip, n - 1);
    await expect(photo).toHaveAttribute('src', new RegExp(`\\?larger=${n}$`));
  };
  await at(2);
  await expect(count).toHaveAttribute('aria-live', 'polite');
  // The photo in view and the two beside it get their larger file, the other 21 do not.
  await expect.poll(larger).toEqual([1, 2, 3]);
  await expectNoAxeViolations(page);
  expect(await larger()).toEqual([1, 2, 3]);

  // The photo goes along with the finger, and the next one stops in its place.
  const width = (await strip.boundingBox())!.width;
  expect(await swipe(page, -0.8)).toBeLessThan(-width / 2);
  await at(3);
  expect(await swipe(page, 0.8)).toBeGreaterThan(width / 2);
  await at(2);
  // At actual size the finger moves the photo within its place, and the strip stands still.
  const zoom = dialog.getByRole('button', { name: 'Ware grootte' });
  await zoom.click();
  expect(await swipe(page, -0.8)).toBeLessThan(0);
  await at(2);
  await zoom.click();
  // A screen that turns keeps the photo.
  await page.setViewportSize({ width: 844, height: 390 });
  await at(2);

  await next.click();
  await at(3);

  // A finger, a button and a key stop at either end, and a button keeps the focus there. Without
  // the slide, which takes a second and a half past twenty photos.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const [n, button, back, key, part] of [
    [GALLERY_ROWS, next, previous, 'End', -0.8],
    [1, previous, next, 'Home', 0.8],
  ] as const) {
    await page.keyboard.press(key);
    await at(n);
    await expect(button).toHaveAttribute('aria-disabled', 'true');
    await expect(back).toHaveAttribute('aria-disabled', 'false');
    await swipe(page, part);
    await at(n);
    await button.press('Enter');
    await expect(button).toBeFocused();
    await page.keyboard.press(key === 'End' ? 'ArrowRight' : 'ArrowLeft');
    await at(n);
  }
  await dialog.getByRole('button', { name: 'Sluiten' }).click();
  await expect(dialog).toBeHidden();
  // A grid has every photo in sight, so the focus goes back to the one that was opened.
  await expect(links.nth(1)).toBeFocused();
}

/** The screens a photo is enlarged on: the narrowest phone at 200% text, a phone upright and on its
 *  side, a tablet and a laptop. */
const SCREENS = [
  { width: 320, height: 568, text: '200%' },
  { width: 390, height: 844, text: '100%' },
  { width: 844, height: 390, text: '100%' },
  { width: 768, height: 1024, text: '100%' },
  { width: 1440, height: 900, text: '100%' },
] as const;

/**
 * On every screen the photo is the subject: no button lies over it, it takes the room there is, and
 * an arrow keeps 16 px from the edge of the screen. The example has a landscape and a portrait
 * photo. Beside the photo where the screen is wide, under it where it is high.
 */
export async function exerciseLightboxRoom(page: Page, paths: string[]): Promise<void> {
  for (const path of paths)
    for (const { width, height, text } of SCREENS) {
      await page.setViewportSize({ width, height });
      await page.goto(path);
      await setTextSize(page, text);
      await page.locator('section.gallery a.enlarge').first().click();
      const dialog = page.locator('dialog.lightbox');
      for (const at of [0, 1]) {
        const name = `${path}, photo ${at + 1} at ${width}x${height}, ${text}`;
        if (at) await page.keyboard.press('ArrowRight');
        await expectInView(dialog.locator('.lightbox-strip'), at);
        await layoutGate(page, name, 'dialog.lightbox');
        const found = await dialog.evaluate((box, photoSelector) => {
          const of = (el: Element) => el.getBoundingClientRect();
          const image = box.querySelector(photoSelector)!;
          const photo = of(image);
          const stage = of(image.parentElement!);
          const buttons = [...box.querySelectorAll('button')];
          const arrows = buttons.filter((b) => b.closest('.lightbox-steps')).map(of);
          const apart = (a: DOMRect, b: DOMRect) =>
            Math.max(a.left - b.right, b.left - a.right, a.top - b.bottom, b.top - a.bottom);
          return {
            buttons: buttons.filter((b) => b.checkVisibility()).length,
            nearest: Math.min(...buttons.map((b) => apart(of(b), photo))),
            edge: Math.min(
              ...arrows.flatMap((a) => [a.left, innerWidth - a.right, innerHeight - a.bottom])
            ),
            beside: arrows[0]!.right <= photo.left && photo.right <= arrows[1]!.left,
            under: arrows.every((a) => a.top >= stage.bottom),
            left: Math.min(stage.width - photo.width, stage.height - photo.height),
          };
        }, PHOTO);
        expect(found.buttons, name).toBe(4);
        expect(found.nearest, `${name}: from a button to the photo`).toBeGreaterThanOrEqual(8);
        expect(found.edge, `${name}: from an arrow to the screen's edge`).toBeGreaterThanOrEqual(
          16
        );
        expect(found[width > height ? 'beside' : 'under'], `${name}: the arrows' place`).toBe(true);
        expect(found.left, `${name}: room the photo leaves`).toBeLessThan(1);
      }
    }
}

/** A long caption at 200% text on the narrowest phone scrolls in its own place, so the photo keeps
 *  its room, and the keyboard reads it to the end. The example's second photo has one. */
export async function exerciseLongCaption(page: Page, path: string): Promise<void> {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto(path);
  await setTextSize(page, '200%');
  await page.locator('section.gallery a.enlarge').nth(1).click();
  const caption = page.locator('.lightbox-slide:not([inert]) .lightbox-caption');
  await expect(page.locator('.lightbox-count')).toHaveText('Afbeelding 2 van 2');
  await expectNoAxeViolations(page);
  // From the close button: the strip, then what scrolls in it.
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(caption).toBeFocused();
  await page.keyboard.press('End');
  await expect(page.locator('.lightbox-count')).toHaveText('Afbeelding 2 van 2');
  await page.keyboard.press('PageDown');
  await expect.poll(() => caption.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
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
  const dialog = page.getByRole('dialog', { name: DIALOG });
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
 * Opens a gallery image before its lazy thumbnail is in. There is no picture to animate yet, so the
 * dialog opens and closes at once, with the photo's room kept free, and animates again when the
 * image has loaded. The images are held here, because on a fast machine the race shows up once in
 * ten to twenty runs.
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
  const dialog = page.getByRole('dialog', { name: DIALOG });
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
  const photo = dialog.locator(PHOTO);
  const room = (await photo.boundingBox())!;
  expect(room.width).toBeGreaterThan(0);
  release();
  await expect
    .poll(() => photo.evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBeGreaterThan(0);
  expect(await photo.boundingBox()).toEqual(room);
  // Loaded by now, so closing animates again.
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(animated).toHaveCount(1);
}
