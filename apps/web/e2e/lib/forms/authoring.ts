// The form-admin task is kept beside its fixture, rather than expanding the access spec's copy.
import { test, expect, type Page } from '@playwright/test';
import { login } from '../login';
import { layoutGate, setTextSize, NARROW } from '../layout';
import { expectNoAxeViolations } from '../axe';
import { asOwner, withInvoker } from '../invoker';
import { testTenant, closeTenantWork } from '@mycel/db/testing';
import { uuidv7 } from '@mycel/db';
import { systemPrincipal, useCases } from '@mycel/core';
export async function authorForm(page: Page, locale: string) {
  const slug = `forms-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const tenant = await asOwner((db) =>
    testTenant(db, slug, { locales: ['nl', 'en'], platformDomain: process.env['PLATFORM_DOMAIN']! })
  );
  const principal = systemPrincipal(tenant.id, 'form-admin-e2e');
  const email = `${slug}@probe.test`;
  await withInvoker((i) =>
    i.run(useCases.inviteMember, principal, { email, capabilities: ['tenant:admin'] })
  );
  await login(page, `/admin/${slug}/forms`, email, { 'accept-language': locale });
  const creation = page.locator('form[action="?/create"]');
  await creation.locator('[name="name"]').fill('Contact met ons');
  await creation.locator('select').selectOption('signup');
  await creation.locator('button').click();
  await expect(page).toHaveURL(/\/forms\/[a-f0-9-]+$/);
  await expect(page.locator('html')).toHaveAttribute('lang', locale);
  const formId = page.url().split('/').pop()!;
  const lastEdit = async () =>
    (await withInvoker((i) => i.run(useCases.listForms, principal, {}))).forms.find(
      (f) => f.id === formId
    )!.updatedAt!;
  const created = await lastEdit();
  const settings = page.locator('#form-settings form').first();
  const version = settings.locator('[name="version"]');
  const before = await version.inputValue();
  await settings.locator('button').click();
  await expect(version).toHaveValue(before);
  expect(await lastEdit()).toBe(created);
  await settings.locator('[name="name.nl"]').fill('Contact met ons');
  await settings.locator('[name="name.en"]').fill('Contact our team');
  await settings.locator('button').click();
  await expect(settings.locator('[name="name.en"]')).toHaveValue('Contact our team');
  await page.goto(`/admin/${slug}/forms`);
  const edited = await lastEdit();
  expect(Date.parse(edited)).toBeGreaterThan(Date.parse(created));
  await expect(page.locator('#form-inventory time')).toHaveAttribute('datetime', edited);
  await expect(page.locator(`a[href="/admin/${slug}/forms/${formId}"]`)).toContainText(
    locale === 'nl' ? 'Contact met ons' : 'Contact our team'
  );
  await page.locator(`a[href="/admin/${slug}/forms/${formId}"]`).click();
  await page.getByText(locale === 'nl' ? 'Veld toevoegen' : 'Add field', { exact: true }).click();
  await page.locator('a[href^="?newField=text&"]').click();
  const field = page.locator('#edit-field');
  await field.locator('[name="label.nl"]').fill('Onderwerp');
  await field.locator('[name="label.en"]').fill('Topic');
  await field.locator('button[name="command"][value="field"]:visible').click();
  await exerciseFieldRows(page, locale);
  const formPath = new URL(page.url()).pathname;
  await page.goto(formPath + '/settings/notifications');
  const mail = page
    .locator('form[action^="?/mail"]')
    .filter({ has: page.locator('[name="command"][value="mailSettings"]') });
  await mail.locator('[name="enabled"]').check();
  await mail.locator('button').click();
  await page.goto(formPath);
  const feed = page
    .locator('details')
    .filter({ has: page.locator('form[action="?/feed"]') })
    .last();
  await feed.locator('summary').first().click();
  await feed.locator('[name="id"]').fill('news');
  await feed.locator('[name="command"][value="feed"]').click();
  await expect(page.locator('main')).toContainText('news');
  await page.goto(formPath + '/settings/notifications');
  const [actionId] = await configureMessages(page);
  const preview = page.locator('form[action="?/preview"]');
  await preview.locator('[name="sample.email"]').fill('synthetic@example.org');
  await preview.locator('[name="sample.onderwerp"]').fill('question');
  await preview.locator('[name="sample.consent"]').check();
  await preview.locator('button').click();
  await expect(page.locator('main')).toContainText('Alpha');
  await expect(page.locator('main')).toContainText('Beta');
  // A leased historical attempt is a stable recovery fixture: its real event cannot send twice.
  await withInvoker(async (i, uow) => {
    const { form: definition, version } = await i.run(useCases.getForm, principal, { id: formId });
    const submissionId = uuidv7(),
      eventId = uuidv7();
    await uow.run(principal, async (c) => {
      await c.submissions.insert({
        id: submissionId,
        formId,
        values: { email: 'synthetic@example.org', consent: true, onderwerp: 'question' },
        locale: 'en',
        pageUrl: null,
        ipHash: null,
        createdAt: new Date(),
        confirmedAt: null,
        list: definition.list,
        consentTextVersion: definition.consentTextVersion,
        evaluation: {
          version,
          definition,
          activeFieldIds: definition.fields.map((f) => f.id ?? f.name),
          requiredFieldIds: ['email', 'consent'],
          discardedFieldIds: [],
          mailActions: [
            {
              actionId: actionId!,
              version: 'synthetic-v1',
              eventId,
              recipient: 'team@example.org',
            },
          ],
        },
      });
      await c.events.publish({
        id: eventId,
        tenantId: tenant.id,
        type: 'form.mail.planned',
        occurredAt: new Date(),
        actor: principal.actor,
        props: {
          submissionId,
          email: 'synthetic@example.org',
          formId,
          actionId: actionId!,
          actionVersion: 'synthetic-v1',
          kind: 'notification',
          locale: 'en',
          recipient: 'team@example.org',
          copy: {
            subject: 'Alpha',
            text: 'Hello question',
            sources: { subject: 'tenant', text: 'tenant' },
          },
        },
      });
      await c.mailSends.claim(
        {
          key: `forms.mail:${eventId}`,
          subscriber: 'forms.mail',
          eventId,
          correlation: 'a'.repeat(64),
        },
        { at: new Date(), until: new Date(Date.now() + 3600000), expected: null }
      );
    });
  });
  await page.goto(formPath);
  await page.locator('a[href$="/submissions"]').click();
  await page.setViewportSize(NARROW);
  await setTextSize(page, '200%');
  await layoutGate(page, 'submission filters and export at 320px / 200%', 'main');
  for (const control of await page.locator('main .ui-actions .ui-button').all()) {
    const box = await control.boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(44);
    expect(box?.height).toBeGreaterThanOrEqual(44);
    expect(await control.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  }
  await expectNoAxeViolations(page);
  const listShot = `.scratch/submissions-${locale}-320-200.png`;
  await page.screenshot({ path: listShot, fullPage: true });
  await test.info().attach('submissions-' + locale + '-320-200', {
    path: listShot,
    contentType: 'image/png',
  });
  await page.locator('#submissions tbody a').first().click();
  await setTextSize(page, '200%');
  await expect(page.locator('main')).toContainText('synthetic@example.org');
  await layoutGate(page, 'submission detail at 320px / 200%', 'main');
  await expectNoAxeViolations(page);
  await page.locator('form[action="?/replay"] button').click();
  await expect(page.locator('[role=alert]')).toHaveCount(0);
  await page.goto(formPath);
  await setTextSize(page, '200%');
  await layoutGate(page, 'form administration at 320px / 200%', 'main');
  await expectNoAxeViolations(page);
  const screenshot = `.scratch/form-admin-${locale}.png`;
  await page.screenshot({ path: screenshot, fullPage: true });
  await test.info().attach('form-admin-320-200', { path: screenshot, contentType: 'image/png' });
  const editorEmail = `editor-${slug}@probe.test`;
  await withInvoker((invoker) =>
    invoker.run(useCases.inviteMember, principal, {
      email: editorEmail,
      capabilities: ['content:write'],
    })
  );
  await page.context().clearCookies();
  await login(page, formPath, editorEmail);
  await expect(page.locator('a[href$="/submissions"]')).toHaveCount(0);
  await page.goto(formPath + '/settings/notifications');
  await expect(page.locator('#form-notifications, #form-mail-preview')).toHaveCount(0);
  expect((await page.goto(formPath + '/submissions'))?.status()).toBe(403);
  await page.goto(`/admin/${slug}/forms`);
  await expect(page.locator('#form-inventory th')).toHaveCount(4);
  await asOwner((db) => closeTenantWork(db, [tenant.id]));
  return formId;
}

async function revealNavigation(page: Page) {
  if (test.info().project.use.javaScriptEnabled === false)
    await page.locator('[data-settings-navigation] > summary').press('Enter');
  else await expect(page.locator('[data-settings-navigation]')).toHaveCount(0);
}

async function exerciseFieldRows(page: Page, locale: string) {
  const section = page.locator('#form-fields');
  const original = section.locator('#form-field-onderwerp');
  await page.locator('#form-preview-language').selectOption('en');
  await page.locator('.builder-preview form[action="#public-form-preview"] button').click();
  await original.click();
  await expect(page.locator('#edit-field [name="label.en"]')).toHaveValue('Topic');
  await page.locator('#edit-field [name="label.en"]').fill('Draft topic');
  await page.locator('button[value="settings"]').press('Enter');
  await page.locator('#edit-field [name="decision"][value="stay"]').click();
  await expect(page.locator('#edit-field [name="label.en"]')).toHaveValue('Draft topic');
  await page.locator('[data-field-group="advanced"] > summary').click();
  await page.locator('button[value="settings"]').click();
  await page.locator('#edit-field [name="decision"][value="discard"]').click();
  await page.locator('#thankYou-en').fill('Your answer was received.');
  if (test.info().project.use.javaScriptEnabled !== false) {
    await page.locator('main a[aria-current="page"]').press('Enter');
    await page.locator('#settings-leave [data-save]').press('Enter');
  } else await page.locator('#confirmations button').click();
  await expect(page.locator('#confirmations article[lang="en"]')).toContainText(
    'Your answer was received.'
  );
  await revealNavigation(page);
  await page.locator('main a[href*="/settings/notifications"]').press('Enter');
  await revealNavigation(page);
  const back = page.locator('main a[href$="#edit-field"]');
  if (test.info().project.use.javaScriptEnabled !== false) {
    const subject = page.locator('#form-notifications [name="subject.en"]').first();
    await subject.fill('Draft mail');
    await back.press('Enter');
    await page.setViewportSize(NARROW);
    await setTextSize(page, '200%');
    await layoutGate(page, 'unsaved settings actions at 320px / 200%', '#settings-leave');
    await page
      .locator('#settings-leave')
      .screenshot({ path: test.info().outputPath('settings-leave-320-200.png') });
    await page.locator('#settings-leave [data-stay]').press('Enter');
    await expect(subject).toHaveValue('Draft mail');
    await back.press('Enter');
    await page.locator('#settings-leave [data-discard]').press('Enter');
  } else await back.press('Enter');
  await expect(page.locator('#edit-field [name="label.en"]')).toHaveValue('Topic');
  await expect(page.locator('#form-preview-language')).toHaveValue('en');
  await expect(page.locator('[data-field-group="advanced"]')).toHaveAttribute('open', '');
  await page.locator('#edit-field [value="close"]').click();
  await page.locator('#edit-field [name="decision"][value="discard"]').click();
  await expect(original).toBeFocused();
  const originalRow = original.locator('xpath=ancestor::li[1]');
  const more = originalRow.locator('.field-more > summary');
  await page.keyboard.press('Tab');
  await expect(more).toBeFocused();
  await more.press('Enter');
  await originalRow.locator('[name="step"][value="duplicate:onderwerp"]').click();
  const duplicateLink = section.locator('#form-field-onderwerp_2');
  const duplicate = duplicateLink.locator('xpath=ancestor::li[1]');
  await expect(duplicateLink).toContainText(locale === 'nl' ? 'veld 4 van 4' : 'field 4 of 4');

  await page.setViewportSize(NARROW);
  await setTextSize(page, '200%');
  const confirm = duplicate.locator('.ui-confirm');
  await duplicate.locator('.field-more > summary').click();
  await confirm.locator('summary').click();
  await layoutGate(page, 'form field actions at 320px / 200%', '#form-fields');
  for (const control of await duplicate
    .locator('.ui-actions .ui-button, .field-more > summary')
    .all()) {
    const box = await control.boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(44);
    expect(box?.height).toBeGreaterThanOrEqual(44);
    expect(await control.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  }
  await expectNoAxeViolations(page);
  await section.screenshot({ path: test.info().outputPath('form-field-actions-320-200.png') });
  await confirm.locator('button').click();
  await expect(duplicateLink).toHaveCount(0);

  const inventory = new URL(page.url());
  inventory.pathname = inventory.pathname.slice(0, inventory.pathname.lastIndexOf('/'));
  inventory.search = '';
  await page.goto(inventory.href);
  await setTextSize(page, '200%');
  await layoutGate(page, 'form inventory at 320px / 200%', 'main');
  await expectNoAxeViolations(page);
  await page.screenshot({
    path: test.info().outputPath('inventory-settings-320-200.png'),
    fullPage: true,
  });
  await expect(page.locator('#form-inventory thead th')).toHaveCount(4);
  await expect(page.locator('#form-inventory td.numeric').last()).toHaveText('0');
  const row = page.locator('#form-inventory tbody .row-action a').last();
  await expect(row).toHaveCSS('text-decoration-line', 'none');
  await expect(row.locator('.ui-icon')).toBeVisible();
  await row.focus();
  await page.keyboard.press('Tab');
  const settings = page.locator('#form-inventory tbody a[href*="/settings/"]').last();
  await expect(settings).toBeFocused();
  await settings.press('Enter');
  await setTextSize(page, '200%');
  await revealNavigation(page);
  await layoutGate(page, 'confirmation navigation at 320px / 200%', 'main');
  await expectNoAxeViolations(page);
  await page.screenshot({
    path: test.info().outputPath('confirmations-320-200.png'),
    fullPage: true,
  });
  await expect(page.locator('main [aria-current="page"]')).toHaveAttribute('href', /confirmations/);
  await page.locator('main a[href*="#form-"][href*="forms#"]').press('Enter');
  await expect(page).toHaveURL(/forms#form-/);
  await page.locator('#form-inventory tbody a:not([href*="/settings/"])').last().click();
  await setTextSize(page, '100%');
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => window.innerWidth)).toBe(width);
    await page.screenshot({ path: test.info().outputPath(`form-builder-${width}.png`) });
  }
}

async function configureMessages(page: Page) {
  const ids = [];
  for (const [id, subject, topic] of [
    ['question', 'Alpha', 'question'],
    ['other', 'Beta', 'other'],
  ]) {
    const template = page
      .locator('form[action^="?/mail"]')
      .filter({ has: page.locator('button[name="command"][value="template"]') })
      .filter({ has: page.locator('input[name="id"]:not([readonly])') });
    await page.locator('#form-mail-advanced > summary').click();
    await template.locator('..').locator('summary').first().click();
    await template.locator('[name="id"]').fill(id!);
    for (const lang of ['nl', 'en']) {
      await template.locator(`[name="subject.${lang}"]`).fill(subject!);
      await template.locator(`[name="text.${lang}"]`).fill('Hello {{field:onderwerp}}');
    }
    await template.locator('button').click();
    const action = page.locator('#mail-new');
    await action.locator('summary').first().click();
    await action.locator('[name="recipient"]').first().fill('team@example.org');
    await action.getByText(/^(Advanced|Geavanceerd)$/).click();
    await action.locator('[name="templateId"]').selectOption(id!);
    await action.locator('[name="when.mode"]').selectOption('atom');
    await action
      .locator('fieldset')
      .filter({ has: page.locator('[name="when.mode"]') })
      .locator('details > summary')
      .click();
    await action.locator('[name="when.0.field"]').selectOption('onderwerp');
    await action.locator('[name="when.0.value"]').fill(topic!);
    await action.locator('button[value="action"]').click();
    await expect(page.locator('[role="alert"]')).toHaveCount(0);
    const saved = page.locator('details[id^="mail-notification-"]').last();
    ids.push((await saved.getAttribute('id'))!.slice('mail-'.length));
  }
  return ids;
}
