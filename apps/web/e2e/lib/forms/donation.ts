// A one-off gift over HTTP (brief MY-252 PR 2), against the fake payment provider the e2e runner
// starts the fronts with (`PAYMENT_PROVIDER=fake`): a visitor picks an amount on a published page
// with a donation form, passes the hop page to the provider's screen, chooses an outcome and
// lands on the return page that shows it; a second visitor types an amount of their own and
// fails. The administrator then finds both under Donations, and the paid one on the donor's own
// page, and the dashboard's Gifts widget counts the paid one this month (MY-259 PR 2). Works the
// same in the no-js project: the hop is a meta refresh, not a script. The core record is
// `packages/core/src/money/donation-form.test.ts`; the fixtures are made here.

import { expect, test, type Page } from '@playwright/test';
import { localDate, systemPrincipal, useCases } from '@mycel/core';
import { expectNoAxeViolations } from '../axe';
import { pastMinimumFillTime } from '../form';
import { tenantId, withInvoker } from '../invoker';
import { NARROW, layoutGate, setTextSize } from '../layout';
import { freshContext } from '../content-admin/fresh-context';
import { ADMIN, forwarded, login } from '../login';
import { isA11y } from '../project';
import { donationReportLayout, downloadDonations } from './donation-reporting';

/** A published page in Dutch with a fresh donation form on it; returns its slug. */
async function donationPage(project: string): Promise<string> {
  const slug = `doneer-${project}-${Date.now()}`;
  const editor = systemPrincipal(await tenantId(), 'e2e-donation');
  await withInvoker(async (invoker) => {
    const form = await invoker.run(useCases.createForm, editor, { kind: 'donation' });
    const created = await invoker.run(useCases.createItem, editor, {
      slug,
      document: {
        type: 'page',
        title: { nl: 'Steun ons', en: 'Support us' },
        defaultLocale: 'nl',
        locales: ['nl', 'en'],
        blocks: [{ type: 'form', version: 1, props: { formId: form.id } }],
      },
    });
    for (const locale of ['nl', 'en'])
      await invoker.run(useCases.publishItem, editor, {
        itemId: created.item.id,
        revisionId: created.revision.id,
        locale,
      });
  });
  return slug;
}

/** Give on the page, end at the provider's screen with `outcome`, and land on the return page. */
export async function give(
  page: Page,
  slug: string,
  email: string,
  amount: ({ preset: RegExp } | { own: string }) & { interval?: string },
  outcome: 'Betaald' | 'Mislukt'
) {
  // A client address of its own: the spec's other posts share the file's one, and a post
  // without JavaScript has a small hourly bucket per address (`forms/spam.ts`).
  await page.context().setExtraHTTPHeaders(forwarded());
  await page.goto(`/probe/${slug}`);
  if (amount.interval) await page.getByRole('radio', { name: amount.interval }).check();
  if ('preset' in amount) await page.getByRole('radio', { name: amount.preset }).check();
  else {
    await page.getByRole('radio', { name: 'Anders' }).check();
    await page.getByLabel('Ander bedrag (€)').fill(amount.own);
  }
  await page.getByLabel('E-mailadres').fill(email);
  await payGift(page, outcome);
}

export async function payGift(page: Page, outcome: 'Betaald' | 'Mislukt') {
  await pastMinimumFillTime(page);
  await page.getByRole('button', { name: 'Doneer' }).click();
  await expect(page).toHaveURL(/\/_pay\/fake_[0-9a-f-]+$/);
  await expect(page.getByRole('heading', { name: 'Testbetaling' })).toBeVisible();
  if (isA11y()) await expectNoAxeViolations(page, { label: 'fake payment screen' });
  await page.getByRole('button', { name: outcome }).click();
  await expect(page).toHaveURL(/\/donation\/[^/?]+\?back=/);
}

async function refundLayout(page: Page, locale: 'nl' | 'en') {
  await page.setViewportSize(NARROW);
  await expect(page.locator('html')).toHaveAttribute('lang', locale);
  const trigger = page.getByRole('button', {
    name: locale === 'nl' ? 'Betaal terug' : 'Refund',
    exact: true,
  });
  for (const size of ['100%', '200%'] as const) {
    await setTextSize(page, size);
    await layoutGate(page, `payment detail ${locale} at 320px / ${size}`, 'main');
  }
  await expectNoAxeViolations(page, { label: `payment detail ${locale}` });
  await trigger.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button')).toHaveCount(2);
  await layoutGate(page, `refund dialog ${locale} at 320px / 200%`, 'main');
  await expectNoAxeViolations(page, { label: `refund dialog ${locale}` });
  await page.keyboard.press('Tab');
  const submit = dialog.getByRole('button', {
    name: locale === 'nl' ? 'Betaal terug' : 'Confirm refund',
  });
  await expect(submit).toBeFocused();
  await expect(submit).toBeInViewport({ ratio: 1 });
  await dialog.screenshot({ path: test.info().outputPath(`refund-dialog-${locale}-320-200.png`) });
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await setTextSize(page, '16px');
}

async function exerciseRefund(page: Page, email: string, returnUrl: string) {
  await page.goto('/admin/probe/donations');
  await page
    .getByRole('row')
    .filter({ hasText: email })
    .getByRole('link', { name: /€\s?25/ })
    .click();
  const detail = new URL(page.url()).pathname;
  const paymentId = detail.split('/').at(-1)!;
  await expect(page.getByRole('heading', { level: 1, name: /€\s?25/ })).toBeVisible();
  if (isA11y()) {
    await refundLayout(page, 'nl');
    const english = await freshContext(page.context().browser()!, 'en-GB', NARROW);
    try {
      const en = await english.newPage();
      await login(en, detail, ADMIN, { 'accept-language': 'en-GB' });
      await refundLayout(en, 'en');
    } finally {
      await english.close();
    }
  }

  await page.getByRole('button', { name: 'Betaal terug' }).press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText(email);
  await expect(dialog).toContainText(/€\s?25/);
  await dialog.getByRole('button', { name: 'Betaal terug' }).press('Enter');
  await expect(page.getByText('Terugbetaling aangevraagd')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Betaal terug' })).toHaveCount(0);
  if (isA11y()) await expectNoAxeViolations(page, { label: 'refund requested' });

  const tenant = await tenantId();
  await expect
    .poll(
      () =>
        withInvoker(
          async (invoker) =>
            (
              await invoker.run(useCases.getDonation, systemPrincipal(tenant, 'e2e-refund'), {
                paymentId,
              })
            ).refund?.status
        ),
      { timeout: 15_000 }
    )
    .toBe('sent');
  // The fake checkout has no public callback. Revisiting its signed return checks the same fact.
  await page.goto(returnUrl);
  await page.goto(detail);
  const ledger = page.getByRole('table', { name: 'Geschiedenis' });
  await expect(ledger.getByRole('row').filter({ hasText: 'Terugbetaald' })).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Betaal terug' })).toHaveCount(0);
}

export async function exerciseDonation(page: Page, project: string): Promise<void> {
  const slug = await donationPage(project);
  const stamp = `${project}-${Date.now()}`;
  const paid = `gever-${stamp}@example.org`;
  const failed = `twijfel-${stamp}@example.org`;
  // Other tests give in parallel, so the dashboard is held to "more than before", not a number.
  const giftsBefore = await withInvoker(async (invoker) => {
    const summary = await invoker.run(
      useCases.getDonationSummary,
      systemPrincipal(await tenantId(), 'e2e-donation'),
      {}
    );
    return summary.currencies.find((c) => c.currency === 'EUR')?.month.gifts ?? 0;
  });

  await page.goto(`/probe/${slug}`);
  const presets = page.getByRole('group', { name: 'Bedrag' });
  await expect(presets.getByRole('radio')).toHaveCount(4);
  if (isA11y()) {
    await expectNoAxeViolations(page, { label: 'donation form' });
    await page.setViewportSize(NARROW);
    await setTextSize(page, '200%');
    await layoutGate(page, 'donation form at 320px / 200%', 'main');
    await setTextSize(page, '16px');
  }
  await page.goto(`/probe/en/${slug}`);
  await page.getByRole('radio', { name: 'Other' }).check();
  await expect(page.getByLabel('Another amount (€)')).toBeVisible();
  if (isA11y()) {
    await setTextSize(page, '200%');
    await layoutGate(page, 'English donation form at 320px / 200%', 'main');
    await setTextSize(page, '16px');
  }

  await give(page, slug, paid, { preset: /25/ }, 'Betaald');
  const returnUrl = page.url();
  await expect(page.getByRole('heading', { name: 'Dank je wel voor je gift' })).toBeVisible();
  await expect(page.getByText(/Bedrag: €\s?25$/)).toBeVisible();
  if (isA11y()) await expectNoAxeViolations(page, { label: 'donation thanks' });
  await expect(page.getByRole('link', { name: 'Terug naar de pagina' })).toHaveAttribute(
    'href',
    `/${slug}`
  );

  await give(page, slug, failed, { own: '12,50' }, 'Mislukt');
  await expect(page.getByRole('heading', { name: 'Je gift is niet gelukt' })).toBeVisible();
  await expect(page.getByText(/Bedrag: €\s?12,50$/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Probeer opnieuw' })).toHaveAttribute(
    'href',
    `/${slug}`
  );

  await login(page, '/admin/probe/donations');
  const row = (email: string) => page.getByRole('row').filter({ hasText: email });
  await expect(row(paid)).toContainText(/€\s?25/);
  await expect(row(paid)).toContainText('Betaald');
  await expect(row(failed)).toContainText(/€\s?12,50/);
  await expect(row(failed)).toContainText('Mislukt');
  await page.goto('/admin/probe/donations?status=failed');
  await expect(row(failed)).toBeVisible();
  await expect(row(paid)).toHaveCount(0);
  const month = localDate(new Date(), 'Europe/Amsterdam').slice(0, 7);
  const start = new Date(`${month}-01T00:00:00Z`);
  const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0));
  await page.getByLabel('Vanaf').fill(`${month}-01`);
  await page.getByLabel('Tot en met').fill(end.toISOString().slice(0, 10));
  await page.getByLabel('Soort', { exact: true }).selectOption('oneoff');
  await page.getByRole('button', { name: 'Filteren' }).click();
  await expect(page.getByLabel('Vanaf')).toHaveValue(`${month}-01`);
  await expect(row(failed)).toBeVisible();
  const visible = await page
    .locator('#donations tbody th a')
    .evaluateAll((links) => links.map((link) => link.getAttribute('href')?.split('/').at(-1)));
  expect(visible.length).toBeGreaterThan(0);
  const exported = await downloadDonations(page);
  expect(exported.map((cells) => cells[6])).toEqual(visible);
  expect(exported.every((cells) => cells[3] === 'failed' && cells[4] === 'oneoff')).toBe(true);
  if (isA11y()) await donationReportLayout(page, 'payments');
  await page.goto('/admin/probe/donations');
  await row(paid).getByRole('link', { name: paid }).click();
  await expect(page.getByRole('heading', { name: paid })).toBeVisible();
  await expect(page.getByText(/Gaf €\s?25/)).toBeVisible();

  const gifts = page.getByRole('region', { name: 'Giften' });
  const giftsNow = async () => {
    await page.goto('/admin/probe');
    const link = gifts.locator('a[href$="/donations?status=paid"]');
    return (await link.count()) ? Number((await link.textContent())!.replace(/\D/g, '')) : 0;
  };
  await expect.poll(giftsNow, { timeout: 15_000 }).toBeGreaterThan(giftsBefore);
  await expect(gifts.getByText('Ontvangen deze maand')).toBeVisible();
  await expect(gifts.getByRole('link', { name: /betalend(e leden| lid)/ })).toHaveAttribute(
    'href',
    '/admin/probe/donations/recurring?status=active&kind=membership'
  );
  if (isA11y()) {
    await expectNoAxeViolations(page, { label: 'dashboard with gifts' });
    await page.setViewportSize(NARROW);
    await setTextSize(page, '200%');
    await layoutGate(page, 'dashboard gifts at 320px / 200%', '.ui-widget:has(#dash-gifts)');
    await setTextSize(page, '16px');
  }
  await exerciseRefund(page, paid, returnUrl);
}
