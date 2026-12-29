// The same destinations must be distinguishable in all three presentations of the menu.
// Check the rendered sprite references because raw SVG paths alone cannot prove the mapping.

import { expect, test, type Page } from '@playwright/test';
import { NARROW, layoutGate, setTextSize } from '../layout';
import { login } from '../login';
import { isA11y } from '../project';
import { MENU_ROW } from './menu-rows';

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
    const toggle = sidebar.locator('[data-nav-toggle]');
    await toggle.click();
    await expect(page.locator('html')).toHaveAttribute('data-admin-nav', 'rail');
    await checkLinks();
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
    await page.screenshot({ path: test.info().outputPath(`admin-icons-${locale}-rail.png`) });
    // In a low window the rail scrolls, and the label of the last icon comes along with it.
    await page.setViewportSize({ width: 1280, height: 400 });
    const last = nav.locator('summary').last();
    await last.hover();
    expect(await sidebar.evaluate((bar) => bar.scrollTop)).toBeGreaterThan(MENU_ROW.mouse);
    await expect
      .poll(
        () =>
          last.evaluate((row) => {
            const middle = (box: DOMRect) => box.top + box.height / 2;
            const label = row.querySelector('span')!;
            return Math.round(
              middle(label.getBoundingClientRect()) - middle(row.getBoundingClientRect())
            );
          }),
        'the label of a scrolled icon, in px from that icon'
      )
      .toBe(0);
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
