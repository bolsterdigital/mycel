// A gallery's carousel on the site (`static/_image/carousel.js`, `theme/blocks/gallery.css`): a list
// that scrolls by itself without a script, with buttons and a count when there is one. The block's
// example is the fixture: a landscape photo, a decorative portrait and a landscape photo.

import { expect, type Page } from '@playwright/test';
import { expectNoAxeViolations } from '../axe';
import { NARROW, layoutGate, setTextSize } from '../layout';
import { isA11y } from '../project';
import { swipe } from './lightbox';

const PATH = '/probe/blok-gallery-carousel-content';

/** How far the words under a block's photos stand from the photo's edges, each distance once: the
 *  caption from the left one, the credit from the right one. The measure is one full image, whose
 *  figure is added here with the gallery's own caption. */
const captionInsets = (page: Page, frame: boolean) =>
  page.evaluate((inFrame) => {
    const main = document.querySelector<HTMLElement>('main.page')!;
    if (inFrame) main.dataset.layout = 'frame';
    const gallery = main.querySelector('section.gallery.width-full')!;
    const single = document.createElement('figure');
    single.className = 'block image width-full';
    single.append(gallery.querySelector('figcaption')!.cloneNode(true));
    main.append(single);
    const insets = (block: Element) => {
      const found = [...block.querySelectorAll('figcaption')].flatMap((caption) => {
        const photo = caption.parentElement!.getBoundingClientRect();
        const words = caption.querySelector('.caption-text')!.getBoundingClientRect();
        const credit = caption.querySelector('.credit')!.getBoundingClientRect();
        return [words.left - photo.left, photo.right - credit.right];
      });
      return [...new Set(found.map(Math.round))];
    };
    const measured = { gallery: insets(gallery), single: insets(single) };
    single.remove();
    delete main.dataset.layout;
    return measured;
  }, frame);

/** Over the full width the words under a gallery keep off the screen's edge as they do under one
 *  image; in the frame layout a carousel's stand on its line and a grid's keep the gutter. */
async function expectCaptionsOffTheEdge(page: Page): Promise<void> {
  for (const variant of ['carousel', 'grid']) {
    await page.goto(`/probe/blok-gallery-${variant}-full`);
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const name = `${variant} at ${width}px`;
      const reading = await captionInsets(page, false);
      expect(reading.single, name).toHaveLength(1);
      expect(reading.single[0], name).toBeGreaterThan(0);
      expect(reading.gallery, name).toEqual(reading.single);
      const frame = await captionInsets(page, true);
      expect(frame.gallery, `${name}, frame`).toEqual(
        variant === 'carousel' ? frame.single : reading.single
      );
    }
  }
}

export async function exerciseCarousel(page: Page): Promise<void> {
  await page.setViewportSize(NARROW);
  await page.goto(PATH);
  await layoutGate(page);
  const list = page.getByRole('list', { name: 'Fotocarrousel' });
  const photos = list.getByRole('listitem');
  const controls = page.locator('.carousel-controls');
  /** The one photo that fills the list, by its place. */
  const inView = () =>
    list.evaluate((el) => {
      const at = el.getBoundingClientRect().left;
      return [...el.children].findIndex((li) => Math.abs(li.getBoundingClientRect().left - at) < 2);
    });
  await expect(photos).toHaveCount(3);
  await expect.poll(inView).toBe(0);

  if (!isA11y()) {
    // No button that does nothing; the list scrolls and a photo opens its larger file.
    await expect(controls).toBeHidden();
    await list.focus();
    await page.keyboard.press('ArrowRight');
    await expect.poll(inView).toBe(1);
    await photos.nth(2).getByRole('link').first().click();
    await expect(page).toHaveURL(/\/w\d+\.webp$/);
    return;
  }

  const previous = page.getByRole('button', { name: 'Vorige afbeelding' });
  const next = page.getByRole('button', { name: 'Volgende afbeelding' });
  const count = page.locator('.carousel-count');
  const at = async (n: number) => {
    await expect(count).toContainText(`${n} / 3`);
    await expect(count).toContainText(`Afbeelding ${n} van 3`);
    await expect.poll(inView).toBe(n - 1);
  };
  await at(1);
  await expect(previous).toHaveAttribute('aria-disabled', 'true');

  // The buttons, which keep the focus at either end.
  await next.click();
  await at(2);
  await expect(previous).toHaveAttribute('aria-disabled', 'false');
  await next.press('Enter');
  await at(3);
  await expect(next).toHaveAttribute('aria-disabled', 'true');
  await next.press('Enter');
  await at(3);
  await expect(next).toBeFocused();

  // The keyboard in the list, and Tab from it to the photo in view rather than the first one.
  await list.focus();
  await page.keyboard.press('Home');
  await at(1);
  await page.keyboard.press('ArrowRight');
  await at(2);
  await page.keyboard.press('End');
  await at(3);
  await page.keyboard.press('Tab');
  await expect(photos.nth(2).getByRole('link').first()).toBeFocused();
  await at(3);

  // The list's own scrolling, which the count follows. A trackpad stands in for a finger: the
  // synthetic touch gesture scrolls in Chromium on a Mac and not on CI's Linux.
  await list.hover();
  await page.mouse.wheel(-200, 0);
  await at(2);

  // Enlarged, a swipe turns to the next photo that opens (the portrait is decorative and does not),
  // and closing leaves the carousel there: photo, count, buttons and focus.
  const open = (n: number) => photos.nth(n).locator('a.enlarge');
  const dialog = page.getByRole('dialog', { name: 'Beeld groter bekijken' });
  const enlarged = dialog.locator('.lightbox-count');
  await page.keyboard.press('Home');
  await at(1);
  const scrolled = await page.evaluate(() => window.scrollY);
  // The example shows one file twice; its own address tells the second one's loading apart.
  const larger = await open(2).evaluate((a: HTMLAnchorElement) => (a.href += '?next'));
  await open(0).click();
  await expect(enlarged).toHaveText('Afbeelding 1 van 2');
  // The next one is on its way before it is asked for.
  await expect
    .poll(() => page.evaluate((url) => performance.getEntriesByName(url).length, larger))
    .toBeGreaterThan(0);
  await swipe(page, -120);
  await expect(enlarged).toHaveText('Afbeelding 2 van 2');
  await dialog.getByRole('button', { name: 'Sluiten' }).click();
  await expect(dialog).toBeHidden();
  await at(3);
  await expect(open(2)).toBeFocused();
  await expect(next).toHaveAttribute('aria-disabled', 'true');
  expect(await page.evaluate(() => window.scrollY)).toBe(scrolled);
  await previous.click();
  await at(2);

  // UI gate: 320 CSS px at 200% text, the count and both buttons whole beside each other, directly
  // under the photo whatever the length of a caption.
  await setTextSize(page, '200%');
  await layoutGate(page, 'carousel', 'section.gallery');
  const stage = (await photos.nth(1).locator('picture').boundingBox())!;
  const caption = (await photos.nth(1).locator('figcaption').boundingBox())!;
  const [left, words, right] = await Promise.all(
    [previous, count, next].map(async (part) => (await part.boundingBox())!)
  );
  for (const button of [left!, right!]) {
    expect(button.width).toBeGreaterThanOrEqual(44);
    expect(button.height).toBeGreaterThanOrEqual(44);
    expect(button.y + button.height).toBeLessThanOrEqual(caption.y);
    expect(button.y - (stage.y + stage.height)).toBeGreaterThanOrEqual(0);
    expect(button.y - (stage.y + stage.height)).toBeLessThan(24);
  }
  expect(left!.x).toBeGreaterThanOrEqual(0);
  expect(words!.x).toBeGreaterThanOrEqual(left!.x + left!.width);
  expect(right!.x).toBeGreaterThanOrEqual(words!.x + words!.width);
  expect(right!.x + right!.width).toBeLessThanOrEqual(NARROW.width);
  await at(2);
  await expectNoAxeViolations(page);
  await page.locator('section.gallery').screenshot({ path: '.scratch/401-carousel-320-200.png' });
  await expectCaptionsOffTheEdge(page);
}
