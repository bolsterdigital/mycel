// The component catalogue at 320 CSS px and 200% text: every fold open and every label whole, then
// each dialog a component brings, one at a time and with its own folds open. The dialog of an image,
// one photo of a gallery, the library a gallery is filled from and the question of the shell are the
// four kinds there are.
// Rejected: opening every dialog of the page, which measures the same dialog once per photo.
import { type Page, expect } from '@playwright/test';
import { layoutGate, setTextSize } from '../layout';

const DIALOGS = [
  'ui-lightbox',
  'leave-question',
  'ui-photos-p-images-0-photo',
  'ui-photos-p-images-library-dialog',
];

/** Opens every fold that shows inside `scope`, also one that shows once another has opened. */
async function unfold(page: Page, scope: string) {
  const closed = page.locator(`${scope} .ui-fold:not(.ui-confirm, [open]) > summary:visible`);
  while (await closed.count()) await closed.first().click();
}

export async function measureCatalogue(page: Page): Promise<void> {
  await setTextSize(page, '200%');
  await unfold(page, 'main');
  await expect(page.locator('#ui-channels-newsletter')).toBeVisible();
  await page.locator('[data-photo] .ui-row-more > summary').nth(1).click();
  await layoutGate(page, 'catalogue');
  // Each stacking group stands in one column: every button as wide as its group.
  const widths = await page.locator('.ui-actions.stack').evaluateAll((groups) =>
    groups.map(
      (group) =>
        new Set(
          [...group.querySelectorAll('.ui-button')]
            .map((node) => Math.round(node.getBoundingClientRect().width))
            // A button in a closed confirmation is not laid out (as in layoutGate).
            .filter((width) => width > 0)
        ).size
    )
  );
  expect(widths.length).toBeGreaterThan(1);
  expect(widths.every((n) => n === 1)).toBe(true);
  for (const id of DIALOGS) {
    await page.locator(`[commandfor="${id}"][command="show-modal"]`).click();
    await expect(page.locator(`#${id}`)).toBeVisible();
    await unfold(page, `#${id}`);
    await layoutGate(page, `catalogue with ${id} open`);
    await page.keyboard.press('Escape');
    await expect(page.locator(`#${id}`)).toBeHidden();
  }
}
