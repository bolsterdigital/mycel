// On an iPad or iPhone the browser never asks before unsaved input goes, so the admin does
// (static/_admin/leave.js). The browser here behaves like one: it says it is one and keeps its own
// `beforeunload` to itself. Two screens, because each holds what was typed in its own way: the edit
// screen is hydrated, the settings are not. And two ways to go: a link, and a form whose button
// carries the choice. That any other browser asks by itself, once, is in content-blocks.spec.ts.
// Rejected: Playwright's WebKit, which is the Safari of a Mac and does send the event, and a run per
// screen (`MAX_RUNS`). What a real iPad does is seen in its simulator, when leave.js changes.
import { expect, type Page } from '@playwright/test';
import { expectNoAxeViolations } from '../axe';
import { blockPage, editorReady } from '../editor';
import { test } from '../evidence/page';
import { login } from '../login';
import { onlyA11y } from '../project';

/** From the next page on: a browser that has `beforeunload` and never sends it. */
const neverAsks = (page: Page) =>
  page.addInitScript(() => {
    const supports = CSS.supports.bind(CSS);
    Object.defineProperty(CSS, 'supports', {
      value: (...asked: [string, string]) =>
        asked[0] === '-webkit-touch-callout' || supports(...asked),
    });
    window.addEventListener(
      'beforeunload',
      (event) => event.isTrusted && event.stopImmediatePropagation(),
      { capture: true }
    );
  });

export function leaveQuestion() {
  test('where the browser never asks, the admin does before unsaved input goes', async ({
    page,
  }) => {
    onlyA11y('only a script knows that something was typed');
    await neverAsks(page);
    const byBrowser: string[] = [];
    page.on('dialog', (dialog) => {
      byBrowser.push(dialog.type());
      void dialog.accept();
    });
    const question = page.getByRole('dialog', { name: 'Weggaan zonder opslaan?' });
    const stay = question.getByRole('button', { name: 'Blijven' });
    const leave = question.getByRole('button', { name: 'Weggaan zonder opslaan' });
    const media = page.locator('.admin-sidebar').getByRole('link', { name: 'Media', exact: true });
    const back = page.locator('.ui-item-bar-back');

    await login(page, '/admin/probe');
    const edit = await blockPage(page, 'leave');
    // Nothing typed yet: there and back without a question.
    await media.click();
    await expect(page).toHaveURL(/\/media$/);
    await page.goto(edit);
    await editorReady(page);
    const title = page.locator('#title\\.nl');
    const typed = 'Getypt op een iPad';
    await title.fill(typed);
    await expect(page.locator('[data-save-state]')).toHaveAttribute('data-current', 'unsaved');

    await media.click();
    await expect(stay).toBeFocused();
    await expectNoAxeViolations(page, { label: 'the question', dark: true });
    await stay.click();
    await expect(question).toBeHidden();
    await expect(title).toHaveValue(typed);
    await expect(media).toBeFocused();
    await back.click();
    await page.keyboard.press('Escape');
    await expect(question).toBeHidden();
    await expect(title).toHaveValue(typed);
    // A link further down the page keeps the page, so it has nothing to ask.
    await page.locator('.admin-skip').press('Enter');
    await expect(page).toHaveURL(`${edit}#admin-main`);
    await expect(question).toBeHidden();
    await back.click();
    await leave.click();
    await expect(page).toHaveURL(/\/content\?type=page#item-/);

    // The settings: the language of the content is a form, and its button says which one.
    await page.goto('/admin/probe/site?section=chrome');
    const footer = page.locator('#site-footer-nl');
    const before = await footer.inputValue();
    const english = page.locator('.admin-content-locale button[value="en"]:visible');
    await footer.fill(typed);
    await english.click();
    await stay.click();
    await expect(footer).toHaveValue(typed);
    await expect(english).toHaveAttribute('aria-pressed', 'false');
    await english.click();
    await leave.click();
    await expect(english).toHaveAttribute('aria-pressed', 'true');
    await expect(footer).toHaveValue(before);
    expect(byBrowser, 'questions of the browser').toEqual([]);
  });
}
