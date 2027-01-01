// On a phone the admin's header is one row, the site's name and Menu, so the first form shows on a
// short laptop screen too. What the bar holds from 60rem stands in that menu, before its links.
// The same fixture tests the width where the two trade places and the fallback at large text, with
// the regular layout checks. The bar itself: top-bar.ts.
// Rejected: counting rows at 200% text on 320 px, where Menu may take a line of its own.

import { expect, test, type Locator, type Page } from '@playwright/test';
import { layoutGate, setTextSize } from '../layout';
import { login } from '../login';

export async function exerciseAdminHeader(page: Page, language: string, email: string) {
  await login(page, '/admin/probe/forms', email, { 'accept-language': language });
  await expect(page.locator('html')).toHaveAttribute('lang', language);
  const menu = page.locator('.admin-menu > summary');
  const sidebar = page.locator('.admin-sidebar');
  // The links of the site. The menu of the Dreamkit services is a landmark of its own.
  const links = sidebar.locator('.admin-menu-panel > nav');
  const main = page.locator('main');
  const { title, create } =
    language === 'nl'
      ? { title: 'Formulieren', create: 'Nieuw formulier' }
      : { title: 'Forms', create: 'New form' };

  await page.setViewportSize({ width: 880, height: 600 });
  await expect(menu).toBeVisible();
  const site = sidebar.locator('.admin-site-name');
  const [siteBox, menuBox] = await Promise.all([site.boundingBox(), menu.boundingBox()]);
  expect(menuBox!.x).toBeGreaterThanOrEqual(siteBox!.x + siteBox!.width);
  expect((await sidebar.boundingBox())!.height, 'one row').toBeLessThanOrEqual(57);
  for (const target of [
    main.getByRole('heading', { name: title, exact: true }),
    main.getByRole('link', { name: create, exact: true }),
    main.locator('#form-inventory tbody tr').first().getByRole('link').first(),
  ])
    await expect(target).toBeInViewport({ ratio: 1 });
  await layoutGate(page, 'admin header at 880 × 600', '.admin-sidebar');
  await page.screenshot({ path: test.info().outputPath(`admin-header-${language}-880.png`) });

  // The bar and that row trade places, and never stand there both.
  for (const width of [959, 961]) {
    await page.setViewportSize({ width, height: 600 });
    await expect(menu).toBeVisible({ visible: width < 960 });
    await expect(page.locator('.admin-bar')).toBeVisible({ visible: width >= 960 });
    await expect(links).toBeVisible({ visible: width >= 960 });
    await layoutGate(page, `admin header at ${width}px`, '.admin-shell');
  }

  await page.setViewportSize({ width: 320, height: 900 });
  await setTextSize(page, '200%');
  await layoutGate(page, 'admin header at 320px and 200% text', '.admin-sidebar');
  await page.screenshot({ path: test.info().outputPath(`admin-header-${language}-320-200.png`) });

  // From the keyboard: the name, Menu, and in it the bar's own controls before the first link.
  await site.focus();
  const tab = async (target: Locator) => {
    await page.keyboard.press('Tab');
    await expect(target).toBeFocused();
    await expect(target).toBeInViewport({ ratio: 1 });
    await expect(target).toHaveCSS('outline-style', 'solid');
  };
  await tab(menu);
  await page.keyboard.press('Enter');
  await expect(links).toBeVisible();
  await expect(sidebar.locator('.ui-locale-switch button')).toHaveCount(2);
  await layoutGate(page, 'expanded admin menu at 320px and 200% text', '.admin-sidebar');
  await page.screenshot({
    path: test.info().outputPath(`admin-header-${language}-320-200-open.png`),
  });
  const inside = sidebar.locator(
    '.admin-bell, .admin-account > summary, .admin-menu-top > a, .ui-locale-switch button, .admin-menu-panel > nav a'
  );
  // The bell, the account, the way to the site, two languages and the first link.
  for (let i = 0; i < 6; i++) await tab(inside.nth(i));
}
