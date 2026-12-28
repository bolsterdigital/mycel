// An operator builds, places and publishes a form through native posts, then finds a visitor's
// real submission through the administration UI.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { closeTenantWork, testTenant } from '@mycel/db/testing';
import { systemPrincipal, useCases } from '@mycel/core';
import { expectNoAxeViolations } from '../axe';
import { editorReady, reloadsEditor } from '../editor';
import { openPublication } from '../publication';
import { pastMinimumFillTime } from '../form';
import { asOwner, withInvoker } from '../invoker';
import { layoutGate, NARROW, setTextSize } from '../layout';
import { forwarded, login } from '../login';
import { authorMail, expectMailDelivery, mailFixture } from './mail';

async function formFixture(page: Page, locale: string, kind: 'contact' | 'other' = 'contact') {
  const slug = `form-builder-${crypto.randomUUID().slice(0, 12)}`;
  const email = `${slug}@probe.test`;
  const tenant = await asOwner((db) =>
    testTenant(db, slug, {
      locales: ['nl', 'en'],
      platformDomain: process.env['PLATFORM_DOMAIN']!,
    })
  );
  const principal = systemPrincipal(tenant.id, 'form-builder-e2e');
  await withInvoker((invoker) =>
    invoker.run(useCases.inviteMember, principal, { email, capabilities: ['tenant:admin'] })
  );

  const inventory = `/admin/${slug}/forms`;
  await login(page, inventory, email, { 'accept-language': locale });
  const create = page.locator('form[action="?/create"]');
  await create.locator('[name="name"]').fill('Contact');
  await expect(create.locator('[name="kind"][value="contact"]')).toBeChecked();
  if (kind === 'other') await chooseOther(page, create, locale);
  await create.locator('button').click();
  await expect(page).toHaveURL(/\/forms\/[a-f0-9-]+$/);
  const adminPath = new URL(page.url()).pathname;
  const formId = adminPath.split('/').pop()!;
  const editor = page.locator('#edit-field');
  const label = async (nl: string, en: string) => {
    await editor.locator('[name="label.nl"]').fill(nl);
    await editor.locator('[name="label.en"]').fill(en);
  };
  const save = async () => {
    await editor.locator('button[name="command"][value="field"]:visible').click();
    await expect(page.locator('[role="alert"]')).toHaveCount(0);
    await page.goto(adminPath);
  };

  await selectType(page, locale, 'text');
  await expect(editor.locator('[name="name"], [name="id"], [name="min"]')).toHaveCount(0);
  await label('Naam', 'Name');
  await editor.locator('[name="maxLength"]').fill('80');
  await save();

  return { slug, email, tenant, principal, adminPath, formId, editor, label, save };
}

/** The kinds as an operator meets them: a name and a line about each, the whole label a target,
 *  the arrow keys through all of them in order, and room for it at 320 CSS px and 200% text. */
async function chooseOther(page: Page, create: Locator, locale: string) {
  const names =
    locale === 'nl'
      ? [
          'Contact',
          'Nieuwsbriefaanmelding',
          'Petitie',
          'Aanmelding (evenement, training)',
          'Donatie',
          'Ander formulier',
        ]
      : [
          'Contact',
          'Newsletter signup',
          'Petition',
          'Registration (event, training)',
          'Donation',
          'Other form',
        ];
  const kinds = create.getByRole('radio');
  const about = create.locator('.ui-choice .ui-hint');
  await expect(create.locator('.ui-choice-about > :first-child')).toHaveText(names);
  await expect(about).toHaveText(names.map(() => /^\S.+\.$/));
  await about.nth(2).click();
  await expect(kinds.nth(2)).toBeChecked();
  await about.first().click();
  await kinds.first().focus();
  for (let i = 1; i < names.length; i++) {
    await page.keyboard.press('ArrowDown');
    await expect(kinds.nth(i)).toBeFocused();
    await expect(kinds.nth(i)).toBeChecked();
    await expect(kinds.nth(i)).not.toHaveCSS('outline-style', 'none');
    await expect(kinds.nth(i - 1)).toHaveCSS('outline-style', 'none');
  }
  const viewport = page.viewportSize()!;
  await page.setViewportSize(NARROW);
  await setTextSize(page, '200%');
  await layoutGate(page, 'kinds of a new form at 320px / 200%', '#new-form');
  await expectNoAxeViolations(page);
  await page
    .locator('#new-form')
    .screenshot({ path: test.info().outputPath(`form-kinds-${locale}-320-200.png`) });
  await setTextSize(page, '100%');
  await page.setViewportSize(viewport);
  await expect(kinds.last()).toBeChecked();
}

export async function recoverField(page: Page, locale: string) {
  const { tenant, principal, formId, adminPath, editor, label, save } = await formFixture(
    page,
    locale
  );
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.locator('#form-add-field').press('Enter');
  const picker = page.locator('#field-type-picker');
  const tile = page.locator('a[href^="?newField=text&"]');
  await expect(tile).toHaveCSS('text-decoration-line', 'none');
  const columns = () =>
    picker.evaluate((grid) => getComputedStyle(grid).gridTemplateColumns.split(' ').length);
  expect(await columns()).toBeGreaterThanOrEqual(3);
  await picker.screenshot({ path: test.info().outputPath(`field-types-${locale}-desktop.png`) });
  await page.setViewportSize(NARROW);
  await setTextSize(page, '200%');
  expect(await columns()).toBe(1);
  await layoutGate(page, 'field type tiles at 320px / 200%', '#field-type-picker');
  await expectNoAxeViolations(page);
  await picker.screenshot({ path: test.info().outputPath(`field-types-${locale}-320-200.png`) });
  await expect(tile.locator('svg use')).toHaveAttribute('href', '#icon-type');
  await page.keyboard.press('Tab');
  await expect(tile).toBeFocused();
  await tile.press('Enter');
  await label('Onderwerp', 'Subject');
  await save();
  await page.locator('a[href^="?field=naam&"]').click();
  const help = (lang: string) => editor.locator(`[name="help.${lang}"]`);
  const version = editor.locator('[name="version"]');
  const original = await version.inputValue();
  const limit = editor.locator('[name="maxLength"]');
  const switchField = page.locator('button[value="field:email"]');
  const decision = (value: string) => editor.locator(`[name="decision"][value="${value}"]`);
  await editor.locator('#help-mode-nl-own').check();
  await editor.locator('#help-mode-en-own').check();
  await help('nl').fill('Je volledige naam');
  await help('en').fill('Use your full name');
  await limit.fill('-1');
  await limit.press('Enter');
  const summary = page.locator('#field-response');
  await expect(summary.locator('a[href="#edit-maxLength"]')).toHaveCSS(
    'text-decoration-line',
    'underline'
  );
  await expect(summary).toBeFocused();
  await expect(limit).toHaveAttribute('aria-invalid', 'true');
  await summary.locator('a').press('Enter');
  await expect(limit).toBeFocused();
  if (test.info().project.name === 'a11y') {
    expect(
      await page.evaluate(() =>
        window.dispatchEvent(new Event('beforeunload', { cancelable: true }))
      )
    ).toBe(false);
  }
  await expect(version).toHaveValue(original);
  await expect(limit).toHaveValue('-1');
  await expect(help('nl')).toHaveValue('Je volledige naam');
  await expect(help('en')).toHaveValue('Use your full name');
  await switchField.click();
  await expect(help('en')).toHaveValue('Use your full name');
  await page.setViewportSize(NARROW);
  await setTextSize(page, '200%');
  await layoutGate(page, 'unsaved field actions at 320px / 200%', 'main');
  await expectNoAxeViolations(page);
  await summary.screenshot({ path: test.info().outputPath(`field-draft-${locale}-320-200.png`) });
  await page
    .locator('main')
    .screenshot({ path: test.info().outputPath(`field-editor-${locale}-320-200.png`) });
  await decision('stay').press('Enter');
  await expect(editor.locator(`[name="label.${locale}"]`)).toBeFocused();
  await expect(limit).toHaveValue('-1');
  await page.locator('[name="previewLocale"]').selectOption('en');
  await page.locator('button[value="preview"]').click();
  await decision('save').click();
  await expect(summary.locator('[role="alert"]')).toBeVisible();
  await expect(help('en')).toHaveValue('Use your full name');
  await expect(page.locator('[name="previewLocale"]')).toHaveValue('en');
  await limit.fill('80');
  await switchField.click();
  await decision('save').click();
  await expect(editor.locator('[name="fieldId"]')).toHaveValue('email');
  await page.goto(adminPath + '?field=naam');
  await expect(help('nl')).toHaveValue('Je volledige naam');
  await expect(help('en')).toHaveValue('Use your full name');
  await expect(limit).toHaveValue('80');
  const base = await version.inputValue();
  const other = await page.context().newPage();
  await other.goto(page.url());
  await other.locator('[name="maxLength"]').fill('81');
  await other.locator('#field-editor button[value="field"]:visible').click();
  await expect(other.locator('#field-editor')).toHaveCount(0);
  await other.close();
  await help('en').fill('Local draft');
  await limit.press('Enter');
  await expect(summary.locator('[role="alert"]')).toBeVisible();
  await expect(version).toHaveValue(base);
  await expect(help('en')).toHaveValue('Local draft');
  await page.getByText(locale === 'nl' ? 'Veld toevoegen' : 'Add field', { exact: true }).click();
  await page.locator('button[value="new:text"]').click();
  await decision('stay').click();
  await expect(help('en')).toHaveValue('Local draft');
  await editor.locator('[value="close"]').click();
  await decision('discard').click();
  await page.locator('a[href^="?field=naam&"]').click();
  await expect(limit).toHaveValue('81');
  await expect(help('en')).toHaveValue('Use your full name');
  const removedVersion = await version.inputValue();
  await help('en').fill('Draft from the removed field');
  const dependent = await page.context().newPage();
  await dependent.goto(adminPath + '?field=onderwerp');
  const mode = dependent.locator('#edit-active-mode');
  const target = dependent.locator('#edit-active-0-field');
  const operator = dependent.locator('#edit-active-0-op');
  await mode.locator('xpath=ancestor::details[1]/summary').click();
  await mode.selectOption('atom');
  await target.locator('xpath=ancestor::details[1]/summary').click();
  await target.selectOption('naam');
  await operator.selectOption('present');
  const removing = await page.context().newPage();
  await removing.goto(adminPath);
  const remove = removing.locator('button[name="step"][value="remove:naam"]');
  await remove.locator('xpath=ancestor::details').locator('summary').click();
  await remove.click();
  await expect(removing.locator('a[href^="?field=naam&"]')).toHaveCount(0);
  await removing.close();
  // Retry the unchanged draft, then explicitly replace the missing reference.
  for (const expected of ['naam', 'naam', 'email']) {
    if (expected === 'email') await target.selectOption(expected);
    const conflict = dependent.waitForResponse(
      (response) => response.request().method() === 'POST' && response.url().includes('?/field')
    );
    await dependent.locator('#field-editor button[value="field"]:visible').click();
    expect((await conflict).status()).toBe(409);
    await expect(mode).toHaveValue('atom');
    await expect(operator).toHaveValue('present');
    await expect(target).toHaveValue(expected);
    if (expected === 'naam') {
      await expect(target.locator('option:checked')).toHaveText(
        locale === 'nl' ? 'Veld niet beschikbaar (naam)' : 'Field unavailable (naam)'
      );
    }
  }
  await dependent.close();
  const refused = page.waitForResponse(
    (response) => response.request().method() === 'POST' && response.url().includes('?/field')
  );
  await limit.press('Enter');
  expect((await refused).status()).toBe(409);
  await expect(summary.locator('[role="alert"]')).toBeVisible();
  await expect(help('en')).toHaveValue('Draft from the removed field');
  await expect(help('nl')).toHaveValue('Je volledige naam');
  await expect(limit).toHaveValue('81');
  await expect(editor.locator('[name="fieldId"]')).toHaveValue('naam');
  await expect(version).toHaveValue(removedVersion);
  await expect(summary).toBeFocused();
  await expect(help('en')).toHaveAttribute('readonly');
  await limit.press('Enter');
  await expect(help('en')).toHaveValue('Draft from the removed field');
  await setTextSize(page, '200%');
  await layoutGate(page, 'removed field draft at 320px / 200%', 'main');
  await expectNoAxeViolations(page);
  await page
    .locator('main')
    .screenshot({ path: test.info().outputPath(`field-removed-${locale}-320-200.png`) });
  await decision('discard').press('Enter');
  await expect(editor).toHaveCount(0);
  await expect(page.locator('a[href^="?field=naam&"]')).toHaveCount(0);
  const { form } = await withInvoker((invoker) =>
    invoker.run(useCases.getFormForAuthoring, principal, { id: formId })
  );
  expect(form.fields.some((field) => field.name === 'naam')).toBe(false);
  const subject = form.fields.find((field) => field.name === 'onderwerp');
  expect(subject).toBeDefined();
  expect(subject?.activeWhen).toBeUndefined();
  await asOwner((db) => closeTenantWork(db, [tenant.id]));
}

export async function buildAndSubmit(page: Page, locale: string) {
  const { slug, email, tenant, principal, adminPath, formId, editor, label, save } =
    await formFixture(page, locale, 'other');
  await selectType(page, locale, 'choice');
  await label('Onderwerp', 'Subject');
  const onChoice = editor.locator('[name="optionStep"][value="add"]');
  for (const [index, [nl, en]] of [
    ['Vraag', 'Question'],
    ['Waarneming', 'Sighting'],
    ['Anders', 'Other'],
  ].entries()) {
    if (index) {
      await onChoice.click();
      await expect(editor.locator('[name="label.en"]')).toHaveValue('Subject');
    }
    await editor.locator(`[name="option.${index}.nl"]`).fill(nl!);
    await editor.locator(`[name="option.${index}.en"]`).fill(en!);
  }
  await editor.locator('[name="optionStep"][value="up:2"]').click();
  await page.locator('button[value="field:email"]').click();
  await editor.locator('[name="decision"][value="stay"]').click();
  await expect(editor.locator('[name="option.1.en"]')).toHaveValue('Other');
  await page.setViewportSize(NARROW);
  await setTextSize(page, '200%');
  await layoutGate(page, 'form option actions at 320px / 200%', '#form-fields');
  for (const control of await editor.locator('button[name="optionStep"]').all()) {
    const box = await control.boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(44);
    expect(box?.height).toBeGreaterThanOrEqual(44);
    expect(await control.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  }
  await expectNoAxeViolations(page);
  await editor
    .locator('ol > li')
    .nth(1)
    .screenshot({
      path: test.info().outputPath(`form-choice-${locale}-320-200.png`),
    });
  await save();
  await page.locator('a[href^="?field=onderwerp&"]').click();
  await setTextSize(page, '200%');
  await layoutGate(page, 'saved choice field at 320px / 200%', '#form-fields');
  await expectNoAxeViolations(page);
  await page.goto(adminPath);

  await selectType(page, locale, 'textarea');
  await label('Wat zag je?', 'What did you see?');
  await editor.getByText(locale === 'nl' ? 'Voorwaarden' : 'Conditions', { exact: true }).click();
  const active = editor
    .locator('fieldset')
    .filter({ has: page.locator('[name="active.mode"]') })
    .first();
  await active.locator('[name="active.mode"]').selectOption('atom');
  await active.locator('details > summary').click();
  await active
    .locator('[name="active.0.field"]')
    .selectOption({ label: locale === 'nl' ? 'Onderwerp' : 'Subject' });
  await active
    .locator('[name="active.0.optionValue"]')
    .selectOption({ label: locale === 'nl' ? 'Waarneming' : 'Sighting' });
  await save();

  await reorderFields(page, locale, adminPath);
  await page.locator('[name="previewLocale"]').selectOption(locale);
  await page.locator('form:has([name="previewLocale"]) button').click();
  const rendered = page.locator('.builder-preview .signup');
  await expect(rendered.locator('textarea[name="wat_zag_je"]')).toBeDisabled();
  await expect(rendered.locator('button[type="submit"]')).toBeDisabled();
  await expect(rendered.locator('select[name="onderwerp"] option')).toHaveText(
    locale === 'nl' ? ['', 'Vraag', 'Anders', 'Waarneming'] : ['', 'Question', 'Other', 'Sighting']
  );
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await setTextSize(page, '100%');
    await page.locator('#form-fields').screenshot({
      path: test.info().outputPath(`builder-preview-${locale}-${width}.png`),
    });
  }

  // Ticked by the visitor below, and still nobody is on a list: this kind signs no one up.
  await page.goto(adminPath);
  await selectType(page, locale, 'consent');
  await label('Houd me op de hoogte', 'Keep me posted');
  await save();

  const fixture = mailFixture(slug);
  await page.goto(adminPath);
  await page.goto(adminPath + '/settings/notifications');
  await authorMail(page, locale, fixture, email);
  await page.setViewportSize({ width: 1280, height: 900 });
  await publishFormPage(page, slug, formId, locale);
  const visitor = await page.context().newPage();
  await visitor.setExtraHTTPHeaders(forwarded());
  await visitor.goto(`/${slug}/contact`);
  const publicForm = visitor.locator('main .signup');
  await publicForm.locator('[name="email"]').fill(fixture.matched);
  await publicForm.getByLabel('Naam').fill('Ada');
  await publicForm.getByLabel('Onderwerp').selectOption({ label: 'Waarneming' });
  await publicForm.getByLabel('Wat zag je?').fill('Een otter in de stad');
  await publicForm.getByLabel('Houd me op de hoogte').check();
  await pastMinimumFillTime(visitor);
  await publicForm.locator('button[type="submit"]').click();
  await expect(visitor).toHaveURL(/\/thanks(?:\?|$)/);
  await visitor.goto(`/${slug}/contact`);
  await publicForm.locator('[name="email"]').fill(fixture.unmatched);
  await publicForm.getByLabel('Naam').fill('Bob');
  await publicForm.getByLabel('Onderwerp').selectOption({ label: 'Vraag' });
  await pastMinimumFillTime(visitor);
  await publicForm.locator('button[type="submit"]').click();
  await expect(visitor).toHaveURL(/\/thanks(?:\?|$)/);
  await visitor.close();
  await expectMailDelivery(principal, formId, fixture);

  await page.goto(`${adminPath}/submissions`);
  await page
    .locator('#submissions tbody tr')
    .filter({ hasText: fixture.matched })
    .locator('a')
    .click();
  await expect(page.locator('main')).toContainText('Een otter in de stad');
  await page.goto(`/admin/${slug}/forms`);
  await expect(page.locator(`#form-${formId}`)).toContainText(
    locale === 'nl' ? 'Ander formulier' : 'Other form'
  );
  // The worker has handled both submissions, since their mail went out.
  const { total } = await withInvoker((invoker) =>
    invoker.run(useCases.listSupporters, principal, {})
  );
  expect(total).toBe(0);
  await asOwner((db) => closeTenantWork(db, [tenant.id]));
}

async function reorderFields(page: Page, locale: string, adminPath: string) {
  const nl = locale === 'nl';
  const name = page.locator('#form-field-naam');
  const section = page.locator('#form-fields');
  await page.setViewportSize(NARROW);
  await setTextSize(page, '200%');
  await layoutGate(page, 'field navigation at 320px / 200%', '#form-fields');
  const fullRow = await name.boundingBox();
  expect(fullRow?.height).toBeGreaterThanOrEqual(44);
  expect(fullRow?.width).toBeGreaterThanOrEqual(44);
  await expect(name.locator('svg use')).toHaveAttribute('href', '#icon-chevron-right');
  expect(
    await name.evaluate((link) => {
      for (let element: Element | null = link; element; element = element.parentElement) {
        if (getComputedStyle(element).textDecorationLine.includes('underline')) return true;
      }
      return false;
    })
  ).toBe(false);
  await expect(page.locator('main > p a[href$="/submissions"]')).toHaveCSS(
    'text-decoration-line',
    'underline'
  );
  const touch = await page
    .context()
    .browser()!
    .newContext({
      hasTouch: true,
      extraHTTPHeaders: forwarded(),
      javaScriptEnabled: false,
      storageState: await page.context().storageState(),
      viewport: NARROW,
      locale,
    });
  try {
    const phone = await touch.newPage();
    await phone.goto(page.url());
    await phone.locator('#form-field-naam').tap();
    await expect(phone.locator('#edit-field [name="fieldId"]')).toHaveValue('naam');
  } finally {
    await touch.close();
  }
  const email = page.locator('#form-field-email');
  await expect(email.locator('xpath=ancestor::li[1]').locator('details')).toHaveCount(0);
  await email.focus();
  await page.keyboard.press('Tab');
  await expect(name).toBeFocused();
  await expect(name).toHaveCSS('outline-style', 'solid');
  await page.keyboard.press('Enter');
  await expect(page.locator(`#edit-field [name="label.${locale}"]`)).toBeFocused();
  await expect(
    page.locator('#edit-field').locator('xpath=ancestor::li[1]').locator('.form-field-row')
  ).toHaveCount(0);
  await page.locator('#edit-field [value="close"]').press('Enter');
  await page.locator('#edit-field [value="discard"]').press('Enter');
  await expect(name).toBeFocused();
  await page.locator('#form-reorder').press('Enter');
  await expect(page.locator('#form-reorder-done')).toBeFocused();

  const dependent = page.locator('#form-field-wat_zag_je-up');
  await expect(dependent).toBeDisabled();
  await dependent.hover();
  await expect(dependent).toHaveCSS('cursor', 'not-allowed');
  await expect(dependent).toHaveCSS('text-decoration-line', 'none');
  await expect(page.locator('#form-field-wat_zag_je-up-reason')).toHaveText(
    nl
      ? 'Omhoog kan niet: Wat zag je? hangt af van Onderwerp en moet erna blijven staan.'
      : 'Move up unavailable: What did you see? depends on Subject and must stay after it.'
  );
  const down = page.locator('#form-field-email-down');
  const up = page.locator('#form-field-email-up');
  const stale = await page.context().newPage();
  await stale.goto(page.url());
  await page.setViewportSize(NARROW);
  await setTextSize(page, '200%');
  await layoutGate(page, 'form ordering at 320px / 200%', '#form-fields');
  await expectNoAxeViolations(page);
  await section.screenshot({ path: test.info().outputPath(`form-ordering-${locale}-320-200.png`) });
  for (const position of [2, 3, 4]) {
    await down.press('Enter');
    await expect(section.getByRole('status')).toContainText(
      nl ? `veld ${position} van 4` : `field ${position} of 4`
    );
    await expect(position === 4 ? up : down).toBeFocused();
  }
  await expect(down).toBeDisabled();
  await stale.locator('#form-field-email-down').click();
  await expect(stale.locator('#form-reorder-status [role="alert"]')).toBeVisible();
  await expect(stale.locator('#form-reorder-status')).toBeFocused();
  await expect(stale.locator('#form-field-email-down')).toBeDisabled();
  await stale.close();
  await page.reload();
  await expect(down).toBeDisabled();
  await page.locator('#form-reorder-done').press('Enter');
  await expect(page.locator('#form-reorder')).toBeFocused();
  await expect(page.locator('button[name="step"][value^="up:"]')).toHaveCount(0);
  await expect(page.locator('#form-field-wat_zag_je')).toContainText(
    nl ? 'Onderwerp Gelijk aan Waarneming' : 'Subject Equals Sighting'
  );
  await page.goto(adminPath);
}

async function selectType(page: Page, locale: string, type: string) {
  await page.getByText(locale === 'nl' ? 'Veld toevoegen' : 'Add field', { exact: true }).click();
  await page.locator(`a[href^="?newField=${type}&"]`).click();
}

async function publishFormPage(page: Page, site: string, formId: string, locale: string) {
  const nl = locale === 'nl';
  await page.goto(`/admin/${site}/content/new?type=page`);
  await page.locator('[name="title.nl"]').fill('Contact');
  await page.locator('[name="slug"]').fill('contact');
  await page.getByRole('button', { name: nl ? 'Concept maken' : 'Create draft' }).click();
  await expect(page).toHaveURL(new RegExp(`/admin/${site}/content/[a-f0-9-]+$`));
  await editorReady(page);
  await page.locator('[data-block-picker] button[data-block-type="form"]').last().click();
  const fresh = page.locator('#block-new');
  await fresh
    .getByRole('combobox', { name: nl ? 'Formulier' : 'Form', exact: true })
    .selectOption(formId);
  await reloadsEditor(page, () =>
    fresh.getByRole('button', { name: nl ? 'Toevoegen en opslaan' : 'Add and save' }).click()
  );
  await expect(fresh).toHaveCount(0);
  await openPublication(page);
  await page
    .locator('#publication-nl')
    .getByRole('button', {
      name: nl ? 'Publiceren' : 'Publish',
      exact: true,
    })
    .click();
}

// Exercise the stored definition through both projections, including a real two-language page.
export async function localizedHelp(page: Page, locale: string) {
  const { slug, tenant, principal, adminPath, formId, editor, label, save } = await formFixture(
    page,
    locale
  );
  await selectType(page, locale, 'url');
  await label('Foto', 'Photo');
  const nl = editor.locator('[name="help.nl"]');
  const en = editor.locator('[name="help.en"]');
  const inherit = editor.locator('#help-mode-en-inherit');
  const none = editor.locator('#help-mode-en-none');
  await expect(nl).toHaveValue('');
  await expect(inherit).toBeChecked();
  await inherit.press('ArrowDown');
  await expect(editor.locator('#help-mode-en-own')).toBeFocused();
  await en.fill('Original');
  const apply = editor.locator('[name="applyHelp"][value="nl"]');
  await apply.hover();
  await expect(apply).toHaveCSS('text-decoration-line', 'underline');
  await page.mouse.down();
  await expect(apply).toHaveCSS('translate', '0px 1px');
  await page.mouse.up();
  const source = 'Plak de link naar je foto of video.';
  await expect(nl).toHaveValue(source);
  await expect(en).toHaveValue('Original');
  await editor.locator('[name="applyHelp"][value="en"]').press('Enter');
  await expect(en).toHaveValue('Paste the link to your photo or video.');
  await page.setViewportSize(NARROW);
  await setTextSize(page, '200%');
  await layoutGate(page, 'suggestions and restore at 320px / 200%', '#field-editor');
  await expectNoAxeViolations(page);
  await editor
    .locator('#help-en')
    .screenshot({ path: test.info().outputPath(`help-${locale}-320-200.png`) });
  await editor.locator('[name="restoreHelp"][value="en"]').press('Enter');
  await expect(en).toHaveValue('Original');
  await editor.locator('[name="previewHelp"]').press('Enter');
  await expect(editor.locator('#help-preview')).toContainText('Original');
  await expect(editor.locator('#help-preview')).toContainText(source);
  await save();
  await withInvoker(async (invoker) => {
    const { item, revision } = await invoker.run(useCases.createItem, principal, {
      slug: 'photos',
      document: {
        type: 'page',
        defaultLocale: 'nl',
        locales: ['nl', 'en'],
        title: { nl: 'Foto', en: 'Photo' },
        blocks: [{ type: 'form', version: 1, props: { formId } }],
      },
    });
    for (const lang of ['nl', 'en'])
      await invoker.run(useCases.publishItem, principal, {
        itemId: item.id,
        revisionId: revision.id,
        locale: lang,
      });
  });
  const visitor = await page.context().newPage();
  await visitor.setExtraHTTPHeaders(forwarded());
  for (const mode of ['own', 'inherit', 'none']) {
    await page.goto(adminPath + '?field=foto&previewLocale=en');
    if (mode === 'own') await expect(en).toHaveValue('Original');
    else {
      await (mode === 'inherit' ? inherit : none).check();
      if (mode === 'inherit')
        await expect(editor.locator('#help-en .source')).toContainText(source);
      await save();
      await page.goto(adminPath + '?field=foto&previewLocale=en');
      await expect(mode === 'inherit' ? inherit : none).toBeChecked();
    }
    for (const lang of ['nl', 'en']) {
      await page.goto(adminPath + '?previewLocale=' + lang);
      await visitor.goto('/' + slug + (lang === 'nl' ? '' : '/en') + '/photos');
      for (const form of [
        page.locator('.builder-preview .signup'),
        visitor.locator('main .signup'),
      ]) {
        await expect(form.locator('[name="foto"]')).toBeVisible();
        const help = form.locator('p[id$="-help"]').filter({ hasText: /Original|Plak de link/ });
        if (lang === 'en' && mode === 'none') await expect(help).toHaveCount(0);
        else
          await expect(help).toHaveText(lang === 'nl' || mode === 'inherit' ? source : 'Original');
      }
    }
  }
  await visitor.close();
  await asOwner((db) => closeTenantWork(db, [tenant.id]));
}
