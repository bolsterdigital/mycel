// An operator builds, places and publishes a form through native posts, then finds a visitor's
// real submission through the administration UI.
import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { closeTenantWork, testTenant } from '@mycel/db/testing';
import { systemPrincipal, useCases, type FormDefinition, type Principal } from '@mycel/core';
import { expectNoAxeViolations } from '../axe';
import { onTouchScreen, restAndHover } from '../blocks/action-samples';
import { editorReady, reloadsEditor } from '../editor';
import { openPublication } from '../publication';
import { pastMinimumFillTime } from '../form';
import { asOwner, withInvoker } from '../invoker';
import { layoutGate, NARROW, setTextSize } from '../layout';
import { forwarded, login } from '../login';
import { authorMail, expectMailDelivery, mailFixture } from './mail';

/** Show the texts of one language in the panel; those of the others stay in the form, unseen. */
export const readIn = (panel: Locator, lang: string) =>
  panel.locator(`.text-language label:has([value="${lang}"])`).click();

/** Write the same text in both languages of the site, the default one last, so it is the one shown. */
export async function writeBoth(panel: Locator, name: string, nl: string, en: string) {
  for (const [lang, text] of [
    ['en', en],
    ['nl', nl],
  ] as const) {
    await readIn(panel, lang);
    await panel.locator(`[name="${name}.${lang}"]`).fill(text);
  }
}

/** The fold with the width and the longest answer, opened if it is not. */
async function openSize(panel: Locator) {
  const fold = panel.locator('[data-field-group="size"]');
  if ((await fold.getAttribute('open')) === null) await fold.locator('summary').click();
}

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
  const label = (nl: string, en: string) => writeBoth(editor, 'label', nl, en);
  const save = async () => {
    await editor.locator('button[name="command"][value="field"]:visible').click();
    await expect(page.locator('[role="alert"]')).toHaveCount(0);
    await page.goto(adminPath);
  };

  // Only the e-mail field yet: the types stand under it, without a button to press first.
  await expect(addField(page, locale)).toHaveCount(0);
  await page.locator('#form-add-field a[href^="?newField=text&"]').click();
  await expect(editor.locator('[name="name"], [name="id"], [name="min"]')).toHaveCount(0);
  await label('Naam', 'Name');
  await openSize(editor);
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
  await layoutGate(page, 'field type tiles at 320px / 200%', '#field-types');
  await expectNoAxeViolations(page);
  await picker.screenshot({ path: test.info().outputPath(`field-types-${locale}-320-200.png`) });
  await expect(tile.locator('svg use')).toHaveAttribute('href', '#icon-type');
  // The dialog opens on its close button; the first type is the next stop.
  await page.keyboard.press('Tab');
  await expect(tile).toBeFocused();
  await tile.press('Enter');
  await label('Onderwerp', 'Subject');
  await save();
  await setTextSize(page, '100%');
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.locator('a[href^="?field=naam&"]').click();
  await besideTheList(page, editor);
  const help = (lang: string) => editor.locator(`[name="help.${lang}"]`);
  const version = editor.locator('[name="version"]');
  const original = await version.inputValue();
  const limit = editor.locator('[name="maxLength"]');
  const switchField = page.locator('button[value="field:email"]');
  const decision = (value: string) => editor.locator(`[name="decision"][value="${value}"]`);
  await writeBoth(editor, 'help', 'Je volledige naam', 'Use your full name');
  await openSize(editor);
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
  await expect(editor.locator('[name="label.nl"]')).toBeFocused();
  await setTextSize(page, '100%');
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(limit).toHaveValue('-1');
  // The other language shows its own text and preview, and asks nothing about the draft.
  await readIn(editor, 'en');
  await expect(help('en')).toBeVisible();
  await expect(help('nl')).toBeHidden();
  await expect(page.locator('[data-form-preview="nl"]')).toBeHidden();
  const english = page.frameLocator('[data-form-preview="en"]');
  await expect(english.locator('html')).toHaveAttribute('lang', 'en');
  await expect(english.locator('[data-form-field]')).toHaveCount(1);
  if (test.info().project.name === 'a11y')
    await expect(english.locator('p[id$="-help"]')).toHaveText('Use your full name');
  await expect(decision('save')).toHaveCount(0);
  await expect(limit).toHaveValue('-1');
  await limit.press('Enter');
  await expect(summary.locator('[role="alert"]')).toBeVisible();
  await expect(help('en')).toHaveValue('Use your full name');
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
  await openSize(other.locator('#edit-field'));
  await other.locator('[name="maxLength"]').fill('81');
  await other.locator('#field-editor button[value="field"]:visible').click();
  await expect(other.locator('#field-editor')).toHaveCount(0);
  await other.close();
  await readIn(editor, 'en');
  await help('en').fill('Local draft');
  await openSize(editor);
  await limit.press('Enter');
  await expect(summary.locator('[role="alert"]')).toBeVisible();
  await expect(version).toHaveValue(base);
  await expect(help('en')).toHaveValue('Local draft');
  await addField(page, locale).last().click();
  await page.locator('button[value="new:text"]').click();
  await decision('stay').click();
  await expect(help('en')).toHaveValue('Local draft');
  await editor.locator('[value="close"]').click();
  await decision('discard').click();
  await page.locator('a[href^="?field=naam&"]').click();
  await expect(limit).toHaveValue('81');
  await expect(help('en')).toHaveValue('Use your full name');
  const removedVersion = await version.inputValue();
  await readIn(editor, 'en');
  await help('en').fill('Draft from the removed field');
  await openSize(editor);
  const dependent = await page.context().newPage();
  await dependent.goto(adminPath + '?field=onderwerp');
  const mode = dependent.locator('#edit-active-mode');
  const target = dependent.locator('#edit-active-0-field');
  const operator = dependent.locator('#edit-active-0-op');
  await mode.locator('xpath=ancestor::details[1]/summary').click();
  await mode.selectOption('atom');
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
  await openSize(editor);
  await limit.press('Enter');
  await expect(help('en')).toHaveValue('Draft from the removed field');
  await page.setViewportSize(NARROW);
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
    await writeBoth(editor, `option.${index}`, nl!, en!);
  }
  await editor.locator('[name="optionStep"][value="up:2"]').click();
  await page.locator('button[value="field:email"]').click();
  await editor.locator('[name="decision"][value="stay"]').click();
  await expect(editor.locator('[name="option.1.en"]')).toHaveValue('Other');
  await page.setViewportSize(NARROW);
  await setTextSize(page, '200%');
  await layoutGate(page, 'form option actions at 320px / 200%', '#field-editor');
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
  await layoutGate(page, 'saved choice field at 320px / 200%', '#field-editor');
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
  await active
    .locator('[name="active.0.field"]')
    .selectOption({ label: locale === 'nl' ? 'Onderwerp' : 'Subject' });
  await active
    .locator('[name="active.0.optionValue"]')
    .selectOption({ label: locale === 'nl' ? 'Waarneming' : 'Sighting' });
  await save();

  await reorderFields(page, locale, adminPath);
  const language = page.locator(`button[name="previewLocale"][value="${locale}"]`);
  await language.click();
  await expect(language).toHaveAttribute('aria-pressed', 'true');
  const rendered = previewed(page);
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

  await changeKind(page, principal, formId, adminPath, locale);

  // Ticked by the visitor below, and still nobody is on a list: this kind signs no one up.
  await page.goto(adminPath);
  await selectType(page, locale, 'consent');
  await label('Houd me op de hoogte', 'Keep me posted');
  await save();

  const fixture = mailFixture(slug);
  await withInvoker(async (invoker) => {
    const { form, version } = await invoker.run(useCases.getFormForAuthoring, principal, {
      id: formId,
    });
    const places: FormDefinition['fields'][number] = {
      id: 'waar',
      name: 'waar',
      type: 'multiple-choice',
      required: false,
      label: { nl: 'Waar was het?', en: 'Where was it?' },
      options: fixture.places.map((nl, i) => ({
        value: `plek-${i}`,
        label: { nl, en: ['In town', 'By the river'][i]! },
      })),
    };
    await invoker.run(useCases.updateForm, principal, {
      baseVersion: version,
      value: { ...form, fields: [...form.fields, places] },
    });
  });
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
  const places = publicForm.getByRole('group', { name: 'Waar was het?' });
  for (const place of fixture.places) await places.getByLabel(place).click();
  await visitor.setViewportSize(NARROW);
  await setTextSize(visitor, '200%');
  await layoutGate(visitor, 'choices as boxes at 320px / 200%', 'main .signup');
  await expectNoAxeViolations(visitor);
  for (const row of await places.locator('label').all())
    expect((await row.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  await places.screenshot({ path: test.info().outputPath(`form-boxes-${locale}-320-200.png`) });
  await setTextSize(visitor, '100%');
  await visitor.setViewportSize({ width: 1280, height: 900 });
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
  const said = locale === 'nl' ? fixture.places.join('; ') : 'In town; By the river';
  const download = page.waitForEvent('download');
  await page.locator('button[form="submission-export"]').click();
  expect(readFileSync((await (await download).path())!, 'utf8')).toContain(said);
  const row = page.locator('#submissions tbody tr').filter({ hasText: fixture.matched });
  await expect(row).toContainText(locale === 'nl' ? 'Onderwerp: Waarneming' : 'Subject: Sighting');
  await row.locator('a').click();
  await expect(page.locator('main')).toContainText('Een otter in de stad');
  // One submission reads in the visitor's words, as its labels do.
  await expect(page.locator('main')).toContainText(fixture.places.join('; '));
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

/** The panel of a field on a wide screen: the list stays beside it with the open row marked, Close
 *  and Save are in sight however long the field is, and a row opens without a question as long as
 *  nothing changed. Escape closes it where a script runs. */
async function besideTheList(page: Page, editor: Locator) {
  const row = (name: string) => page.locator(`#form-field-${name}`);
  await expect(row('naam')).toHaveAttribute('aria-current', 'true');
  await expect(row('naam')).toBeInViewport({ ratio: 1 });
  await page.locator('button[value="field:onderwerp"]').click();
  await expect(editor.locator('[name="fieldId"]')).toHaveValue('onderwerp');
  await expect(row('onderwerp')).toHaveAttribute('aria-current', 'true');
  await editor.locator('details').last().locator('summary').click();
  for (const control of ['[value="close"]', 'footer button'])
    await expect(editor.locator(control)).toBeInViewport({ ratio: 1 });
  const [list, panel] = [
    (await row('onderwerp').boundingBox())!,
    (await page.locator('#field-editor').boundingBox())!,
  ];
  expect(list.x + list.width).toBeLessThanOrEqual(panel.x);
  if (test.info().project.name === 'a11y') await page.keyboard.press('Escape');
  else await editor.locator('[value="close"]').click();
  await expect(editor).toHaveCount(0);
  await expect(row('onderwerp')).toBeFocused();
  await row('naam').click();
  await expect(editor.locator('[name="fieldId"]')).toHaveValue('naam');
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
  await expect(page.locator('#edit-field [name="label.nl"]')).toBeFocused();
  // On a phone the panel stands in the place of the list. Nothing changed, so nothing is asked.
  await expect(section).toBeHidden();
  await page.locator('#edit-field [value="close"]').press('Enter');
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
    nl ? 'Onderwerp gelijk aan Waarneming' : 'Subject equals Sighting'
  );
  await page.goto(adminPath);
}

/** The button above the list of fields and the one under it. */
const addField = (page: Page, locale: string) =>
  page.getByRole('button', {
    name: locale === 'nl' ? 'Veld toevoegen' : 'Add field',
    exact: true,
  });

export async function selectType(page: Page, locale: string, type: string) {
  await addField(page, locale).first().click();
  await page.locator(`#field-types a[href^="?newField=${type}&"]`).click();
}

/** Change the fields as they are stored, beside the screen. */
const revise = (
  principal: Principal,
  id: string,
  change: (fields: FormDefinition['fields']) => FormDefinition['fields']
) =>
  withInvoker(async (invoker) => {
    const { form, version } = await invoker.run(useCases.getFormForAuthoring, principal, { id });
    const value = { ...form, fields: change(form.fields) };
    await invoker.run(useCases.updateForm, principal, { baseVersion: version, value });
  });

/** The form in the frame beside the list. */
const previewed = (page: Page) => page.frameLocator('[data-form-preview]').locator('form.signup');

/** What the frame has left under the form in it: nothing with the script, so only the page scrolls. */
const spare = (page: Page) =>
  page.locator('[data-form-preview]').evaluate((el) => {
    const { clientHeight, contentDocument } = el as HTMLIFrameElement;
    return Math.floor(
      clientHeight - contentDocument!.documentElement.getBoundingClientRect().height
    );
  });

/** What the preview once had different from the site: where the half fields and the button stand,
 *  the letter and the colour of the button. */
const look = (form: Locator) =>
  form.evaluate((el) => {
    const box = (part: string) => el.querySelector(part)!.getBoundingClientRect();
    const [name, photo] = [box('.field:has([name="naam"])'), box('.field:has([name="foto"])')];
    const button = el.querySelector('button[type="submit"]')!;
    return {
      sideBySide: name.top === photo.top && name.right < photo.left,
      aboveButton: Math.round(button.getBoundingClientRect().top - photo.bottom),
      font: getComputedStyle(button).fontFamily,
      colour: getComputedStyle(button).backgroundColor,
    };
  });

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
  const source = 'Plak de link naar je foto of video.';
  await expect(nl).toHaveValue('');
  await expect(editor.locator('q:visible')).toHaveText(source);
  await nl.fill(source);
  await readIn(editor, 'en');
  // An empty text follows the default language, and the box says which words that gives.
  if (test.info().project.name === 'a11y') {
    await expect(en).toHaveAttribute('placeholder', source);
    const sample = page.frameLocator('[data-form-preview="en"]').locator('p[id$="-help"]');
    await expect(sample).toHaveText(source);
    await en.fill('Original');
    await expect(sample).toHaveText('Original');
  }
  await en.fill('Original');
  await page.setViewportSize(NARROW);
  await setTextSize(page, '200%');
  await layoutGate(page, 'texts of a field at 320px / 200%', '#field-editor');
  await expectNoAxeViolations(page);
  await editor.screenshot({ path: test.info().outputPath(`help-${locale}-320-200.png`) });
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
  const frame = `/admin/${slug}/preview/form/${formId}`;
  const document = (await page.request.get(frame + '?locale=en')).headers();
  expect(document['content-security-policy']).toContain("frame-ancestors 'self'");
  expect(document['cache-control']).toBe('private, no-store');
  expect(document['x-robots-tag']).toBe('noindex');
  for (const [path, status] of [
    [frame + '?locale=de', 404],
    [`/admin/${slug}/preview/form/${crypto.randomUUID()}`, 404],
    [`/admin/probe/preview/form/${formId}`, 403],
  ] as const)
    expect((await page.request.get(path)).status(), path).toBe(status);
  const visitor = await page.context().newPage();
  await visitor.setExtraHTTPHeaders(forwarded());
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const mode of ['own', 'inherit', 'none']) {
    // From the second round on two half fields, which share a row on the site.
    if (mode === 'inherit')
      await revise(principal, formId, (fields) =>
        fields.map((field) =>
          field.type === 'text' || field.type === 'url' ? { ...field, layout: 'half' } : field
        )
      );
    // Empty on purpose comes from an older definition or another front; saving the field keeps it.
    if (mode === 'none')
      await revise(principal, formId, (fields) =>
        fields.map((field) =>
          field.type === 'url' ? { ...field, help: { ...field.help, en: '' } } : field
        )
      );
    await page.goto(adminPath + '?field=foto&previewLocale=en');
    await expect(en).toHaveValue(mode === 'none' ? '' : 'Original');
    if (mode !== 'own') {
      await en.fill('');
      await editor.locator('[name="required"]').setChecked(mode === 'none');
      await save();
      await page.goto(adminPath + '?field=foto&previewLocale=en');
      await expect(en).toHaveValue('');
      if (mode === 'inherit') await expect(en).toHaveAttribute('placeholder', source);
      else await expect(en).not.toHaveAttribute('placeholder');
    }
    for (const lang of ['nl', 'en']) {
      await page.goto(adminPath + '?previewLocale=' + lang);
      await visitor.goto('/' + slug + (lang === 'nl' ? '' : '/en') + '/photos');
      const site = visitor.locator('main .signup');
      for (const form of [previewed(page), site]) {
        await expect(form.locator('[name="foto"]')).toBeVisible();
        const help = form.locator('p[id$="-help"]').filter({ hasText: /Original|Plak de link/ });
        if (lang === 'en' && mode === 'none') await expect(help).toHaveCount(0);
        else
          await expect(help).toHaveText(lang === 'nl' || mode === 'inherit' ? source : 'Original');
      }
      const published = await look(site);
      expect(published).toMatchObject(
        mode === 'own'
          ? { sideBySide: false, aboveButton: 24 }
          : { sideBySide: true, aboveButton: 16 }
      );
      expect(await look(previewed(page))).toEqual(published);
      if (test.info().project.name === 'a11y') await expect.poll(() => spare(page)).toBe(0);
    }
  }
  // The site's button answers the pointer, and a finger only while it presses; the one in the
  // preview sends nothing and stays still.
  const [rest, pointed] = await restAndHover(visitor.locator('main .signup button'));
  expect(pointed).toEqual([...rest].reverse());
  const touched = await onTouchScreen(visitor, 'main .signup button');
  expect(touched).toEqual({ rest, left: rest, pressed: pointed });
  expect(await restAndHover(previewed(page).locator('button'))).toEqual([rest, rest]);
  await visitor.close();
  await longList(page, locale, formId, principal, adminPath);
  await asOwner((db) => closeTenantWork(db, [tenant.id]));
}

/** Nine fields: adding one is in sight without scrolling and a row is as tall as its text. At the
 *  most a form may have there is nothing to add. */
async function longList(
  page: Page,
  locale: string,
  formId: string,
  principal: Principal,
  adminPath: string
) {
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const count of [9, 64]) {
    await revise(principal, formId, (fields) => [
      ...fields,
      ...Array.from({ length: count - fields.length }, (_, i) => ({
        type: 'text' as const,
        name: `vraag_${fields.length + i}`,
        label: { nl: `Vraag ${i}`, en: `Question ${i}` },
        required: false,
      })),
    ]);
    await page.goto(adminPath);
    await expect(page.locator('.form-field-row')).toHaveCount(count);
    const add = addField(page, locale);
    if (count === 64) await expect(add).toHaveCount(0);
    else {
      await expect(add).toHaveCount(2);
      await expect(add.first()).toBeInViewport({ ratio: 1 });
      const row = await page.locator('.form-field-row').last().boundingBox();
      expect(row?.height).toBeLessThanOrEqual(72);
      await page.screenshot({ path: test.info().outputPath(`field-list-${locale}-1440.png`) });
      await landsOnGeneral(page, adminPath);
    }
  }
}

/** The kind of a form that only keeps answers changes under "General"; the rest stays as it was. */
async function changeKind(
  page: Page,
  principal: Principal,
  id: string,
  adminPath: string,
  locale: string
) {
  const stored = async () =>
    (await withInvoker((i) => i.run(useCases.getFormForAuthoring, principal, { id }))).form;
  const before = await stored();
  const kinds = page.locator('#form-settings [name="kind"]');
  await page.goto(adminPath);
  await expect(kinds).toHaveCount(3);
  await expect(page.locator('#form-settings [value="other"]')).toBeChecked();
  for (const kind of ['rsvp', 'other'] as const) {
    await page.locator(`#form-settings [value="${kind}"]`).check();
    await page
      .locator('#form-settings form')
      .first()
      .locator('button:not([popovertarget])')
      .click();
    await expect(page.locator('main').getByRole('status').first()).toBeVisible();
    await expect(page.locator(`#form-settings [value="${kind}"]`)).toBeChecked();
    expect(await stored()).toEqual({ ...before, kind });
  }
  await page
    .locator('#form-settings')
    .screenshot({ path: test.info().outputPath(`form-general-${locale}-1280.png`) });
  await page.setViewportSize(NARROW);
  await setTextSize(page, '200%');
  await layoutGate(page, 'general settings of a form at 320px / 200%', '#form-settings');
  await expectNoAxeViolations(page);
  await page
    .locator('#form-settings')
    .screenshot({ path: test.info().outputPath(`form-general-${locale}-320-200.png`) });
  await setTextSize(page, '100%');
  await page.setViewportSize({ width: 1280, height: 900 });
}

/** "General" stands below the frame, which grows to the form in it while the page loads. The tab on
 *  the settings screen and Save under "General" both end there with the section in sight, and it
 *  stays where it is when the form grows once more. On a narrow screen the frame stands under the
 *  list, so all of its growth counts. */
async function landsOnGeneral(page: Page, adminPath: string) {
  const enhanced = test.info().project.name === 'a11y';
  const general = page.locator('#form-settings');
  const title = general.locator('#form-settings-title');
  const inSight = async (address: RegExp) => {
    await expect(page).toHaveURL(address);
    // Until the page has loaded, the frame may hold no document to measure.
    await page.waitForLoadState();
    if (enhanced) await expect.poll(() => spare(page)).toBe(0);
    await expect(title).toBeInViewport({ ratio: 1 });
  };
  await page.setViewportSize(NARROW);
  await page.goto(adminPath + '/settings/confirmations');
  await page.locator('button[name="leave"][value="general"]').click();
  await inSight(/\/forms\/[a-f0-9-]+#form-settings$/);
  await general.locator('form button').first().click();
  await inSight(/\?\/definition#form-settings$/);
  if (!enhanced) return;
  // As a letter does that arrives after the page has loaded.
  const top = async () => Math.round((await title.boundingBox())!.y);
  const before = await top();
  await previewed(page).evaluate((form) => (form.style.paddingBlockEnd = '200px'));
  await expect.poll(() => spare(page)).toBe(0);
  expect(await top()).toBe(before);
}
