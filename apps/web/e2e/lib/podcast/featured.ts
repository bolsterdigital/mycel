// The block that features one podcast, on the registry's own example pages that
// scripts/e2e/probe-fixtures.mjs fills: a show with an episode to hear, one whose episode is for
// members, one with long words and no cover, and one without an episode.
// The task is hearing the newest episode: by mouse and by keyboard the browser's player takes the
// button's place, and without JavaScript the same button leads to the episode's page. Around it:
// the cover square and whole at both widths, no address of the file in the page, and every example
// whole at 320 px with the text at 200%, where the buttons and links keep 44 px, and the columns
// of a wide page, also under a player.
// Called from podcast.ts. Rejected: a test of its own (the run budget is full) and a page made here
// (the examples are seeded for the axe walk anyway).
import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectNoAxeViolations } from '../axe';
import { NARROW, layoutGate, setTextSize } from '../layout';
import { isA11y } from '../project';

const EXAMPLES = ['podcast-wide', 'podcast-content', 'podcast-long', 'podcast-empty'];
const WIDE = '/probe/blok-podcast-wide';
const EPISODE = '/probe/articles/e2e-rivier-aflevering';

const shot = (page: Page, name: string) =>
  page.locator('.podcast').screenshot({ path: test.info().outputPath(`${name}.png`) });

/** On a wide page the newest episode has a column beside the name, as wide and at one height; a
 *  podcast without an episode keeps its links under its name. Also without a text and without a cover. */
async function expectColumns(panel: Locator, label: string) {
  const read = () =>
    panel.evaluate((element) => {
      const rect = (part: string) => element.querySelector(part)!.getBoundingClientRect();
      const name = rect('.podcast-name');
      const latest = rect('.podcast-latest');
      return {
        beside: latest.left >= name.right - 1 && latest.top < name.bottom,
        uneven: Math.abs(latest.width - name.width) > 1,
      };
    });
  const expected = { beside: label !== 'podcast-empty', uneven: false };
  expect(await read(), label).toEqual(expected);
  // The seeded shows have a text, and a site with a logo never lacks a cover: both taken by hand.
  await panel.locator('.podcast-description').evaluate((text) => text.remove());
  expect(await read(), `${label} without a text`).toEqual(expected);
  await panel.evaluate((element) => {
    element.querySelector('.podcast-art')!.remove();
    element.classList.add('podcast-bare');
  });
  expect(await read(), `${label} without a cover`).toEqual(expected);
  await shot(panel.page(), `${label}-bare`);
}

export async function exerciseFeaturedPodcast(page: Page) {
  const size = page.viewportSize()!;
  await page.goto(WIDE);
  const body = await (await page.request.get(WIDE)).text();
  expect(body).not.toMatch(/play\?file=|episode\.mp3/);
  const panel = page.locator('.podcast-panel');
  const name = panel.getByRole('heading', { level: 2, name: 'Langs de rivier' });
  await expect(name.getByRole('link')).toHaveAttribute('href', '/probe/podcasts/e2e-rivier');
  await expect(panel.locator('.podcast-facts')).toContainText('seizoen 2, afl. 12');
  const way = panel.getByRole('link', { name: 'Naar de aflevering: De otter op bezoek' });
  await expect(way).toHaveAttribute('href', EPISODE);
  await panel.getByRole('link', { name: 'Alle afleveringen' }).click();
  await expect(page).toHaveURL(/\/podcasts\/e2e-rivier$/);
  // The panel itself is the way to the episode: a click on the cover, which is no link.
  await page.goto(WIDE);
  const art = (await panel.locator('.podcast-art').boundingBox())!;
  await page.mouse.click(art.x + art.width / 2, art.y + art.height / 2);
  await expect(page).toHaveURL(new RegExp(`${EPISODE}$`));

  if (!isA11y()) {
    await page.goto(WIDE);
    await panel.getByRole('link', { name: 'Luister: De otter op bezoek' }).click();
    await expect(page).toHaveURL(new RegExp(`${EPISODE}$`));
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('De otter op bezoek');
    return;
  }

  for (const press of ['mouse', 'keyboard'] as const) {
    await page.goto(WIDE);
    const button = panel.getByRole('button', { name: 'Luister: De otter op bezoek' });
    // A shape of its own on the panel, where the button's usual fill is the panel's colour.
    // As painted pixels: a mixed colour and a plain one are written differently when they are equal.
    const fill = (element: Element) => {
      const pen = new OffscreenCanvas(1, 1).getContext('2d')!;
      pen.fillStyle = getComputedStyle(element).backgroundColor;
      pen.fillRect(0, 0, 1, 1);
      return [...pen.getImageData(0, 0, 1, 1).data].join();
    };
    expect(await button.evaluate(fill)).not.toBe(await panel.evaluate(fill));
    if (press === 'mouse') await button.click();
    else {
      await name.getByRole('link').focus();
      await page.keyboard.press('Tab');
      await expect(button).toBeFocused();
      await page.keyboard.press('Enter');
    }
    const player = panel.locator('audio');
    await expect(player).toBeFocused();
    await expect(player).toHaveAttribute('aria-label', 'De otter op bezoek');
    await expect(button).toBeHidden();
    await expect
      .poll(() => player.evaluate((audio: HTMLAudioElement) => audio.duration))
      .toBeGreaterThan(20);
    // Under a player the panel is no link, so a click beside the controls keeps the sound.
    await panel.locator('.podcast-art').click();
    await expect(player).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`${WIDE}$`));
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  await layoutGate(page, 'podcast-playing', 'main');
  await expectNoAxeViolations(page, { label: 'podcast-playing' });
  await shot(page, 'podcast-playing');
  await expectColumns(panel, 'podcast-playing');

  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    for (const example of EXAMPLES) {
      await page.goto(`/probe/blok-${example}`);
      await layoutGate(page, `${example}-${width}`, 'main');
      const cover = panel.locator('.podcast-art img');
      if (await cover.count()) {
        const box = (await cover.boundingBox())!;
        expect(Math.abs(box.width - box.height), `${example} at ${width}`).toBeLessThan(1);
      }
      // The links stand off what is above them: a heavier rule once took that room away unseen.
      const above = await panel.locator('.podcast-links').evaluate((links) => {
        const before = links.previousElementSibling ?? links.parentElement!.previousElementSibling!;
        return links.getBoundingClientRect().top - before.getBoundingClientRect().bottom;
      });
      expect(above, `${example} at ${width}`).toBeGreaterThanOrEqual(12);
      await shot(page, `${example}-${width}`);
      if (width === 1440 && example !== 'podcast-content') await expectColumns(panel, example);
    }
  }

  await page.setViewportSize(NARROW);
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    for (const example of EXAMPLES) {
      await page.goto(`/probe/blok-${example}`);
      await setTextSize(page, '200%');
      await layoutGate(page, `${example}-320-200-${colorScheme}`, 'main');
      await expectNoAxeViolations(page, { label: `${example}-320-200-${colorScheme}` });
      const targets = panel.locator('.podcast-play, .podcast-links a');
      for (const target of await targets.all()) {
        const box = (await target.boundingBox())!;
        expect(Math.min(box.width, box.height), example).toBeGreaterThanOrEqual(44);
      }
      await shot(page, `${example}-320-200-${colorScheme}`);
    }
  }
  await page.emulateMedia({ colorScheme: null });
  await page.setViewportSize(size);
}
