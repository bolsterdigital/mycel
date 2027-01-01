// The same destinations must be distinguishable in all three presentations of the menu.
// Check the rendered sprite references because raw SVG paths alone cannot prove the mapping.

import { expect, test, type Locator, type Page } from '@playwright/test';
import { NARROW, layoutGate, setTextSize } from '../layout';
import { login } from '../login';
import { isA11y } from '../project';
import { MENU_ROW } from './menu-rows';

/** The label beside an icon of the rail. `placed`: the script gave it a height. Without one Chromium,
 *  the only browser in CI, still draws it beside its icon, but WebKit and Firefox draw it as far below
 *  that icon as the page is scrolled. `off`: px between the middle of the label and of its icon. */
const labelOf = (row: Locator) =>
  row.evaluate((node) => {
    const label = node.querySelector('span')!;
    const middle = (box: DOMRect) => box.top + box.height / 2;
    return {
      shown: label.offsetWidth > 1,
      placed: `${label.computedStyleMap().get('top')}`.endsWith('px'),
      off: Math.round(
        Math.abs(middle(label.getBoundingClientRect()) - middle(node.getBoundingClientRect()))
      ),
    };
  });
const BESIDE = { shown: true, placed: true, off: 0 };

export async function exerciseAdminIcons(page: Page, locale: string, email: string) {
  const [vacancies, sections] =
    locale === 'nl' ? ['Vacatures', 'Rubrieken'] : ['Vacancies', 'Sections'];
  const destinations = [
    { name: vacancies, path: '/content?type=page&profile=vacancy', icon: 'briefcase-business' },
    { name: 'Dossiers', path: '/content?type=page&profile=dossier', icon: 'folders' },
    { name: sections, path: '/sections', icon: 'list' },
  ];
  const sidebar = page.locator('.admin-sidebar');
  const nav = sidebar.getByRole('navigation');

  async function checkLinks() {
    for (const { name, path, icon } of destinations) {
      const link = nav.getByRole('link', { name, exact: true });
      await expect(link).toHaveAttribute('href', `/admin/probe${path}`);
      await expect(link).toHaveCSS('text-decoration-line', 'none');
      const glyph = link.locator('svg > use');
      await expect(glyph).toHaveAttribute('href', `#icon-${icon}`);
      await expect(nav.locator(`use[href="#icon-${icon}"]`)).toHaveCount(1);
      expect(await glyph.evaluate((node: SVGUseElement) => node.getBBox().width)).toBeGreaterThan(
        0
      );
      const size = (await link.boundingBox())!;
      expect(size.width).toBeGreaterThanOrEqual(44);
      expect(size.height).toBeGreaterThanOrEqual(MENU_ROW.mouse);
      await link.locator('xpath=../preceding-sibling::li[1]/a').focus();
      await page.keyboard.press('Tab');
      await expect(link).toBeFocused();
      await expect(link).toHaveCSS('outline-style', 'solid');
    }
  }

  await page.setViewportSize({ width: 1280, height: 900 });
  await login(page, '/admin/probe/content?type=page', email, { 'accept-language': locale });
  await expect(page.locator('html')).toHaveAttribute('lang', locale);
  await checkLinks();
  await page.screenshot({ path: test.info().outputPath(`admin-icons-${locale}-sidebar.png`) });

  if (isA11y()) {
    const toggle = page.locator('[data-nav-toggle]');
    await toggle.click();
    await expect(page.locator('html')).toHaveAttribute('data-admin-nav', 'rail');
    await checkLinks();
    // The focus is on the last of those links, and its label is there without a move of the pointer.
    const focused = nav.getByRole('link', { name: sections, exact: true });
    expect(await labelOf(focused), 'the label at the focus').toEqual(BESIDE);
    // The label of an icon stands over the list, not under its boxes and titles. The first icon is
    // beside the heading row, which every list with an item has.
    const first = nav.getByRole('link').first();
    await first.hover();
    expect(
      await first.evaluate((link) => {
        const { left, top, width, height } = link.querySelector('span')!.getBoundingClientRect();
        const steps = [0.1, 0.3, 0.5, 0.7, 0.9];
        return steps.flatMap((x) =>
          steps
            .map((y) => document.elementFromPoint(left + x * width, top + y * height))
            .filter((hit) => !link.contains(hit))
            .map((hit) => hit?.tagName)
        );
      }),
      'on top of the label'
    ).toEqual([]);
    // Two labels at once, each beside its own icon.
    expect(await labelOf(first), 'the label under the pointer').toEqual(BESIDE);
    expect(await labelOf(focused), 'the label at the focus, next to another').toEqual(BESIDE);
    await page.screenshot({ path: test.info().outputPath(`admin-icons-${locale}-rail.png`) });
    // Escape takes both away, for as long as the pointer and the focus stay where they are.
    await page.keyboard.press('Escape');
    expect((await labelOf(first)).shown, 'under the pointer after Escape').toBe(false);
    expect((await labelOf(focused)).shown, 'at the focus after Escape').toBe(false);
    await nav.getByRole('link').nth(1).hover();
    expect(await labelOf(nav.getByRole('link').nth(1)), 'the next icon').toEqual(BESIDE);
    await first.hover();
    expect(await labelOf(first), 'the first icon again').toEqual(BESIDE);
    // In a low window the rail scrolls, and a label goes where its icon goes: to the icon that gets
    // the focus, and along when the rail scrolls on. The pointer is elsewhere: on the rail it would
    // meet another icon, which places every label anew.
    await page.mouse.move(900, 200);
    await page.setViewportSize({ width: 1280, height: 400 });
    const last = nav.locator('summary').last();
    await nav.locator('summary').nth(-2).focus();
    await page.keyboard.press('Tab');
    await expect(last).toBeFocused();
    const scroll = sidebar.locator('.admin-sidebar-scroll');
    expect(await scroll.evaluate((menu) => menu.scrollTop)).toBeGreaterThan(MENU_ROW.mouse);
    await expect.poll(() => labelOf(last), 'the label of an icon in sight').toEqual(BESIDE);
    await scroll.evaluate((menu) => menu.scrollBy(0, -20));
    await expect.poll(() => labelOf(last), 'the label of an icon that scrolls').toEqual(BESIDE);
    await toggle.click();
  }

  await page.setViewportSize(NARROW);
  await sidebar.locator('.admin-menu > summary').click();
  await layoutGate(page, `navigation at 320px (${locale})`, '.admin-sidebar');
  await page.screenshot({ path: test.info().outputPath(`admin-icons-${locale}-320.png`) });
  await setTextSize(page, '200%');
  await layoutGate(page, `navigation at 320px and 200% text (${locale})`, '.admin-sidebar');
  await checkLinks();
  await page.screenshot({ path: test.info().outputPath(`admin-icons-${locale}-320-200.png`) });
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/admin\/probe\/sections$/);
}
