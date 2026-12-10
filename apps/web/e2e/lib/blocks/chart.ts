// The chart block in a browser (MY-324 PR B, brief my324-chart-block § klaar-als). Two tasks:
// every example of the registry alone at 320 CSS px, in default and 200% text, light and dark:
// whole, the narrow drawing shown and the wide one hidden, no style attribute, axe clean; and an
// editor who adds a chart with the generated form, without JavaScript in the no-js project,
// pastes a table that does not fit and is told per row in the admin's language, then saves it in
// Dutch and translates its labels in English, where a changed number is refused. The table as
// data through `content.item.get` is core's unit test (chart.test.ts), the rendered markup the
// block conformance snapshots.
// Rejected: a new spec file (the spec budget is full); ui-gate.spec.ts and content-blocks.spec.ts
// call these.
import { expect, type Page } from '@playwright/test';
import { BLOCK_DEFINITIONS } from '@mycel/core';
import { expectNoAxeViolations } from '../axe';
import { blockPage, block, reloadsEditor, save } from '../editor';
import { NARROW, TEXT_SIZES, layoutGate, setTextSize } from '../layout';
import { login } from '../login';

/** The registry's chart examples, each seeded alone as `blok-<name>` by scripts/e2e/e2e.mjs. */
export const CHART_EXAMPLES = BLOCK_DEFINITIONS.chart.examples.map((e) => e.name);

/** One example in one locale at 320 px: both text sizes, both palettes. */
export async function exerciseChartExample(page: Page, name: string, locale: 'nl' | 'en') {
  await page.setViewportSize(NARROW);
  const path = locale === 'nl' ? `/probe/blok-${name}` : `/probe/en/blok-${name}`;
  for (const text of TEXT_SIZES) {
    expect((await page.goto(path))?.status()).toBe(200);
    await setTextSize(page, text);
    const chart = page.locator('main .block.chart');
    // The figure's width decides the drawing (a container query): narrow here, in any text size.
    await expect(chart.locator('.kern-smal svg')).toBeVisible();
    await expect(chart.locator('.kern-breed')).toBeHidden();
    expect(await page.locator('main [style]').count(), 'a style attribute').toBe(0);
    // The table opens in place and scrolls in its own box, never the page.
    await chart.locator('details.cijfers > summary').click();
    await expect(chart.locator('details.cijfers table')).toBeVisible();
    await layoutGate(page, `${name} (${locale}) at 320 px and ${text} text`, 'main');
    await expectNoAxeViolations(page, { label: `${name} ${locale} ${text}`, dark: true });
  }
}

/** The error summary of the edit screen, as one text. */
const summary = (page: Page) => page.locator('.ui-notice.error').first();

/**
 * Add a chart in Dutch and translate it in English through the generated form. Without JavaScript
 * in the no-js project; the same posts with the screen's scripts in the a11y project.
 */
export async function exerciseChartEditor(page: Page) {
  await login(page, '/admin/probe');
  const edit = await blockPage(page, 'chart');
  await page.goto(`${edit}?insert=chart&place=end#block-new`);
  const fresh = page.locator('#block-new');
  await expect(fresh.getByRole('heading')).toHaveText('Nieuw blok: Grafiek');
  await fresh.getByLabel('Soort grafiek').selectOption('bars');
  await fresh.getByLabel('Titel', { exact: true }).fill('Spreektijd per kant');
  await fresh.getByLabel('Noot').fill('Afgerond op halve uren.');
  await fresh.getByLabel('Bron').fill('Eigen telling, 2025');
  const table = fresh.getByLabel('Tabel', { exact: true });
  // A spreadsheet's copy: tabs, a Dutch decimal comma, and one cell that is no number.
  await table.fill('Kant\tUren\nLinks\t12,5\nRechts\tveel');
  const add = () => page.getByRole('button', { name: 'Toevoegen en opslaan' }).click();
  await reloadsEditor(page, add);
  // Refused per row, in the admin's words, and nothing stored: the block is still the new one.
  await expect(summary(page)).toContainText('rij 2, kolom "Uren": "veel" is geen getal');
  await expect(page.locator('#block-new')).toHaveCount(1);
  await page
    .locator('#block-new')
    .getByLabel('Tabel', { exact: true })
    .fill('Kant\tUren\nLinks\t12,5\nRechts\t14');
  await reloadsEditor(page, add);
  await expect(page.getByRole('status')).toContainText('Opgeslagen als nieuwe revisie');
  await expect((await block(page, 1)).getByLabel('Tabel', { exact: true })).toHaveValue(
    'Kant\tUren\nLinks\t12,5\nRechts\t14'
  );
  // The English screen brings labels only; a changed number is refused on its table.
  await page.goto(`${edit}?locale=en`);
  const en = await block(page, 1);
  await en.getByLabel('Titel', { exact: true }).fill('Speaking time per side');
  await en.getByLabel('Noot').fill('Rounded to half hours.');
  await en.getByLabel('Bron').fill('Own count, 2025');
  await en.getByLabel('Tabel', { exact: true }).fill('Side\tHours\nLeft\t12.5\nRight\t15');
  await reloadsEditor(page, () =>
    page.getByRole('button', { name: 'Opslaan', exact: true }).click()
  );
  await expect(summary(page)).toContainText('rij 2, kolom "Hours" is 14');
  await (
    await block(page, 1)
  )
    .getByLabel('Tabel', { exact: true })
    .fill('Side\tHours\nLeft\t12.5\nRight\t14');
  await save(page, 1);
  // Both locales render the chart in the saved preview, with the table as its text alternative.
  for (const [locale, title, cell] of [
    ['nl', 'Spreektijd per kant', '12,5'],
    ['en', 'Speaking time per side', '12.5'],
  ] as const) {
    await page.goto(`${edit}?locale=${locale}`);
    const preview = await page.locator(`a[data-preview-link="${locale}"]`).getAttribute('href');
    await page.goto(preview!);
    const chart = page.locator('main .block.chart');
    await expect(chart.locator('.grafiek-titel')).toHaveText(title);
    await expect(chart.locator('details.cijfers table')).toContainText(cell);
  }
}
