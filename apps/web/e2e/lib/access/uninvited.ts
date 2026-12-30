// A login nobody invited is no operator: no session, no account row, and a page that says so and
// offers another account. Here, apart from admin.spec.ts, because that spec is at its byte limit.
// The second half is the neighbour case: someone with a session through another site still gets
// nothing of probe. Rejected: a fresh second site per run (`nobody@probe.test` is a member of the
// fixed site `e2e-elders` that `scripts/e2e/e2e.mjs` seeds, so the picker has one stable entry).

import { type Page, expect } from '@playwright/test';
import { expectNoAxeViolations } from '../axe';
import { asOwner } from '../invoker';
import { forwarded, login } from '../login';

/** Someone `scripts/e2e/e2e.mjs` invited to the site `e2e-elders` and to nothing else. */
export const NEIGHBOUR = 'nobody@probe.test';

export async function uninvitedLogin(page: Page) {
  const email = `uninvited-${Date.now()}-${Math.floor(Math.random() * 1e6)}@probe.test`;
  await page.context().setExtraHTTPHeaders(forwarded());
  await page.goto('/admin');
  await page.locator('main a[href*="start=1"]').click();
  await page.getByLabel('E-mail').fill(email);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/admin\/login\?reason=no-account$/);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Dit account heeft geen toegang tot een site' })
  ).toBeVisible();
  await expect(page.locator('main')).toContainText('er is niets over je bewaard');
  await expect(page.locator('main a[href*="start=1"]')).toHaveAttribute('href', /other=1/);
  await expectNoAxeViolations(page);
  // No session came of it, and no account.
  await page.goto('/admin');
  await expect(page).toHaveURL(/\/admin\/login\?return=/);
  const rows = await asOwner((owner) =>
    owner.selectFrom('operators').select('id').where('email', '=', email).execute()
  );
  expect(rows).toEqual([]);
}

export async function neighbourGetsNothing(page: Page) {
  await login(page, '/admin?all', NEIGHBOUR);
  await expect(page.getByRole('heading', { level: 1, name: 'Jouw sites' })).toBeVisible();
  await expect(page.locator('main')).not.toContainText('Probe');
  const response = await page.goto('/admin/probe');
  expect(response?.status()).toBe(403);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Geen toegang tot deze site' })
  ).toBeVisible();
  await expectNoAxeViolations(page);
}
