// The form-admin task is kept beside its fixture, rather than expanding the access spec's copy.
import { test, expect, type Page } from '@playwright/test';
import { login } from '../login';
import { layoutGate, setTextSize, NARROW } from '../layout';
import { expectNoAxeViolations } from '../axe';
import { asOwner, withInvoker } from '../invoker';
import { selectType } from './builder';
import { writeBoth } from './panel';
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
  await creation.locator('[name="kind"][value="signup"]').check();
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
  // A newsletter form keeps its kind: another one has other fields and another consent.
  await expect(settings.locator('[name="kind"]')).toHaveCount(0);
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
  await selectType(page, locale, 'text');
  const field = page.locator('#edit-field');
  await writeBoth(field, 'label', 'Onderwerp', 'Topic');
  await field.locator('button[name="command"][value="field"]:visible').click();
  await exerciseFieldRows(page, locale);
  const formPath = new URL(page.url()).pathname;
  const feed = page
    .locator('details')
    .filter({ has: page.locator('form[action="?/feed"]') })
    .last();
  await feed.locator('summary').first().click();
  // A refused feed stands open again, under the notice that says why.
  await feed.locator('[name="id"]').fill('news');
  await feed.locator('[name="scope"]').fill('elsewhere');
  await feed.locator('[name="command"][value="feed"]').click();
  await expect(page.getByRole('alert')).toBeVisible();
  await feed.locator('[name="id"]').fill('news');
  await feed.locator('[name="command"][value="feed"]').click();
  await expect(page.locator('#feeds summary').first()).toContainText('news');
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
  await expect(page.locator('#form-inventory thead th')).toHaveCount(4);
  await asOwner((db) => closeTenantWork(db, [tenant.id]));
  return formId;
}

async function exerciseFieldRows(page: Page, locale: string) {
  const section = page.locator('#form-fields');
  const original = section.locator('#form-field-onderwerp');
  const english = page.locator('.builder-preview button[value$="en"]');
  await english.click();
  await expect(english).toHaveAttribute('aria-pressed', 'true');
  await original.click();
  await expect(page.locator('#edit-field [name="label.en"]')).toHaveValue('Topic');
  await page.locator('#edit-field [name="label.en"]').fill('Draft topic');
  await page.locator('button[value="settings"]').press('Enter');
  await page.locator('#edit-field [name="decision"][value="stay"]').click();
  await expect(page.locator('#edit-field [name="label.en"]')).toHaveValue('Draft topic');
  await page.locator('[data-field-group="advanced"] > summary').click();
  await page.locator('button[value="settings"]').click();
  await page.locator('#edit-field [name="decision"][value="discard"]').click();
  const nav = page.locator('main .ui-subnav');
  const decision = page.locator('#settings-leave');
  const thanks = page.locator('#thankYou-en');
  const confirmPath = page.url();
  const notifications = nav.locator('button[value="notifications"]');
  await thanks.fill('Your answer was received.');
  await notifications.press('Enter');
  await expect(decision.getByRole('heading')).toHaveText(
    locale === 'nl' ? 'Niet opgeslagen' : 'Unsaved changes'
  );
  await decision.locator('[value="stay"]').press('Enter');
  await expect(thanks).toHaveValue('Your answer was received.');
  await notifications.press('Enter');
  await decision.locator('[value="save"]').press('Enter');
  await expect(page).toHaveURL(/\/settings\/notifications/);

  await page.locator('a[href*="editMail=confirmation"]').click();
  const mailText = page.locator('#confirmation-text-en');
  const customConfirmation = page.locator('#opt-in-copy');
  await customConfirmation.check();
  await mailText.fill('Saved confirmation copy');
  await nav.locator('button[value="confirmations"]').press('Enter');
  await decision.locator('[value="save"]').press('Enter');
  await expect(thanks).toHaveValue('Your answer was received.');
  await notifications.press('Enter');
  await page.locator('a[href*="editMail=confirmation"]').click();
  await expect(mailText).toHaveValue('Saved confirmation copy');
  await mailText.fill('Draft mail');
  const back = nav.locator('button[value="fields"]');
  await back.press('Enter');
  await page.setViewportSize(NARROW);
  await setTextSize(page, '200%');
  await layoutGate(page, 'unsaved settings actions at 320px / 200%', '#settings-leave');
  for (const button of await decision.getByRole('button').all()) {
    const box = await button.boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(44);
    expect(box?.height).toBeGreaterThanOrEqual(44);
    expect(await button.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  }
  await expectNoAxeViolations(page);
  await decision.screenshot({ path: test.info().outputPath('settings-leave-320-200.png') });
  await decision.locator('[value="stay"]').press('Enter');
  await expect(mailText).toHaveValue('Draft mail');

  // Change the mail version in another tab without disturbing this tab's original version.
  const secondTab = await page.context().newPage();
  const noticePath = new URL(page.url());
  noticePath.searchParams.delete('editMail');
  await secondTab.goto(noticePath.toString());
  await secondTab.locator('a[href*="editMail=delivery"]').click();
  await secondTab.locator('#mail-enabled').check();
  await secondTab.locator('#settings-editor button[type="submit"]').click();
  await expect(secondTab).toHaveURL(/\/settings\/notifications(?!.*editMail)/);
  await secondTab.close();
  await back.press('Enter');
  const refused = page.waitForResponse(
    (response) => response.request().method() === 'POST' && response.url().includes('?/settings')
  );
  await decision.locator('[value="save"]').press('Enter');
  expect((await refused).status()).toBe(409);
  await expect(mailText).toHaveValue('Draft mail');
  await decision.locator('[value="discard"]').press('Enter');
  await expect(page.locator('#edit-field [name="label.en"]')).toHaveValue('Topic');
  await expect(page.locator('#edit-field [name="currentPreview"][value="en"]')).toBeChecked();
  await expect(page.locator('[data-field-group="advanced"]')).toHaveAttribute('open', '');
  const returnPath = page.url();
  await page.goto(confirmPath);
  await expect(thanks).toHaveValue('Your answer was received.');
  const noticeUrl = new URL(confirmPath);
  noticeUrl.pathname = noticeUrl.pathname.replace('/confirmations', '/notifications');
  noticeUrl.searchParams.set('editMail', 'confirmation');
  await page.goto(noticeUrl.toString());
  await expect(mailText).toHaveValue('Saved confirmation copy');
  await page.goto(returnPath);

  await page.locator('#edit-field [value="close"]').click();
  await expect(original).toBeFocused();
  // On a wide screen the actions of a row wait for the pointer or the keyboard. A question opens
  // under them, and neither of them moves away from the pointer.
  await page.setViewportSize({ width: 1280, height: 900 });
  const actions = original.locator('xpath=ancestor::li[1]').locator('.ui-row-actions');
  const copy = actions.locator('[name="step"][value="duplicate:onderwerp"]');
  const remove = actions.locator('summary');
  await page.mouse.move(0, 0);
  await expect(actions).toHaveCSS('opacity', '0');
  await page.keyboard.press('Tab');
  await expect(copy).toBeFocused();
  await expect(actions).toHaveCSS('opacity', '1');
  const places = async () => [(await copy.boundingBox())!, (await remove.boundingBox())!];
  const before = await places();
  await remove.click();
  await expect(actions.locator('.ui-confirm-body')).toBeVisible();
  for (const [i, box] of (await places()).entries()) {
    expect(Math.abs(box.x - before[i]!.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(box.y - before[i]!.y)).toBeLessThanOrEqual(box.height / 2);
  }
  await layoutGate(page, 'question in a field row', '#form-fields');
  await remove.click();
  await copy.press('Enter');
  const duplicateLink = section.locator('#form-field-onderwerp_2');
  const duplicate = duplicateLink.locator('xpath=ancestor::li[1]');
  await expect(duplicateLink).toContainText(locale === 'nl' ? 'veld 4 van 4' : 'field 4 of 4');

  await page.setViewportSize(NARROW);
  await setTextSize(page, '200%');
  const confirm = duplicate.locator('.ui-confirm');
  await expect(duplicate.locator('.ui-row-actions')).toHaveCSS('opacity', '1');
  await confirm.locator('summary').click();
  await layoutGate(page, 'form field actions at 320px / 200%', '#form-fields');
  for (const control of await duplicate.locator('.ui-row-actions .ui-button').all()) {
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
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(inventory.href);
  const title = page.locator('#form-inventory tbody .row-action a').last();
  const settings = page.locator('#form-inventory tbody a[href*="/settings/"]').last();
  const titleBox = (await title.boundingBox())!;
  const settingsBox = (await settings.boundingBox())!;
  expect(settingsBox.x).toBeGreaterThan(titleBox.x);
  expect(settingsBox.y).toBeLessThan(titleBox.y + titleBox.height);
  expect(titleBox.y).toBeLessThan(settingsBox.y + settingsBox.height);
  await page.locator('#form-inventory').screenshot({
    path: test.info().outputPath(`inventory-settings-${locale}-desktop.png`),
  });
  await page.setViewportSize(NARROW);
  await setTextSize(page, '200%');
  await layoutGate(page, 'form inventory at 320px / 200%', 'main');
  await expectNoAxeViolations(page);
  await page.screenshot({
    path: test.info().outputPath('inventory-settings-320-200.png'),
    fullPage: true,
  });
  await expect(page.locator('#form-inventory thead th')).toHaveCount(5);
  await expect(page.locator('#form-inventory td.numeric').last()).toHaveText('0');
  await expect(title).toHaveCSS('text-decoration-line', 'none');
  await expect(title.locator('.ui-icon')).toBeVisible();
  await title.focus();
  await page.keyboard.press('Tab');
  await expect(settings).toBeFocused();
  await expect(settings).toHaveCSS('text-decoration-line', 'none');
  await expect(settings.locator('svg use')).toHaveAttribute('href', '#icon-settings');
  await expect(settings).toHaveAccessibleName(
    locale === 'nl' ? /^Instellingen voor .+/ : /^Settings for .+/
  );
  await settings.press('Enter');
  await setTextSize(page, '200%');
  const returnToInventory = page.locator('main .ui-subnav button[value="inventory"]');
  await expect(returnToInventory).toHaveCSS('text-decoration-line', 'none');
  expect(
    await returnToInventory.evaluate((item) => getComputedStyle(item, '::after').content)
  ).toBe('""');
  await returnToInventory.focus();
  await expect(returnToInventory).toBeFocused();
  await layoutGate(page, 'confirmation navigation at 320px / 200%', 'main');
  await expectNoAxeViolations(page);
  await page.screenshot({
    path: test.info().outputPath('confirmations-320-200.png'),
    fullPage: true,
  });
  await expect(page.locator('main [aria-current="page"]')).toHaveText(
    locale === 'nl' ? 'Bevestigingen' : 'Confirmations'
  );
  await returnToInventory.press('Enter');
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
  const ids: string[] = [];
  for (const [id, subject, topic] of [
    ['question', 'Alpha', 'question'],
    ['other', 'Beta', 'other'],
  ]) {
    const template = page.locator('#settings-editor');
    await page.locator('#form-mail-templates > summary').click();
    await page.locator('a[href*="editMail=template%3A#"]').click();
    await template.locator('[name="id"]').fill(id!);
    for (const lang of ['nl', 'en']) {
      await template.locator(`[name="subject.${lang}"]`).fill(subject!);
      await template.locator(`[name="text.${lang}"]`).fill('Hello {{field:onderwerp}}');
    }
    await template.locator('button').click();
    await page.locator('#mail-new a').click();
    const action = page.locator('#settings-editor');
    await action.locator('[name="recipient"]').first().fill('team@example.org');
    await action.locator('[name="templateId"]').selectOption(id!);
    await action.locator('details:has([name="when.mode"]) > summary').click();
    await action.locator('[name="when.mode"]').selectOption('atom');
    await action.locator('[name="when.0.field"]').selectOption('onderwerp');
    await action.locator('[name="when.0.value"]').fill(topic!);
    await action.locator('button:not([name]):not([formaction])[type="submit"]').click();
    await expect(page).toHaveURL(/\/notifications\/notification-[a-f0-9-]+\?(.*&)?saved=1/);
    await expect(page.locator('[role="alert"]')).toHaveCount(0);
    // What the template gives stands in grey where the notification has no words of its own.
    await expect(action.locator('[name="subject.nl"]')).toHaveAttribute('placeholder', subject!);
    ids.push(new URL(page.url()).pathname.split('/').pop()!);
    await page.locator('button[name="leave"][value="notifications"]').click();
    await expect(page.locator(`#mail-${ids.at(-1)}`)).toBeInViewport();
  }
  return ids;
}
