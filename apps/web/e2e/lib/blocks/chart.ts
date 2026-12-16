// The chart block in a browser (MY-324 PR B, brief my324-chart-block § klaar-als). Two tasks:
// every example of the registry alone at 320 CSS px, in default and 200% text, light and dark:
// whole, the narrow drawing shown and the wide one hidden, no style attribute, axe clean; and an
// editor who adds a chart with the generated form, without JavaScript in the no-js project,
// pastes a table that does not fit and is told per row in the admin's language, then saves it in
// Dutch and translates its labels in English, where a changed number is refused. The table as
// data through `content.item.get` is core's unit test (chart.test.ts), the rendered markup the
// block conformance snapshots.
// PR C adds the site's chart colours: derived and chosen, light and dark, as a chart draws them,
// followed by a published page without rendering it again, and a hostile choice refused on the
// theme screen with a sentence per pair.
// Rejected: a new spec file (the spec budget is full); ui-gate.spec.ts and content-blocks.spec.ts
// call these.
import { expect, type Page } from '@playwright/test';
import {
  BLOCK_DEFINITIONS,
  DEFAULT_THEME,
  chartColours,
  systemPrincipal,
  useCases,
} from '@mycel/core';
import { testTenant } from '@mycel/db/testing';
import { expectNoAxeViolations } from '../axe';
import { blockPage, block, reloadsEditor, save } from '../editor';
import { asOwner, withInvoker } from '../invoker';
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

const rgb = (hex: string) =>
  `rgb(${[1, 3, 5].map((offset) => parseInt(hex.slice(offset, offset + 2), 16)).join(', ')})`;

/**
 * A site's chart colours on a site of its own (the shared `probe` keeps its theme): the derived
 * colours as the wide drawing paints them in light and dark; then a chosen series per mode, which
 * the same published page follows with the same chart markup, so only the stylesheet changed; then
 * on `probe`'s theme screen a hostile choice, refused with a sentence per pair, axe clean and whole
 * at 320 px with 200% text.
 */
export async function exerciseChartColours(page: Page, stamp: string) {
  const slug = `chart-colours-${stamp}`;
  const tenant = await asOwner((owner) =>
    testTenant(owner, slug, {
      name: 'Chart colours',
      locales: ['nl'],
      platformDomain: process.env['PLATFORM_DOMAIN']!,
    })
  );
  const principal = systemPrincipal(tenant.id, 'e2e');
  const bars = BLOCK_DEFINITIONS.chart.examples.find((e) => e.name === 'chart-bars')!;
  // The example in Dutch only, the one language of this site.
  const props = JSON.parse(JSON.stringify(bars.props), (_key, value) =>
    value && typeof value === 'object' && 'nl' in value && 'en' in value ? { nl: value.nl } : value
  ) as typeof bars.props;
  // Three series, so all three chosen or derived series colours are drawn.
  const colours: ('series-1' | 'series-2' | 'series-3')[] = ['series-1', 'series-3', 'series-2'];
  await withInvoker(async (invoker) => {
    const { item, revision } = await invoker.run(useCases.createItem, principal, {
      slug: 'grafiek',
      document: {
        type: 'page',
        defaultLocale: 'nl',
        locales: ['nl'],
        title: { nl: 'Grafiek' },
        blocks: [{ type: 'chart', version: 1, props: { ...props, colours } }],
      },
    });
    await invoker.run(useCases.publishItem, principal, {
      itemId: item.id,
      revisionId: revision.id,
      locale: 'nl',
    });
  });
  const chart = page.locator('main .block.chart');
  const drawn = () =>
    chart.evaluate((el) => {
      const fill = (role: string) =>
        getComputedStyle(el.querySelector(`.kern-breed .kern-vul-${role}`)!).fill;
      return { series1: fill('r1'), series2: fill('r2'), series3: fill('r3') };
    });
  const expected = (p: (typeof DEFAULT_THEME)['palettes']['light']) => {
    const c = chartColours(p);
    return { series1: rgb(c.series1), series2: rgb(c.series2), series3: rgb(c.series3) };
  };
  const visit = async (mode: 'light' | 'dark', query: string) => {
    await page.emulateMedia({ colorScheme: mode });
    // A query of its own: the page may stay fresh for a minute with the former stylesheet.
    expect((await page.goto(`/${slug}/grafiek?${query}-${mode}`))?.status()).toBe(200);
  };

  for (const mode of ['light', 'dark'] as const) {
    await visit(mode, 'derived');
    expect(await drawn(), `derived, ${mode}`).toEqual(expected(DEFAULT_THEME.palettes[mode]));
  }
  const before = await chart.innerHTML();
  const chosen = structuredClone(DEFAULT_THEME);
  chosen.palettes.light.chart = { series1: '#0f766e' };
  chosen.palettes.dark.chart = { series1: '#5eead4' };
  await withInvoker(async (invoker) => {
    const { version } = await invoker.run(useCases.getSiteTheme, principal, {});
    await invoker.run(useCases.updateSiteTheme, principal, { baseVersion: version, theme: chosen });
  });
  for (const mode of ['light', 'dark'] as const) {
    await visit(mode, 'chosen');
    expect(await drawn(), `chosen, ${mode}`).toEqual(expected(chosen.palettes[mode]));
    expect((await drawn()).series1).toBe(rgb(chosen.palettes[mode].chart!.series1!));
  }
  // The chart markup is what it was: the page followed the stylesheet, nothing was rendered anew.
  expect(await chart.innerHTML()).toBe(before);
  await page.emulateMedia({ colorScheme: 'light' });

  // Red beside green, refused on the theme screen (the admin in English, this describe's language)
  // without storing anything, so probe keeps its theme.
  await login(page, '/admin/probe/site?section=theme');
  await page.locator('#site-light-chart-series1').fill('#d62728');
  await page.locator('#site-light-chart-series2').fill('#2ca02c');
  await page.getByRole('button', { name: 'Save theme' }).click();
  await expect(page.locator('.ui-notice.error').first()).toContainText(
    'A chart colour you chose does not pass the check'
  );
  await expect(page.locator('#site-chart-light-pairs')).toContainText(
    'Series 1 and Series 2 are hard to tell apart for readers who are green-blind (deuteranopia).'
  );
  await expectNoAxeViolations(page, { label: 'theme screen, chart colours refused' });
  await page.setViewportSize(NARROW);
  await setTextSize(page, '200%');
  await layoutGate(page, 'theme screen, chart colours at 320 px and 200% text', 'main');
}
