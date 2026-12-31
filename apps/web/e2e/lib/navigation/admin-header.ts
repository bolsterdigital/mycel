// The shared header must leave room for the first form on a short laptop screen. The same
// fixture tests the sidebar boundary and large-text fallback with the regular layout checks.
// Rejected: counting header rows, which would penalise legitimate wrapping in a longer locale.

import { expect, test, type Page } from '@playwright/test';
import { layoutGate, setTextSize } from '../layout';
import { login } from '../login';

export async function exerciseAdminHeader(page: Page, language: string, email: string) {
  await login(page, '/admin/probe/forms', email, { 'accept-language': language });
  await expect(page.locator('html')).toHaveAttribute('lang', language);
  const menu = page.locator('.admin-menu > summary');
  const sidebar = page.locator('.admin-sidebar');
  const main = page.locator('main');
  const { title, create } =
    language === 'nl'
      ? { title: 'Formulieren', create: 'Nieuw formulier' }
      : { title: 'Forms', create: 'New form' };

  await page.setViewportSize({ width: 880, height: 600 });
  await expect(menu).toBeVisible();
  const brand = sidebar.getByRole('link', { name: 'Dreamkit CMS' });
  const site = sidebar.locator('.admin-site-name');
  const [brandBox, siteBox] = await Promise.all([brand.boundingBox(), site.boundingBox()]);
  expect(siteBox!.x).toBeGreaterThanOrEqual(brandBox!.x + brandBox!.width);
  for (const target of [
    main.getByRole('heading', { name: title, exact: true }),
    main.getByRole('link', { name: create, exact: true }),
    main.locator('#form-inventory tbody tr').first().getByRole('link').first(),
  ])
    await expect(target).toBeInViewport({ ratio: 1 });
  await layoutGate(page, 'admin header at 880 × 600', '.admin-sidebar');
  await page.screenshot({ path: test.info().outputPath(`admin-header-${language}-880.png`) });

  for (const width of [959, 961]) {
    await page.setViewportSize({ width, height: 600 });
    await expect(menu).toBeVisible({ visible: width < 960 });
    await expect(sidebar.locator('nav')).toBeVisible({ visible: width >= 960 });
    await layoutGate(page, `admin header at ${width}px`, '.admin-sidebar');
  }

  await page.setViewportSize({ width: 320, height: 900 });
  await setTextSize(page, '200%');
  await expect(
    sidebar
      .getByRole('group', {
        name: language === 'nl' ? 'Taal van de inhoud' : 'Content language',
      })
      .getByRole('button')
  ).toHaveCount(2);
  await layoutGate(page, 'admin header at 320px and 200% text', '.admin-sidebar');
  await page.screenshot({ path: test.info().outputPath(`admin-header-${language}-320-200.png`) });

  await brand.focus();
  for (const target of await sidebar
    .locator(
      '.admin-site-name, .admin-bell, .admin-account > summary, .ui-locale-switch button, .admin-menu > summary'
    )
    .all()) {
    await page.keyboard.press('Tab');
    await expect(target).toBeFocused();
    await expect(target).toBeInViewport({ ratio: 1 });
    await expect(target).toHaveCSS('outline-style', 'solid');
  }
  await page.keyboard.press('Enter');
  await expect(sidebar.locator('nav')).toBeVisible();
  await layoutGate(page, 'expanded admin menu at 320px and 200% text', '.admin-sidebar');
}
