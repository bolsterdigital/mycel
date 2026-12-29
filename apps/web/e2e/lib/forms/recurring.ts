// Giving monthly (MY-254 PR 2), against the fake payment provider of the e2e runner: a donation
// form that offers once and monthly, a visitor who chooses monthly and pays the first payment,
// the return page that says how often from now on, the gift under Donations → Recurring with its
// own page, the giver's page that says "Geeft € 10 per maand", and "Stop" from the gift's page.
// Charges by mandate are the worker's (`subscriptions.charge`), proven in
// `packages/api/src/subscriptions-job.test.ts`; this spec covers what a person sees.

import { donationReportLayout, downloadDonations } from './donation-reporting';
import { expect, test, type Page } from '@playwright/test';
import { systemPrincipal, useCases } from '@mycel/core';
import { expectNoAxeViolations } from '../axe';
import { freshContext } from '../content-admin/fresh-context';
import { tenantId, withInvoker } from '../invoker';
import { NARROW, layoutGate, setTextSize } from '../layout';
import { ADMIN, login } from '../login';
import { isA11y } from '../project';
import { cornerProblems } from '../theme/corners';
import { give } from './donation';
import { mailTo } from './mail';

/** A published page with a donation form whose amount offers once and monthly. */
export async function monthlyPage(project: string): Promise<string> {
  const slug = `maandelijks-${project}-${Date.now()}`;
  const editor = systemPrincipal(await tenantId(), 'e2e-recurring');
  await withInvoker(async (invoker) => {
    const form = await invoker.run(useCases.createForm, editor, { kind: 'donation' });
    const { version } = await invoker.run(useCases.getForm, editor, { id: form.id });
    await invoker.run(useCases.updateForm, editor, {
      baseVersion: version,
      value: {
        ...form,
        fields: form.fields.map((f) =>
          f.type === 'amount' ? { ...f, intervals: ['once' as const, 'month' as const] } : f
        ),
      },
    });
    const created = await invoker.run(useCases.createItem, editor, {
      slug,
      document: {
        type: 'page',
        title: { nl: 'Geef maandelijks' },
        defaultLocale: 'nl',
        locales: ['nl'],
        blocks: [{ type: 'form', version: 1, props: { formId: form.id, variant: 'card' } }],
      },
    });
    await invoker.run(useCases.publishItem, editor, {
      itemId: created.item.id,
      revisionId: created.revision.id,
      locale: 'nl',
    });
  });
  return slug;
}

async function operatorLayout(page: Page, locale: 'nl' | 'en') {
  await page.setViewportSize(NARROW);
  const group = page.locator('#giving-actions');
  const label =
    locale === 'nl'
      ? 'Stuur de gever de link naar Mijn giften'
      : 'Send the giver the My giving link';
  await expect(page.locator('html')).toHaveAttribute('lang', locale);
  await expect(group.getByRole('button', { name: label })).toBeVisible();
  await expect(group.locator('button[command="show-modal"]')).toHaveCount(5);
  for (const size of ['100%', '200%'] as const) {
    await setTextSize(page, size);
    await layoutGate(page, `recurring gift ${locale} at 320px / ${size}`, 'main');
  }
  await expectNoAxeViolations(page, { label: `recurring gift actions ${locale}` });
  await group.screenshot({ path: test.info().outputPath(`giving-actions-${locale}-320-200.png`) });
  await group.getByRole('button', { name: label }).click();
  await expectNoAxeViolations(page, { label: `recurring gift link dialog ${locale}` });
  await layoutGate(page, `recurring gift link dialog ${locale} at 320px / 200%`, 'main');
  await page.keyboard.press('Escape');
  await expect(group.getByRole('button', { name: label })).toBeFocused();
  await setTextSize(page, '100%');
}

async function changeAsOperator(page: Page, giver: string) {
  for (const [label, result, step, subject] of [
    ['Pauzeren', 'De gift is gepauzeerd.', 'Gepauzeerd', /is gepauzeerd$/],
    ['Bedrag wijzigen', 'Het bedrag is gewijzigd.', 'Bedrag gewijzigd', /is gewijzigd$/],
    ['Hervatten', 'De gift is hervat.', 'Hervat', /is hervat$/],
  ] as const) {
    await page.getByRole('button', { name: label, exact: true }).press('Enter');
    const dialog = page.getByRole('dialog');
    await expect(
      dialog.getByText('De gever krijgt hiervan een mail.', { exact: false })
    ).toBeVisible();
    if (label === 'Bedrag wijzigen') await dialog.getByLabel('Bedrag').fill('5,00');
    await dialog.getByRole('button', { name: label, exact: true }).press('Enter');
    await expect(page.getByText(result, { exact: true })).toBeVisible();
    await expect(
      page.getByRole('table', { name: 'Geschiedenis' }).getByRole('row').filter({ hasText: step })
    ).toContainText(ADMIN);
    const mail = await mailTo(giver, subject);
    expect(mail.text).toContain('/my-giving/');
    if (label === 'Bedrag wijzigen') expect(mail.text).toMatch(/€\s?5 per maand/);
  }
  await expect(page.getByRole('heading', { level: 1, name: /€\s?5 per maand/ })).toBeVisible();
}

export async function exerciseRecurring(page: Page, project: string): Promise<void> {
  const slug = await monthlyPage(project);
  const giver = `maandelijks-${project}-${Date.now()}@example.org`;

  await page.goto(`/probe/${slug}`);
  const often = page.getByRole('group', { name: 'Hoe vaak?' });
  await expect(often.getByRole('radio', { name: 'Eenmalig' })).toBeChecked();
  if (isA11y()) {
    await expectNoAxeViolations(page, { label: 'monthly donation form' });
    await page.setViewportSize(NARROW);
    await setTextSize(page, '200%');
    await layoutGate(page, 'monthly donation form at 320px / 200%', 'main');
    expect(await cornerProblems(page), 'how often and how much').toEqual([]);
    await setTextSize(page, '16px');
  }

  await give(page, slug, giver, { preset: /10/, interval: 'Maandelijks' }, 'Betaald');
  await expect(page.getByRole('heading', { name: 'Dank je wel voor je gift' })).toBeVisible();
  await expect(page.getByText(/Je geeft voortaan €\s?10 per maand\./)).toBeVisible();

  await login(page, '/admin/probe/donations/recurring', ADMIN, { 'accept-language': 'nl' });
  const row = page.getByRole('row').filter({ hasText: giver });
  await expect(row).toContainText(/€\s?10 per maand/);
  await expect(row).toContainText('Loopt');
  await expect(page.getByRole('heading', { name: 'Verloop van lopende giften' })).toBeVisible();
  if (isA11y()) await donationReportLayout(page, 'recurring');

  await row.getByRole('link', { name: giver }).click();
  await expect(page.getByRole('heading', { name: giver })).toBeVisible();
  await expect(page.getByRole('link', { name: /Geeft €\s?10 per maand/ })).toBeVisible();
  await expect(page.getByText(/Begon €\s?10 per maand te geven/)).toBeVisible();

  await page.getByRole('link', { name: /Geeft €\s?10 per maand/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: /€\s?10 per maand/ })).toBeVisible();
  await expect(
    page
      .getByRole('table', { name: 'Betalingen' })
      .getByRole('row')
      .filter({ hasText: 'Eerste betaling' })
  ).toContainText('Betaald');
  const detail = new URL(page.url()).pathname;
  const subscriptionId = detail.split('/').at(-1)!;
  // Seed the failed-collection state for the browser. The charge runner and the retry itself
  // are exercised with real attempts and keys by the subscription conformance suite.
  const operator = systemPrincipal(await tenantId(), 'e2e-recurring');
  await withInvoker((_, uow) =>
    uow.run(operator, async (ctx) => {
      const sub = (await ctx.subscriptions.lock(subscriptionId))!;
      await ctx.subscriptions.save({
        ...sub,
        failedAttempts: 1,
        paidThrough: new Date(ctx.clock.now().getTime() - 60_000).toISOString(),
      });
    })
  );
  await page.goto('/admin/probe/donations/recurring?attention=failed');
  await expect(page.getByLabel('Incassoverloop')).toHaveValue('failed');
  const exported = await downloadDonations(page);
  expect(exported.some((cells) => cells[7] === subscriptionId && cells[9] === giver)).toBe(true);
  await expect(page.getByRole('link', { name: /vraagt aandacht|vragen aandacht/ })).toBeVisible();
  await page
    .getByRole('row')
    .filter({ hasText: giver })
    .getByRole('link', { name: /€\s?10 per maand/ })
    .click();
  await expect(page.getByRole('button', { name: 'Probeer nu opnieuw' })).toBeVisible();
  if (isA11y()) {
    await operatorLayout(page, 'nl');
    const english = await freshContext(page.context().browser()!, 'en-GB', NARROW);
    try {
      const en = await english.newPage();
      await login(en, detail, ADMIN, { 'accept-language': 'en-GB' });
      await operatorLayout(en, 'en');
    } finally {
      await english.close();
    }
  }

  await changeAsOperator(page, giver);
  await page.getByRole('button', { name: 'Stuur de gever de link naar Mijn giften' }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Stuur de gever de link naar Mijn giften' })
    .click();
  await expect(page.getByText('De mail met de link staat klaar voor verzending.')).toBeVisible();
  expect((await mailTo(giver, /^Beheer je gift aan/)).text).toContain('/my-giving/');

  await page.getByRole('button', { name: 'Stoppen' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Stoppen' }).click();
  await expect(
    page.getByText('De gift is gestopt. Er wordt niets meer geïncasseerd.')
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Stoppen' })).toHaveCount(0);
  await expect(page.getByText('Gestopt').first()).toBeVisible();
}
