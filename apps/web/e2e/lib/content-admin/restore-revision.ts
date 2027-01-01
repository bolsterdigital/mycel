// An older revision put back as the draft, on a page that is live: the comparison marks the
// changed words, the editor opens on the old text, the site keeps showing the newer one until
// somebody publishes, and the revision it replaced is the next row of the list. What core refuses
// and what it keeps is proven in `content/revisions/restore.test.ts`.

import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { expectNoAxeViolations } from '../axe';
import { expectSaved } from '../editor';
import { layoutGate, NARROW, setTextSize } from '../layout';
import { isA11y } from '../project';
import { openPublication } from '../publication';

const title = (page: Page) => page.locator('#title\\.nl');
const rows = (page: Page) => page.locator('#revisions tbody tr');

/** The action of a row, in the last column or in the row's menu, whichever the width shows. */
export async function rowAction(page: Page, row: number, role: 'link' | 'button', name: RegExp) {
  const menu = rows(page).nth(row).locator('.ui-row-menu > summary');
  if (await menu.isVisible()) await menu.click();
  return rows(page).nth(row).getByRole(role, { name }).filter({ visible: true });
}

/** On the edit screen of an item whose Dutch title is `old`; ends there with that title back. */
export async function exerciseRestore(
  page: Page,
  request: APIRequestContext,
  { edit, url, old, next }: { edit: string; url: string; old: string; next: string }
) {
  await title(page).fill(next);
  await page.getByRole('button', { name: 'Opslaan', exact: true }).click();
  await expectSaved(page);
  await openPublication(page);
  await page
    .locator('#publication-nl')
    .getByRole('button', { name: 'Publiceren', exact: true })
    .click();
  await expect(page).toHaveURL(`${edit}?done=publish&locale=nl`);

  await page.goto(`${edit}/revisions`);
  const count = await rows(page).count();
  await expect(rows(page).first()).toContainText('Op de site (nl)');
  await expect(rows(page).first()).toContainText('Huidig concept');
  await expect(rows(page).nth(1)).not.toContainText('Op de site');
  await expect(
    rows(page)
      .first()
      .getByRole('button', { name: /^Terugzetten/ })
  ).toHaveCount(0);

  await (await rowAction(page, 1, 'link', /^Vergelijken met concept/)).click();
  const changes = page.getByRole('region', { name: 'Wijzigingen' });
  await expect(changes.getByRole('heading', { name: 'Titel (nl)' })).toBeVisible();
  await expect(changes.locator('del')).toContainText('onze');
  await expect(changes.locator('ins')).toContainText('jullie');
  await expectNoAxeViolations(page);
  await page.screenshot({ path: test.info().outputPath('revisions-wide.png'), fullPage: true });
  if (isA11y()) {
    const size = page.viewportSize()!;
    await page.setViewportSize(NARROW);
    await setTextSize(page, '200%');
    await layoutGate(page, 'revisions compared');
    await page.screenshot({ path: test.info().outputPath('revisions-narrow.png'), fullPage: true });
    await setTextSize(page, '100%');
    await page.setViewportSize(size);
  }

  await (await rowAction(page, 1, 'button', /^Terugzetten als concept/)).click();
  await expect(page).toHaveURL(`${edit}?done=versionRestored`);
  await expect(page.getByRole('status')).toContainText('De eerdere revisie is nu het concept');
  await expect(title(page)).toHaveValue(old);
  const live = await (await request.get(url)).text();
  expect(live).toContain(next);
  expect(live).not.toContain(old);

  await page.goto(`${edit}/revisions`);
  await expect(rows(page)).toHaveCount(count + 1);
  await expect(rows(page).first()).toContainText('Teruggezet uit de versie van');
  await expect(rows(page).nth(1)).toContainText('Op de site (nl)');
}
