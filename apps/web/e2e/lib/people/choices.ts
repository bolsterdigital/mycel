// Exercise the shared search in the long author list, including state restored before its module
// loads. The surrounding content scenario still proves the native checkbox POST. Rejected: a
// second browser spec, which would duplicate that fixture and exceed the spec budget.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { freshContext } from '../content-admin/fresh-context';
import { isA11y } from '../project';
import { NARROW, layoutGate, setTextSize } from '../layout';

export async function exerciseAuthorChoices(
  page: Page,
  authors: Locator,
  name: string,
  itemId: string
) {
  const search = authors.getByRole('searchbox', { name: 'Zoeken' });
  await expect(authors.getByText('Gekozen: Ver Weg')).toBeVisible();
  // Already in the tree, or its first count is never read out.
  await expect(authors.getByRole('status')).toBeAttached();
  const list = authors.locator('[data-choice-list]');
  // Restore native control state while the enhancement is still loading, as on a reload.
  // A filter containing many rows still has room to scroll after the enhancement runs.
  for (const restored of ['', 'Vul']) {
    let resume!: () => void;
    const pending = new Promise<void>((resolve) => (resume = resolve));
    await page.route('**/_admin/choices.js', async (route) => {
      await pending;
      await route.continue();
    });
    try {
      await page.reload({ waitUntil: 'commit' });
      await expect.poll(() => authors.locator('.ui-choice').count()).toBeGreaterThan(100);
      // The search and the line have their place before the script, so nothing moves when it runs.
      await expect(search).toBeDisabled();
      await expect(authors.getByText('Gekozen: Ver Weg')).toBeVisible();
      await authors.locator('[data-choice-search]').evaluate((input: HTMLInputElement, value) => {
        input.value = value;
      }, restored);
      await authors.getByLabel(name).evaluate((input: HTMLInputElement, checked) => {
        input.checked = checked;
      }, !restored);
      expect(
        await list.evaluate((element) => {
          // To the end. The browser keeps the row in view in its place when the search hides rows
          // above it; near the top, seven authors of other tests there are enough to end at 0.
          element.scrollTop = element.scrollHeight;
          return element.scrollTop;
        })
      ).toBeGreaterThan(0);
    } finally {
      resume();
    }
    await page.waitForLoadState('load');
    await expect(search).toBeEnabled();
    await page.unroute('**/_admin/choices.js');
    await expect(search).toHaveValue(restored);
    await expect(authors.getByText('Gekozen: Ver Weg')).toBeVisible();
    await expect(authors.getByLabel(name)).toBeChecked({ checked: !restored });
    if (!restored) await expect(authors.locator('[data-choice-chosen]')).toContainText(name);
    expect(await list.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    if (restored) {
      const matching = await authors.locator('.ui-choice').filter({ hasText: restored }).count();
      await expect(authors.locator('.ui-choice:visible')).toHaveCount(matching);
      await expect(authors.getByRole('status')).toContainText(`${matching} van `);
    } else await expect(authors.getByRole('status')).toBeEmpty();
  }
  await search.fill('Vu');
  expect(await list.evaluate((element) => element.scrollTop)).toBe(0);
  await list.evaluate((element) => {
    element.scrollTop = 300;
  });
  await search.press('Escape');
  expect(await list.evaluate((element) => element.scrollTop)).toBe(0);
  const saves: string[] = [];
  page.on('request', (r) => {
    if (r.method() === 'POST' && new URL(r.url()).pathname.endsWith(itemId)) saves.push(r.url());
  });
  await search.fill(name.replace('Müller', 'muller'));
  await expect(authors.locator('.ui-choice:visible')).toHaveCount(1);
  expect(await list.evaluate((element) => element.scrollTop)).toBe(0);
  await expect(page.locator('#item-edit')).not.toHaveAttribute('data-has-unsaved', '');
  await expect(authors.getByRole('status')).toContainText('1 van ');
  await search.press('Enter');
  await search.press('Tab');
  const choice = authors.getByLabel(name);
  await expect(choice).toBeFocused();
  expect(await choice.evaluate((element) => element.matches(':focus-visible'))).toBe(true);
  await page.keyboard.press('Space');
  await expect(authors.getByLabel(name)).toBeChecked();
  await expect(authors.getByText(`Gekozen: Ver Weg, ${name}`)).toBeVisible();
  await search.press('Escape');
  await expect(search).toHaveValue('');
  expect(await authors.locator('.ui-choice:visible').count()).toBeGreaterThan(100);
  expect(await list.evaluate((element) => element.scrollTop)).toBe(0);
  // The selected author is still a native form value while hidden by the search.
  await search.fill('Vul');
  await expect(authors.getByLabel(name)).toBeHidden();
  expect(saves).toEqual([]);
}

// Keep the just-saved choice visible and usable in the other interface language as well.
export async function checkAuthorChoicesInEnglish(original: Page, itemId: string, name: string) {
  const context = await freshContext(original.context().browser()!, 'en-GB', NARROW);
  try {
    await context.addCookies(await original.context().cookies());
    const page = await context.newPage();
    await page.goto(`/admin/probe/content/${itemId}`);
    const authors = page.locator('#authors');
    const search = authors.getByRole('searchbox', { name: 'Search' });
    await expect(authors.getByRole('group', { name: 'Authors' })).toBeVisible();
    await expect(authors.getByLabel(name)).toBeChecked();
    await expect(authors.getByLabel('Ver Weg')).toBeChecked();
    if (isA11y()) {
      await expect(search).toBeVisible();
      const chosen = authors.locator('[data-choice-chosen]');
      await expect(chosen).toContainText('Chosen:');
      await expect(chosen).toContainText(name);
      await search.fill(name.replace('Müller', 'muller'));
      await expect(authors.getByRole('status')).toContainText('1 of ');
      await search.press('Escape');
    } else {
      await expect(authors.locator('[data-choice-search]')).toBeHidden();
    }
    await setTextSize(page, '200%');
    await layoutGate(page, 'English author list', '#authors');
    await authors.screenshot({ path: test.info().outputPath('authors-en-320-200.png') });
  } finally {
    await context.close();
  }
}
