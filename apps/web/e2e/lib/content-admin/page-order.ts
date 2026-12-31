// The budget of a list screen (docs/architecture/admin-patterns.md § Page order), measured on the
// content list at 1280 × 900 in the Dutch admin: the first row starts within 200 px of the top of
// the content, a row with one line of content is at most 52 px high, the box that selects a row
// has a column of its own with its words for a screen reader only, and the actions on several
// rows take no room above the list. With a script their form shows once a row is selected;
// without one it stands under the list. A title is a link without an underline at rest: bold, in
// the first column of facts, as wide as its cell, underlined under the pointer and outlined under
// the keyboard. In the a11y project, the layout gate at 320 CSS px and 200% text, and axe.
// Rejected: a screenshot comparison, which fails on a font and says nothing about the budget.
import { expect, test, type Page } from '@playwright/test';
import { expectNoAxeViolations } from '../axe';
import { NARROW, TEXT_SIZES, layoutGate, setTextSize } from '../layout';
import { isA11y } from '../project';

/** The most a list may put above its first row, and the most a row of one line may take. */
export const FIRST_ROW = 200;
export const ROW = 52;

/** `word` is in the title of a few short pages, so their rows hold one line. */
export async function checkPageOrder(page: Page, word: string) {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/admin/probe/content?type=page');
  const rows = page.locator('#content-table tbody tr');
  await expect(rows.first()).toBeVisible();
  const top = await page.evaluate(() => {
    const y = (selector: string) => document.querySelector(selector)!.getBoundingClientRect().top;
    return y('#content-table tbody tr') - y('main');
  });
  expect(top, 'first row below the top of the content').toBeLessThanOrEqual(FIRST_ROW);

  await page.goto(`/admin/probe/content?type=page&q=${word}`);
  await expect(rows).toHaveCount(3);
  const heights = await rows.evaluateAll((all) => all.map((r) => r.getBoundingClientRect().height));
  for (const height of heights) expect(height, 'a row of one line').toBeLessThanOrEqual(ROW);

  // The box of a row: the first cell, and nothing to read beside it.
  const box = rows.first().locator('td:first-child input[type=checkbox]');
  await expect(box).toHaveAccessibleName(new RegExp(`^Selecteren: .* ${word}$`));
  const label = await rows
    .first()
    .locator('td:first-child label span')
    .evaluate((l) => l.getBoundingClientRect().width);
  expect(label, 'the words of the box are for a screen reader').toBeLessThanOrEqual(1);
  const all = page.locator('#content-table thead th:first-child input[type=checkbox]');
  await expect(all).toHaveAccessibleName('Alles op deze pagina');

  // The form for several rows: under the list, and with a script only once a row is selected.
  const bulk = page.locator('#content-bulk');
  expect(
    await bulk.evaluate(
      (form) =>
        !!(
          document.querySelector('#content-table')!.compareDocumentPosition(form) &
          Node.DOCUMENT_POSITION_FOLLOWING
        )
    ),
    'the bulk form follows the table'
  ).toBe(true);
  if (isA11y()) {
    await expect(bulk).toBeHidden();
    await box.check();
    await expect(bulk).toBeVisible();
    await expect(bulk).toBeInViewport();
    await expect(bulk).toContainText('1 geselecteerd op deze pagina');
    await all.check();
    await expect(bulk).toContainText('3 geselecteerd op deze pagina');
    await all.uncheck();
    await expect(bulk).toBeHidden();
  } else await expect(bulk).toBeVisible();

  // The title, a sort heading and the bar's own: links by their place, with no line under them.
  const title = rows.first().locator('th > a');
  const look = (link: typeof title) =>
    link.evaluate((a) => {
      const style = getComputedStyle(a);
      return {
        line: style.textDecorationLine,
        weight: Number(style.fontWeight),
        outline: style.outlineStyle,
        width: a.getBoundingClientRect().width,
        cell: a.parentElement!.clientWidth,
      };
    });
  const rest = await look(title);
  expect(rest.line, 'title at rest').toBe('none');
  expect(rest.weight, 'title weight').toBeGreaterThanOrEqual(600);
  expect(rest.width, 'the title link fills its cell').toBeGreaterThanOrEqual(rest.cell - 34);
  for (const link of [
    page.locator('#content-table thead th a').first(),
    page.locator('.admin-bar .admin-site-name'),
  ])
    expect((await look(link)).line, 'navigation at rest').toBe('none');
  await title.hover();
  expect((await look(title)).line, 'title under the pointer').toBe('underline');
  await page.mouse.move(0, 0);
  await box.focus();
  await page.keyboard.press('Tab');
  await expect(title).toBeFocused();
  expect((await look(title)).outline, 'title under the keyboard').not.toBe('none');

  if (!isA11y()) return;
  await expectNoAxeViolations(page);
  await page.screenshot({ path: test.info().outputPath('list-1280.png') });
  await page.setViewportSize(NARROW);
  for (const size of TEXT_SIZES) {
    await page.reload();
    await setTextSize(page, size);
    await layoutGate(page, `content list ${size}`);
    await page.screenshot({ path: test.info().outputPath(`list-320-${size}.png`) });
    // A status keeps its word whole.
    const badge = await rows
      .first()
      .locator('.ui-badge')
      .evaluate((b) => {
        const range = document.createRange();
        range.selectNodeContents(b);
        return [...range.getClientRects()].filter((r) => r.width > 0).length;
      });
    expect(badge, `badge on one line at ${size}`).toBe(1);
  }
  await page.setViewportSize({ width: 1280, height: 900 });
}
