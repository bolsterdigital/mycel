// Where the edit screen of a long page stands after each action: a change, a closed fold, a move and
// a save. The page has blocks far above and below, so a landing in the wrong place shows. Here and
// not in the spec, which is at its size limit.
// Rejected: only asking whether the block is in the viewport. That passes with its head, and the
// control that has the focus, under the item bar.

import { type APIRequestContext, type Locator, type Page, expect, test } from '@playwright/test';
import { callApi, pictureAtBothEnds, requireApi } from '../api';
import { card, focusInSight, reloadsEditor } from '../editor';
import { expectPixels } from '../images';
import { onlyA11y } from '../project';
import { exerciseSameLine } from './same-line';

export async function exerciseLongPage(page: Page, request: APIRequestContext): Promise<void> {
  onlyA11y();
  requireApi();
  const { itemId, edit } = await pictureAtBothEnds(page, request, 'c-long');
  await page.goto(edit);
  await expect(page.locator('form#item-edit')).toHaveAttribute('data-edit-screen', '');
  const titles = page.locator('.ui-block-card-title');
  const inView = async (at: Locator) => {
    await expect
      .poll(() => page.evaluate(() => scrollY), 'not at the page top')
      .toBeGreaterThan(400);
    await expect(at).toBeInViewport();
  };

  // The picture on top is closed and shows itself and its caption.
  await expect(page.locator('details.block[open]')).toHaveCount(0);
  await expectPixels(
    card(page, 1).locator('[data-block-rest] img[data-block-image]'),
    'the top image at rest'
  );
  await expect(card(page, 1).locator('[data-block-rest]')).toContainText('Bovenaan');
  const geometry = await page.evaluate(() => ({
    viewport: { width: innerWidth, height: innerHeight },
    scrollHeight: document.documentElement.scrollHeight,
    cards: [...document.querySelectorAll('.ui-block-card:has(figure.ui-block-image)')].map(
      (card) => {
        const image = card.querySelector('img[data-block-image]')!;
        const figure = card.querySelector('figure.ui-block-image')!;
        return {
          cardHeight: card.getBoundingClientRect().height,
          figureHeight: figure.getBoundingClientRect().height,
          thumbnail: {
            width: image.getBoundingClientRect().width,
            height: image.getBoundingClientRect().height,
          },
        };
      }
    ),
  }));
  expect(geometry.cards).toHaveLength(2);
  expect(geometry.cards.every((entry) => entry.thumbnail.height <= 72)).toBe(true);
  await test.info().attach('compact-long-page-geometry.json', {
    body: JSON.stringify({ ...geometry, browser: page.context().browser()?.version() }),
    contentType: 'application/json',
  });

  // A text halfway, closed again: its rest follows, the page does not move.
  const middle = card(page, 8);
  await middle.locator('details.block > summary').click();
  await middle.getByLabel('Tekst', { exact: true }).fill('Gewijzigd halverwege');
  await page.keyboard.press('Escape');
  await expect(middle.locator('[data-block-rest]')).toHaveText('Gewijzigd halverwege');
  await inView(middle);

  // Another picture, opened and closed: its rest shows the caption the save will keep.
  const last = card(page, 14);
  await last.locator('details.block > summary').click();
  await last
    .locator('input[name$=".p.caption.nl"], textarea[name$=".p.caption.nl"]')
    .fill('Onderaan gewijzigd');
  await page.keyboard.press('Escape');
  await expect(last.locator('[data-block-rest] figcaption')).toContainText('Onderaan gewijzigd');
  await inView(last);

  // A move saves what was typed and lands at the head of the block: its name and the actions that
  // have the focus stand below the item bar, not under it.
  await middle.locator('details.ui-block-card-more > summary').click();
  await reloadsEditor(page, () =>
    middle.getByRole('button', { name: 'Omhoog', exact: true }).click()
  );
  await expect(page.getByRole('status')).toContainText('Blok verplaatst.');
  await expect(titles.nth(6)).toHaveText('Blok 07 Kop');
  await expect(card(page, 7).locator('[data-block-rest]')).toHaveText('Gewijzigd halverwege');
  await inView(card(page, 7));
  await expect(card(page, 7).locator('.ui-block-card-more > summary')).toBeFocused();
  expect(await focusInSight(page), 'the focus is in sight').toBe(true);

  // A save with nothing left to land at returns to the nearest place, and the next one stays.
  // Measured at the block and not at the page, which loses the room of the notice about the move.
  // By keyboard: Playwright scrolls the page before it clicks a button in the sticky bar.
  const top = () =>
    card(page, 7)
      .locator('.ui-block-card-head')
      .evaluate((head) => head.getBoundingClientRect().top);
  const at = await top();
  await page.evaluate(() => scrollBy(0, 60));
  for (const nth of ['first', 'second']) {
    await reloadsEditor(page, () => page.keyboard.press('Control+s'));
    await expect(page).toHaveURL(/\?saved#block-/);
    expect(Math.abs((await top()) - at), `the ${nth} save moved the page`).toBeLessThan(2);
  }
  await inView(card(page, 7));
  await expect(page.locator('details.block[open]')).toHaveCount(0);

  const { revision } = await callApi<{
    revision: {
      document: { blocks: { props: { text?: { nl: string }; caption?: { nl: string } } }[] };
    };
  }>(request, 'content.item.get', { itemId });
  const saved = revision.document.blocks;
  expect(saved[6]?.props.text?.nl).toBe('Gewijzigd halverwege');
  expect(saved[13]?.props.caption?.nl).toBe('Onderaan gewijzigd');
  expect(saved[0]?.props.caption?.nl).toBe('Bovenaan');

  await exerciseSameLine(page, request);
}
