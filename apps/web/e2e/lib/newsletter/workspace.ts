// Walk the same editor in both browser projects, including a native block insertion, a saved
// phone preview and the back-to-overview save. The overview's metadata must survive the edit.
import { expect, test, type Page } from '@playwright/test';
import { layoutGate, NARROW, setTextSize } from '../layout';
import { expectNoAxeViolations } from '../axe';
import { isA11y } from '../project';
import { freshContext } from '../content-admin/fresh-context';
import { ADMIN, login } from '../login';
import { tenantId, withInvoker } from '../invoker';
import { systemPrincipal, useCases } from '@mycel/core';

export async function exerciseEditionWorkspace(page: Page, overview: string, subject: string) {
  const compose = page.getByRole('link', { name: /Inhoud samenstellen/ });
  await compose.focus();
  await compose.press('Enter');
  await expect(page).toHaveURL(/\/nieuwsbrief\/edities\/[^/]+\/inhoud/);
  await expect(page.getByRole('heading', { level: 1, name: subject })).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'Bewerk de inleiding in het overzicht' })
  ).toHaveAttribute('href', /#intro$/);
  await expect(page.getByRole('textbox', { name: 'Inleiding', exact: true })).toHaveCount(0);
  const picker = page.locator('#insert-end .ui-block-picker');
  await expect(picker.getByText('Van je site', { exact: true })).toBeVisible();
  await expect(picker.getByRole('button', { name: /Nieuwste artikelen/ })).toBeVisible();
  await expect(picker.getByRole('button', { name: /Komende activiteiten/ })).toBeVisible();
  await setTextSize(page, '200%');
  await layoutGate(page, 'edition workspace');
  await picker.getByRole('button', { name: 'Nieuwste artikelen', exact: true }).click();
  await expect(page).toHaveURL(/\/inhoud\?[^#]*insert=overview/);
  await page.locator('#block-new').getByRole('button', { name: 'Toevoegen en opslaan' }).click();
  await expect(page.getByText('Zo gaat het mee als je nu verstuurt')).toBeVisible();
  const fix = page.getByRole('button', { name: 'Zet deze vast' });
  const ids = await fix.getAttribute('value');
  expect(ids).toMatch(/[0-9a-f-]{36}/);
  await layoutGate(page, 'automatic edition selection');
  await expectNoAxeViolations(page);
  if (isA11y()) {
    expect(await fix.evaluate((button) => getComputedStyle(button).textDecorationLine)).toContain(
      'underline'
    );
    await page.screenshot({
      path: test.info().outputPath('edition-site-content-nl-320-200.png'),
      fullPage: true,
    });
  }
  await fix.focus();
  await expect(fix).toBeFocused();
  await fix.press('Enter');
  await expect(page.getByRole('button', { name: 'Zet deze vast' })).toHaveCount(0);
  await withInvoker(async (invoker) => {
    const itemId = new URL(page.url()).pathname.split('/').at(-2)!;
    const actor = systemPrincipal(await tenantId(), 'edition-workspace');
    const { revision } = await invoker.run(useCases.getItem, actor, { itemId });
    const list = revision.document.blocks.find((b) => b.type === 'overview');
    expect(list?.props).toMatchObject({
      source: 'selection',
      pinned: ids!.split(',').map((itemId) => ({ itemId })),
    });
  });
  await picker.getByRole('button', { name: 'Kop', exact: true }).click();
  await expect(page).toHaveURL(/\/inhoud\?[^#]*insert=heading/);
  const pending = page.locator('#block-new');
  await pending.getByRole('textbox', { name: 'Tekst' }).fill('Een nieuw bericht');
  await pending.getByRole('button', { name: 'Toevoegen en opslaan' }).click();
  await expect(page).toHaveURL(/\/inhoud\?[^#]*saved/);
  const preview = page.getByRole('link', { name: 'Bekijk de mail' });
  await preview.focus();
  await preview.press('Enter');
  await expect(page.frameLocator('#edition-mail iframe').locator('body')).toContainText(
    'Een nieuw bericht'
  );
  await page.getByRole('button', { name: 'Klaar, naar het overzicht' }).click();
  await expect(page).toHaveURL(new RegExp(`${new URL(overview).pathname}\\?locale=nl$`));
  await expect(page.getByLabel('Onderwerp van de e-mail')).toHaveValue(subject);
  await expect(page.getByLabel('Voorbeeldregel')).toHaveValue('De laatste berichten');
}

/** A seeded edition with pieces and two locales exercises the populated workbench and the bar. */
export async function checkEditionWorkspace(page: Page) {
  const id = await withInvoker(async (invoker) => {
    const actor = systemPrincipal(await tenantId(), 'edition-workspace');
    const { items } = await invoker.run(useCases.listItems, actor, {
      type: 'article',
      slug: 'e2e-editie',
    });
    return items[0]!.id;
  });
  const path = `/admin/probe/nieuwsbrief/edities/${id}/inhoud?locale=nl`;
  await login(page, path, ADMIN, { 'accept-language': 'nl' });
  await expect(page.getByRole('heading', { level: 1, name: 'Nieuwsbrief december' })).toBeVisible();
  await setTextSize(page, '200%');
  await layoutGate(page, 'edition workbench Dutch');
  await expectNoAxeViolations(page);
  const intro = page.getByRole('link', { name: 'Bewerk de inleiding in het overzicht' });
  const back = page.getByRole('link', { name: 'Overzicht', exact: true });
  expect(await intro.evaluate((a) => getComputedStyle(a).textDecorationLine)).toContain(
    'underline'
  );
  expect(await back.evaluate((a) => getComputedStyle(a).textDecorationLine)).toBe('none');
  await back.focus();
  await expect(back).toBeFocused();
  if (isA11y()) {
    await page.screenshot({
      path: test.info().outputPath('edition-workspace-nl-320-200.png'),
      fullPage: true,
    });
    const context = await freshContext(page.context().browser()!, 'en-GB', NARROW);
    try {
      const english = await context.newPage();
      await login(english, path, ADMIN, { 'accept-language': 'en' });
      await expect(english.getByRole('button', { name: 'Done, back to overview' })).toBeVisible();
      await setTextSize(english, '200%');
      await layoutGate(english, 'edition workbench English');
      await expectNoAxeViolations(english);
      await english.screenshot({
        path: test.info().outputPath('edition-workspace-en-320-200.png'),
        fullPage: true,
      });
      await english.setViewportSize({ width: 1440, height: 900 });
      await english.goto(path);
      await expect(english.frameLocator('#edition-mail iframe').locator('body')).toContainText(
        'Elders gelezen'
      );
      const phone = await english.locator('#edition-mail iframe').boundingBox();
      const editor = await english.locator('.ui-edit-main').boundingBox();
      expect(phone!.x).toBeGreaterThan(editor!.x + editor!.width);
      expect(phone!.width).toBeLessThanOrEqual(390);
      await english.screenshot({
        path: test.info().outputPath('edition-workspace-en-desktop.png'),
        fullPage: true,
      });
    } finally {
      await context.close();
    }
  }
  await back.press('Enter');
  await expect(page.getByRole('heading', { name: 'Stand van zaken' })).toBeVisible();
}
