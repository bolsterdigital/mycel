// The newsletter's own environment (ADR 042 rule 4): from the site admin's menu to
// Editions, the newsletter menu in place of the site's (Editions, Lists, Subscribers, Site admin),
// a list's row to its subscribers, and "New edition" to a draft in the editor; all native links,
// details and one form post, so the no-JS project walks the same path at 320 CSS px. A member
// without `supporters:read` sees Editions only and is refused Lists. Layout and axe of the three
// screens are the generic gate's (routes.ts); the menu's place is the data test (nav.test.ts).
import { capabilitiesFor, systemPrincipal, UseCaseError, useCases } from '@mycel/core';
import { expect, type Page } from '@playwright/test';
import { tenantId, withInvoker } from '../invoker';
import { ADMIN, login } from '../login';

const AUTHOR = 'newsletter-author@probe.test';

const menu = (page: Page) => page.locator('.admin-menu nav');

export async function exerciseNewsletterShell(page: Page) {
  await login(page, '/admin/probe', ADMIN, { 'accept-language': 'nl' });
  await page.locator('.admin-menu > summary').click();
  await menu(page).getByRole('link', { name: 'Nieuwsbrief', exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/probe\/nieuwsbrief\/edities$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Edities' })).toBeVisible();
  // The seeded edition (scripts/e2e/probe-fixtures.mjs) is a row link with its state.
  await expect(
    page.getByRole('main').getByRole('link', { name: /Nieuwsbrief december/ })
  ).toBeVisible();

  await page.locator('.admin-menu > summary').click();
  await expect(menu(page).getByRole('link')).toHaveText([
    'Edities',
    'Lijsten',
    'Abonnees',
    'Sitebeheer',
  ]);
  await expect(menu(page).getByRole('link', { name: 'Edities' })).toHaveAttribute(
    'aria-current',
    'page'
  );
  await menu(page).getByRole('link', { name: 'Lijsten' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Lijsten' })).toBeVisible();
  await page.locator('main a[href$="/nieuwsbrief/abonnees?list=newsletter"]').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Abonnees' })).toBeVisible();
  expect(new URL(page.url()).searchParams.get('list')).toBe('newsletter');

  await page.goto('/admin/probe/nieuwsbrief/edities');
  await page.getByRole('button', { name: 'Nieuwe editie', exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/probe\/content\/[0-9a-f-]{36}$/);

  await page.goto('/admin/probe/nieuwsbrief/edities');
  await page.locator('.admin-menu > summary').click();
  await menu(page).getByRole('link', { name: 'Sitebeheer' }).click();
  await expect(page).toHaveURL(/\/admin\/probe$/);
}

/** An author (no `supporters:read`), invited once; a second run finds them already there. */
export async function exerciseNewsletterWithoutSupporters(page: Page) {
  await withInvoker(async (invoker) => {
    try {
      await invoker.run(useCases.inviteMember, systemPrincipal(await tenantId(), 'e2e'), {
        email: AUTHOR,
        capabilities: capabilitiesFor('author'),
      });
    } catch (e) {
      if (!(e instanceof UseCaseError && e.code === 'conflict')) throw e;
    }
  });
  await login(page, '/admin/probe/nieuwsbrief/edities', AUTHOR, { 'accept-language': 'nl' });
  // The entrance itself opens on Editions.
  await page.goto('/admin/probe/nieuwsbrief');
  await expect(page).toHaveURL(/\/admin\/probe\/nieuwsbrief\/edities$/);
  await page.locator('.admin-menu > summary').click();
  await expect(menu(page).getByRole('link')).toHaveText(['Edities', 'Sitebeheer']);
  expect((await page.goto('/admin/probe/nieuwsbrief/lijsten'))?.status()).toBe(403);
  expect((await page.goto('/admin/probe/nieuwsbrief/abonnees'))?.status()).toBe(403);
}
