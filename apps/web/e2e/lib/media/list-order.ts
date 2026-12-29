// The media library as a list, held to the budget of a list screen
// (docs/architecture/admin-patterns.md § Page order) at 1280 × 900 in the Dutch admin: the first
// row within 200 px of the top of the content, a row of one line at most 52 px, the box that
// selects a file in a column of its own with its words for a screen reader only, "all on this
// page" in the heading of that column, the count in the line of the column headings, the moment
// in the last column and the form for several files under the list. With a script that form
// shows once a file is selected. The grid has no column headings, so there "all on this page" is
// the first control of the same form. `q` finds a few files with short names.
// Rejected: media as one more path in lists/list-order.ts alone, which measures where the list
// starts and nothing about its rows or its boxes.
import { expect, test, type Page } from '@playwright/test';
import { expectNoAxeViolations } from '../axe';
import { FIRST_ROW, ROW } from '../content-admin/page-order';
import { isA11y } from '../project';

export async function checkMediaList(page: Page, q: string) {
  await page.setViewportSize({ width: 1280, height: 900 });
  // Where the list starts is measured without a filter: one that is on takes a line of chips.
  await page.goto('/admin/probe/media?view=list');
  const rows = page.locator('#media-table tbody tr');
  await expect(rows.first()).toBeVisible();
  const y = (selector: string) =>
    page.evaluate((s) => document.querySelector(s)!.getBoundingClientRect().top, selector);
  const start = async () => (await y('#media-table tbody tr')) - (await y('main'));
  const top = await start();
  // An order chosen on a column heading shows there, so it opens no fold and moves no row.
  await page.locator('#media-table thead').getByRole('link', { name: 'Bestandsnaam' }).click();
  await expect(page).toHaveURL(/sort=name-/);
  await expect(rows.first()).toBeVisible();
  const sorted = await start();
  await page.goto(`/admin/probe/media?view=list&q=${encodeURIComponent(q)}`);
  await expect(rows.first()).toBeVisible();
  const measured = {
    top,
    sorted,
    rows: await rows.evaluateAll((all) => all.map((row) => row.getBoundingClientRect().height)),
  };
  test.info().annotations.push({ type: 'media list', description: JSON.stringify(measured) });
  expect(measured.top, 'first row below the top of the content').toBeLessThanOrEqual(FIRST_ROW);
  expect(measured.sorted, 'first row after sorting on a heading').toBeLessThanOrEqual(FIRST_ROW);
  for (const height of measured.rows) expect(height, 'a row of one line').toBeLessThanOrEqual(ROW);

  // The box of a row: the first cell, and nothing to read beside it.
  const box = rows.first().locator('td:first-child input[type=checkbox]');
  await expect(box).toHaveAccessibleName(/^Selecteer .+/);
  const words = await rows
    .first()
    .locator('td:first-child label span')
    .evaluate((span) => span.getBoundingClientRect().width);
  expect(words, 'the words of the box are for a screen reader').toBeLessThanOrEqual(1);
  const all = page.locator('#media-table thead th:first-child input[type=checkbox]');
  await expect(all).toHaveAccessibleName('Alles op deze pagina');
  await expect(page.locator('#media-table thead #media-table-count')).toHaveText(/gevonden$/);
  await expect(rows.first().locator('td:last-child time')).toBeVisible();
  await expect(rows.first().locator('td:last-child')).toHaveClass(/time/);

  // The form for several files: under the list, and with a script only once a file is selected.
  const bulk = page.locator('#media-bulk');
  const follows = (selector: string) =>
    bulk.evaluate(
      (form, list) =>
        !!(
          document.querySelector(list)!.compareDocumentPosition(form) &
          Node.DOCUMENT_POSITION_FOLLOWING
        ),
      selector
    );
  expect(await follows('#media-table'), 'the bulk form follows the table').toBe(true);
  if (isA11y()) {
    await expect(bulk).toBeHidden();
    await box.check();
    await expect(bulk).toBeVisible();
    await expect(bulk).toBeInViewport();
    await expect(bulk).toContainText('1 geselecteerd op deze pagina');
    await all.check();
    await expect(bulk).toContainText(`${measured.rows.length} geselecteerd op deze pagina`);
    await expectNoAxeViolations(page);
    await page.screenshot({ path: test.info().outputPath('media-list-1280.png') });
    await all.uncheck();
    await expect(bulk).toBeHidden();
  } else await expect(bulk).toBeVisible();

  // The grid: the same form under it, and "all on this page" inside that form.
  await page.goto(`/admin/probe/media?q=${encodeURIComponent(q)}`);
  expect(await follows('.ui-card-grid'), 'the bulk form follows the grid').toBe(true);
  const allCards = bulk.getByLabel('Alles op deze pagina');
  if (isA11y()) {
    await expect(bulk).toBeHidden();
    await page.locator('.ui-card-grid input[type=checkbox]').first().check();
    await expect(bulk).toBeVisible();
    await allCards.check();
    await expect(bulk).toContainText(`${measured.rows.length} geselecteerd op deze pagina`);
    await page.screenshot({ path: test.info().outputPath('media-grid-1280.png') });
    await allCards.uncheck();
    await expect(bulk).toBeHidden();
  } else await expect(allCards).toBeVisible();
}
