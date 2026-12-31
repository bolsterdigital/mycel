// Registering for an event from the editor's choice to the list of participants, and the refusal
// after closing: also for the page a visitor still had open. Core covers the closing rules one by
// one. Rejected: moving the server's clock, which every other test shares; the event is far ahead
// and its registration closes by an earlier time of its own.
import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { systemPrincipal, useCases } from '@mycel/core';
import { expectNoAxeViolations } from '../axe';
import { editorReady, reloadsEditor } from '../editor';
import { tenantId, withInvoker } from '../invoker';
import { NARROW, layoutGate, setTextSize } from '../layout';
import { forwarded } from '../login';
import { isA11y } from '../project';
import { openPublication } from '../publication';

async function measure(page: Page, label: string) {
  if (!isA11y()) return;
  await expectNoAxeViolations(page);
  await page.setViewportSize(NARROW);
  await setTextSize(page, '200%');
  await layoutGate(page, label, 'main');
  await page.screenshot({ path: test.info().outputPath(`${label}-320-200.png`), fullPage: true });
  await setTextSize(page, '100%');
  await page.setViewportSize({ width: 1280, height: 900 });
}

/** Goes on in the session `exerciseEventPage` signed in: one editor's work, one login. */
export async function exerciseEventRegistration(page: Page) {
  const slug = `workshop-${randomUUID().slice(0, 8)}`;
  const principal = systemPrincipal(await tenantId(), 'e2e');
  const document = (title: string) => ({
    type: 'page' as const,
    profile: 'event' as const,
    defaultLocale: 'nl',
    locales: ['nl'],
    title: { nl: title },
    blocks: [],
    event: { startsAt: '2099-03-05T20:00' },
  });
  const { formId, itemId } = await withInvoker(async (invoker) => {
    const form = await invoker.run(useCases.createForm, principal, {
      kind: 'rsvp',
      name: { nl: `Aanmelding ${slug}`, en: `Registration ${slug}` },
    });
    const { version } = await invoker.run(useCases.getFormForAuthoring, principal, { id: form.id });
    await invoker.run(useCases.updateForm, principal, {
      baseVersion: version,
      value: { ...form, minFillSeconds: 0 },
    });
    const { item } = await invoker.run(useCases.createItem, principal, {
      slug,
      document: document('Workshop'),
    });
    return { formId: form.id, itemId: item.id };
  });

  const edit = `/admin/probe/content/${itemId}`;
  const publish = async (button: string) => {
    await openPublication(page);
    await reloadsEditor(page, () =>
      page.locator('#publication-nl').getByRole('button', { name: button, exact: true }).click()
    );
    await expect(page).toHaveURL(/\?done=publish/);
  };
  await page.goto(edit);
  await editorReady(page);
  const choice = page.getByLabel('Registration', { exact: true });
  const address = page.getByLabel('Registration address');
  const closes = page.getByLabel('Registration closes');
  // The two fields follow the choice, without a script as well.
  await expect(closes).toBeHidden();
  await choice.selectOption('link');
  await expect(address).toBeVisible();
  await choice.selectOption(formId);
  await expect(address).toBeHidden();
  await closes.fill('2099-03-01T12:00');
  await reloadsEditor(page, () =>
    page.getByRole('button', { name: 'Save', exact: true }).first().click()
  );
  await expect(choice).toHaveValue(formId);
  await expect(closes).toHaveValue('2099-03-01T12:00');
  await measure(page, 'event-registration-edit');
  await publish('Publish');

  const visitor = await page
    .context()
    .browser()!
    .newContext({
      baseURL: new URL(page.url()).origin,
      javaScriptEnabled: isA11y(),
      extraHTTPHeaders: forwarded(),
    });
  try {
    const site = await visitor.newPage();
    await site.goto(`/probe/${slug}`);
    await expect(site.locator('.page-event')).toContainText('Kan tot zondag 1 maart 2099 om 12:00');
    const go = site.getByRole('link', { name: 'Meld je aan', exact: true });
    await go.click();
    await expect(site.getByRole('heading', { name: 'Aanmelden', exact: true })).toBeInViewport();
    await measure(site, 'event-registration-public');
    await site.getByLabel('E-mailadres').fill(`${slug}@probe.test`);
    await site.locator('main form button[type="submit"]').click();
    await expect(site).toHaveURL(/\/thanks/);

    // Beside the event: how many, and the list.
    await page.goto(edit);
    await page.getByRole('link', { name: '1 registration', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/forms/${formId}/submissions`));
    await expect(page.locator('#submissions')).toContainText(`${slug}@probe.test`);

    // A second event cannot take the form.
    await expect(
      withInvoker((invoker) =>
        invoker.run(useCases.createItem, principal, {
          slug: `${slug}-2`,
          document: {
            ...document('Tweede'),
            event: { startsAt: '2099-04-05T20:00', registration: { kind: 'form', formId } },
          },
        })
      )
    ).rejects.toMatchObject({
      issues: [{ message: 'content.event.registration-form-taken' }],
    });

    // Closed while a visitor had the page open.
    await site.goto(`/probe/${slug}`);
    await site.getByLabel('E-mailadres').fill(`${slug}-late@probe.test`);
    await page.goto(edit);
    await editorReady(page);
    await closes.fill('2026-01-01T12:00');
    await reloadsEditor(page, () =>
      page.getByRole('button', { name: 'Save', exact: true }).first().click()
    );
    await publish('Publish changes');
    const [refused] = await Promise.all([
      site.waitForResponse((r) => r.request().method() === 'POST'),
      site.locator('main form button[type="submit"]').click(),
    ]);
    expect(refused.status()).toBe(403);
    await expect(site.locator('main')).toContainText('Aanmelden voor dit evenement is gesloten.');
    await site.goto(`/probe/${slug}`);
    await expect(site.locator('.page-event')).toContainText('Gesloten');
    await expect(site.locator('main form')).toHaveCount(0);
    await expect(go).toHaveCount(0);
    await measure(site, 'event-registration-closed');
    const { total } = await withInvoker((invoker) =>
      invoker.run(useCases.listFormSubmissions, principal, { formId, limit: 1 })
    );
    expect(total).toBe(1);
  } finally {
    await visitor.close();
  }
}
