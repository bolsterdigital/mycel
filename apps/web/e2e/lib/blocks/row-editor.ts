// A row on the edit screen: offered on a wide page only, its image fields shown once an
// image is chosen, its image at rest in the box the page crops it to, and advice about the length
// of the text that follows the typing and never keeps anyone from publishing. Without JavaScript in
// the no-js project, where the advice comes with the save. Then the standard page about an
// organisation, which starts as such a wide page. The rule for the advice is core's unit
// test, the words of the panel the readiness test; rows.ts measures the published row.
// Rejected: a new spec file and a run per length: one walk is what an editor does.
import { expect, type Page } from '@playwright/test';
import { expectNoAxeViolations } from '../axe';
import { block, blockPage, card, editorReady, linkTo, reloadsEditor, save } from '../editor';
import { expectPixels } from '../images';
import { NARROW, TEXT_SIZES, layoutGate, setTextSize } from '../layout';
import { login } from '../login';
import { isA11y } from '../project';
import { openPublication } from '../publication';

const words = (n: number) => Array.from({ length: n }, (_, i) => `woord${i + 1}`).join(' ');

export async function exerciseRowEditor(page: Page) {
  await login(page, '/admin/probe');
  await blockPage(page, 'row');
  const slug = await page.locator('[name="slug"]').first().inputValue();
  const offered = page
    .locator('[data-block-picker]')
    .last()
    .getByRole('button', { name: 'Tekst naast beeld', exact: true });
  await expect(offered).toHaveCount(0);
  await page.locator('#pageLayout').selectOption('frame');
  await reloadsEditor(page, () =>
    page.getByRole('button', { name: 'Opslaan', exact: true }).click()
  );
  await offered.click();

  const fresh = page.locator('#block-new');
  await expect(fresh.getByRole('heading')).toHaveText('Nieuw blok: Tekst naast beeld');
  await editorReady(page);
  await expect(fresh.getByText('Zonder beeld staat de kop links')).toBeVisible();
  const own = fresh.locator('.ui-image-use');
  await expect(own).toBeHidden();
  await fresh.locator('#b-new-p-title-nl').fill('Buiten beginnen');
  await fresh.getByLabel('Tekst', { exact: true }).fill(words(12));
  await fresh.getByRole('button', { name: 'Beeld kiezen' }).click();
  const dialog = fresh.locator('dialog[open]');
  await dialog.getByRole('radio', { name: 'malieveld.jpg' }).first().check();
  await dialog.getByRole('button', { name: 'Klaar' }).click();
  await expect(own).toBeVisible();
  await reloadsEditor(page, () =>
    page.getByRole('button', { name: 'Toevoegen en opslaan' }).click()
  );

  const rest = card(page, 1).locator('[data-block-rest]');
  const advice = rest.locator('[data-row-length]');
  await expect(advice).toContainText('Weinig tekst naast dit beeld (12 woorden)');

  const fields = await block(page, 1);
  if (isA11y()) {
    const writer = fields.locator('.writing-surface .ProseMirror');
    await writer.fill(words(40));
    await expect(advice).toBeHidden();
    await writer.fill(words(120));
    await expect(advice).toContainText('Veel tekst naast dit beeld (120 woorden)');
  } else await fields.getByLabel('Tekst', { exact: true }).fill(words(120));
  await save(page, 1);
  await expect(advice).toContainText('Veel tekst naast dit beeld (120 woorden)');

  // At rest: the picture beside the words, in the box of a wide page rather than its own shape.
  await page.goto(page.url().replace(/\?.*$/, ''));
  await editorReady(page);
  const image = rest.locator('img[data-block-image]');
  await expectPixels(image, 'the image of a row at rest');
  const box = (await image.boundingBox())!;
  expect(box.width / box.height).toBeCloseTo(16 / 9, 1);
  const prose = (await rest.locator('.ui-block-text').boundingBox())!;
  expect(box.x).toBeGreaterThan(prose.x + prose.width - 1);
  await expectNoAxeViolations(page);
  await page.setViewportSize(NARROW);
  for (const size of TEXT_SIZES) {
    await setTextSize(page, size);
    await layoutGate(page, `a row at rest at ${size}`, '.item-blocks');
  }
  await setTextSize(page, '100%');
  await page.setViewportSize({ width: 1280, height: 900 });

  await openPublication(page);
  const panel = page.locator('#publication-nl');
  await expect(panel).toContainText('Veel tekst naast dit beeld (120 woorden)');
  await panel.getByRole('button', { name: 'Publiceren', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Gepubliceerd');
  await page.goto(`/probe/${slug}`);
  await expect(page.locator('main .row-wide .row-title')).toHaveText('Buiten beginnen');
  await exerciseAboutPattern(page);
}

/** The standard page about an organisation: a wide page of rows that need no advice, on which a call
 *  to action offers no width or alignment, for the page decides those. */
async function exerciseAboutPattern(page: Page) {
  await page.goto('/admin/probe/content/new?type=page');
  await page.getByLabel('Titel (nl)').fill('Over de buurt');
  await page.getByLabel('Begin met een patroon').selectOption({ label: 'Over ons (brede pagina)' });
  await page.getByRole('button', { name: 'Concept maken' }).click();
  await expect(page).toHaveURL(/\/content\/[0-9a-f-]{36}$/);
  await editorReady(page);
  await expect(page.locator('#pageLayout')).toHaveValue('frame');
  await expect(page.locator('#pageLayout option:checked')).toHaveText('Brede pagina');
  const rows = page.locator('[data-block-rest] [data-row-length]');
  await expect(rows).toHaveCount(4);
  for (const advice of await rows.all()) await expect(advice).toBeHidden();
  await expectNoAxeViolations(page);

  await page
    .locator('[data-block-picker]')
    .last()
    .getByRole('button', { name: 'Oproep', exact: true })
    .click();
  const fresh = page.locator('#block-new');
  await editorReady(page);
  await expect(fresh.locator('[name="new.p.variant"]')).toHaveCount(1);
  for (const key of ['width', 'align'])
    await expect(fresh.locator(`[name="new.p.${key}"]`)).toHaveCount(0);
  await fresh.locator('[name="new.p.title.nl"]').fill('Kom langs');
  await fresh.locator('[name="new.p.actions.0.label.nl"]').fill('Plan je bezoek');
  await linkTo(fresh, 0, 'https://example.org/');
  await reloadsEditor(page, () =>
    page.getByRole('button', { name: 'Toevoegen en opslaan' }).click()
  );
  const cta = await block(page, 5);
  await expect(cta.locator('[name$=".p.variant"]')).toHaveCount(1);
  for (const key of ['width', 'align'])
    await expect(cta.locator(`[name$=".p.${key}"]`)).toHaveCount(0);
}
