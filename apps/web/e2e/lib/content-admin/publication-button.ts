// The edit bar's publication button as an operator sees it: what it says, and whether it asks for
// something (the filled action) or only names the state. Which words belong to which state is
// proven in `lib/admin/ui/feedback/publication-button.test.ts`; here the states are reached for
// real, the script's mark turns the words while someone types, and the panel opens in each.
import { expect, type Page } from '@playwright/test';
import { editorReady } from '../editor';
import { isA11y } from '../project';
import { closePublication, openPublication } from '../publication';

const button = (page: Page) => page.locator('a[href="#publication-panel"]');

/** It says `words`; `action` is the filled button, `rest` the quiet one. */
export async function publicationButton(page: Page, words: string, look: 'action' | 'rest') {
  await expect(button(page)).toHaveAccessibleName(words);
  const filled = await button(page).evaluate((element) => {
    const primary = document.body.appendChild(document.createElement('i'));
    primary.style.background = 'var(--color-primary-bg)';
    const color = getComputedStyle(primary).backgroundColor;
    primary.remove();
    return getComputedStyle(element).backgroundColor === color;
  });
  expect(filled, `"${words}" is ${look === 'action' ? 'the filled action' : 'quiet'}`).toBe(
    look === 'action'
  );
}

/** On a phone its longest words take a second line inside the button, never one of the dock. */
export async function dockIsOneLine(page: Page) {
  const tops = await page
    .locator('.ui-item-bar-dock :is(a, button)')
    .evaluateAll((buttons) => buttons.map((b) => Math.round(b.getBoundingClientRect().top)));
  expect(tops).toEqual([tops[0], tops[0]]);
}

/**
 * `type` changes the form: with a script the button turns to the action `words` at once and still
 * opens the panel; without one it keeps saying what the server knows. Neither it nor Save moves.
 */
export async function typingTurnsTo(page: Page, words: string, type: () => Promise<void>) {
  const places = () =>
    page.locator('.ui-item-bar').evaluate((bar) => {
      const from = bar.getBoundingClientRect();
      return [...bar.querySelectorAll('.ui-item-bar-dock :is(a, button)')].map((element) => {
        const box = element.getBoundingClientRect();
        return [box.x - from.x, box.y - from.y, box.width, box.height].map(Math.round);
      });
    });
  await editorReady(page);
  const before = await places();
  expect(before).toHaveLength(2);
  const said = await button(page).innerText();
  await type();
  if (isA11y()) {
    await publicationButton(page, words, 'action');
    await openPublication(page);
    await closePublication(page);
  } else await expect(button(page)).toHaveText(said, { useInnerText: true });
  expect(await places(), 'Save and the publication button stay put').toEqual(before);
}
