// The edit bar's publication button as an operator sees it: what it says, whether it asks for
// something (the filled action) or only names the state, and that the panel it opens has that very
// action, also for what was typed and not saved yet. Which words and which action belong to which
// state is proven in `publication-button.test.ts` and `publication-actions.test.ts`
// (lib/admin/ui/feedback); here the states are reached for real, the marks turn words and actions
// while someone types or after a refused save, and the panel opens in each.
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { systemPrincipal, useCases } from '@mycel/core';
import { expectNoAxeViolations } from '../axe';
import { editorReady, showEditorTab } from '../editor';
import { tenantId, withInvoker } from '../invoker';
import { NARROW, layoutGate, setTextSize } from '../layout';
import { isA11y } from '../project';
import { closePublication, openPublication } from '../publication';

const button = (page: Page) => page.locator('a[href="#publication-panel"]');
const card = (page: Page) => page.locator('#publication-nl');
const action = (page: Page, name: string) => card(page).getByRole('button', { name, exact: true });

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
 * `type` changes the form: with a script the button turns to the action `words` at once and the
 * panel has that action, and `also`, before anything is saved; without one it keeps saying what
 * the server knows. Neither it nor Save moves.
 */
export async function typingTurnsTo(
  page: Page,
  words: string,
  type: () => Promise<void>,
  ...also: string[]
) {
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
    for (const name of [words.replace('…', ''), ...also])
      await expect(action(page, name), `the panel offers "${name}"`).toBeVisible();
    await closePublication(page);
  } else await expect(button(page)).toHaveText(said, { useInnerText: true });
  expect(await places(), 'Save and the publication button stay put').toEqual(before);
}

/**
 * Without a script the server learns that the form holds more than is saved when it refuses a
 * save: the form comes back as typed. Here over a canonical address, put right again after.
 */
async function refusedSave(page: Page) {
  await showEditorTab(page, 'Zoeken en delen');
  await page.locator('summary', { hasText: 'Zoeken en delen' }).click();
  const canonical = page.locator('[name="canonical"]');
  await canonical.fill('geen url');
  await page.getByRole('button', { name: 'Opslaan', exact: true }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await publicationButton(page, 'Wijzigingen publiceren…', 'action');
  await canonical.fill('');
}

/**
 * A page that is online is corrected from the panel: publishing saves the form itself, so nobody
 * has to save first. With a script right after typing, without one after a refused save.
 */
export async function publishesTyped(page: Page, request: APIRequestContext, url: string) {
  const title = 'Buurtfeest op het plein';
  await typingTurnsTo(page, 'Wijzigingen publiceren…', () =>
    page.locator('#title\\.nl').fill(title)
  );
  if (!isA11y()) await refusedSave(page);
  await openPublication(page);
  await action(page, 'Wijzigingen publiceren').click();
  await expect(page).toHaveURL(/\?done=publish&/);
  await publicationButton(page, 'Gepubliceerd', 'rest');
  expect(await (await request.get(url)).text()).toContain(title);
}

/**
 * Someone who may write and not publish, on the same page once it is online: there is nothing to
 * offer until something is typed, and the offer takes that along.
 */
export async function offersTyped(page: Page, edit: string) {
  const itemId = edit.split('/').at(-1)!;
  const site = systemPrincipal(await tenantId(), 'e2e');
  await withInvoker(async (invoker) => {
    const { item } = await invoker.run(useCases.getItem, site, { itemId });
    const revisionId = item.latestRevisionId;
    await invoker.run(useCases.publishItem, site, { itemId, revisionId, locale: 'nl' });
  });
  const cannot = card(page).getByText('vragen de bevoegdheid content:publish');
  const offer = action(page, 'Ter publicatie aanbieden');
  const note = card(page).getByLabel('Notitie voor wie publiceert');
  await page.goto(edit);
  await openPublication(page);
  await expect(cannot).toBeVisible();
  await expect(offer).toHaveCount(0);
  await expect(note).toBeHidden();
  await closePublication(page);

  await editorReady(page);
  await page.locator('#title\\.nl').fill('Door de schrijver');
  if (!isA11y()) await refusedSave(page);
  await openPublication(page);
  await expect(offer).toBeVisible();
  await expect(cannot).toBeHidden();
  if (isA11y()) {
    const wide = page.viewportSize()!;
    await page.setViewportSize(NARROW);
    await setTextSize(page, '200%');
    await layoutGate(page, 'what a writer typed, to offer', '#publication-panel');
    await page.screenshot({ path: test.info().outputPath('offer-typed-320-200.png') });
    await setTextSize(page, '16px');
    await page.setViewportSize(wide);
    await expectNoAxeViolations(page);
  }
  await note.fill('Andere titel');
  await offer.click();
  await expect(page).toHaveURL(/\?done=offer&/);
  await expect(page.locator('#title\\.nl')).toHaveValue('Door de schrijver');
  await openPublication(page);
  await expect(card(page)).toContainText('Gepubliceerd, sindsdien gewijzigd');
  await expect(card(page)).toContainText('Notitie: Andere titel');
}
