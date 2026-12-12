// Exercise the same native download on both donation lists, in the no-JavaScript project too.
// Reuse the browser layout gate for all three filter actions in both interface languages.

import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { expectNoAxeViolations } from '../axe';
import { freshContext } from '../content-admin/fresh-context';
import { NARROW, layoutGate, setTextSize } from '../layout';
import { ADMIN, login } from '../login';

export async function downloadDonations(page: Page) {
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Exporteer als CSV' }).click();
  const file = await downloaded;
  expect(file.suggestedFilename()).toBe('donations.csv');
  const csv = await readFile(await file.path(), 'utf8');
  const [header, ...rows] = csv.trimEnd().split('\r\n');
  expect(header?.replace(/^\uFEFF/, '')).toBe(
    'created_at,amount_minor,currency,status,kind,campaign_id,payment_id,subscription_id,provider_reference,email'
  );
  return rows.map((row) => row.split(','));
}

export async function donationReportLayout(page: Page, list: 'payments' | 'recurring') {
  const measure = async (target: Page, locale: 'nl' | 'en') => {
    await expect(target.locator('html')).toHaveAttribute('lang', locale);
    await target.setViewportSize(NARROW);
    await setTextSize(target, '200%');
    await layoutGate(target, `donation export ${list} ${locale} at 320px / 200%`, 'main');
    await expectNoAxeViolations(target, { label: `donation export ${list} ${locale}` });
    await target.locator('form.ui-fields .ui-actions').screenshot({
      path: test.info().outputPath(`donation-export-${list}-${locale}-320-200.png`),
    });
  };
  await measure(page, 'nl');
  await setTextSize(page, '16px');
  const context = await freshContext(page.context().browser()!, 'en-GB', NARROW);
  try {
    const english = await context.newPage();
    const url = new URL(page.url());
    await login(english, url.pathname + url.search, ADMIN, { 'accept-language': 'en-GB' });
    await measure(english, 'en');
  } finally {
    await context.close();
  }
}
