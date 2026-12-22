// Paste is part of the article-writing flow: the same writer converts clipboard data and
// submits the one document form. Keep these cases alongside each other within the spec budget.
import { expect } from '@playwright/test';
import { test } from '../evidence/page';
import { article, callApi, requireApi } from '../api';
import { editorReady, pasteText } from '../editor';
import { login } from '../login';
import { onlyA11y } from '../project';

export function writingPaste() {
  test('pasted text keeps its paragraphs and marks, and no stray empty ones', async ({
    page,
    request,
  }) => {
    onlyA11y();
    requireApi();
    await login(page, await article(request));
    const writing = page.locator('.writing-surface .ProseMirror');
    await writing.locator('p').first().click();
    const before = await writing.locator('p').count();
    await pasteText(
      writing,
      '<p>Eerste <strong>alinea</strong>.</p>\n<script>window.pasted = 1</script>\n<p>Tweede alinea.</p>\n',
      'text/html'
    );
    await expect(writing.locator('strong', { hasText: 'alinea' })).toBeVisible();
    await expect(writing.locator('p', { hasText: 'Tweede alinea.' })).toHaveCount(1);
    expect(await writing.locator('p').count()).toBeLessThanOrEqual(before + 2);
    await expect(writing.locator('p:empty, p:has(> br:only-child)')).toHaveCount(0);
    expect(await page.evaluate(() => 'pasted' in window)).toBe(false);
  });

  test('pasted blockquote becomes a structured quote card after attribution', async ({
    page,
    request,
  }) => {
    onlyA11y();
    requireApi();
    const edit = await article(request);
    await login(page, edit);
    const writing = page.locator('.writing-surface .ProseMirror');
    await writing.click();
    await writing.evaluate((element) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/html', '<blockquote><p>Een stem uit de buurt.</p></blockquote>');
      element.dispatchEvent(
        new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData })
      );
    });
    await expect(page.getByRole('heading', { name: 'Geplakt citaat' })).toBeVisible();
    await expect(page.locator('#item-edit')).toHaveAttribute('data-has-unsaved', '');
    await page.getByLabel('Naam voor bronvermelding').fill('Sam');
    await page.getByRole('button', { name: 'Kaart toevoegen' }).click();
    await page.getByRole('button', { name: 'Opslaan', exact: true }).click();
    await expect(page).toHaveURL(/saved/);
    await page.goto(edit);
    await expect(page.locator('details.block')).toHaveCount(2);
    await expect(page.locator('.writing-surface .ui-block-card-title')).toContainText(
      /Quote|Citaat/
    );
  });

  test('pasted plain text is read as text written elsewhere', async ({ page, request }) => {
    onlyA11y();
    requireApi();
    await login(page, await article(request));
    const writing = page.locator('.writing-surface .ProseMirror');
    await writing.locator('p').first().click();
    // A link in the first paste already uses the normal link rules, without waiting for
    // another module to arrive after the writing surface becomes editable.
    await pasteText(writing, '[Voorbeeld](https://example.org)');
    await expect(writing.getByRole('link', { name: 'Voorbeeld' })).toHaveAttribute(
      'href',
      'https://example.org'
    );
    // The characters stay what they are: no toggle swallows them.
    await pasteText(writing, 'snake_case_naam en **open');
    await expect(writing.locator('p', { hasText: 'snake_case_naam en **open' })).toHaveCount(1);
    // And what is recognised takes the same route as pasted HTML.
    await pasteText(writing, '# Kop van elders');
    await expect(writing.getByRole('heading', { name: 'Kop van elders' })).toBeVisible();
    await pasteText(writing, '> Een stem uit de buurt.');
    await expect(page.getByRole('heading', { name: 'Geplakt citaat' })).toBeVisible();
  });

  for (const { locale, type, text, marker } of [
    { locale: 'nl', type: 'text/plain', text: '**Geplakte tekst**', marker: 'Geplakte tekst' },
    {
      locale: 'en',
      type: 'text/html',
      text: '<p><strong>Pasted text</strong></p>',
      marker: 'Pasted text',
    },
  ]) {
    test(`paste alone marks the document unsaved (${locale}, ${type})`, async ({
      page,
      request,
    }) => {
      onlyA11y();
      requireApi();
      const edit = await article(request);
      const read = () => callApi(request, 'content.item.get', { itemId: edit.split('/').at(-1)! });
      const { revision: before } = await read();
      await login(page, `${edit}?locale=${locale}`);
      await editorReady(page);
      const writing = page.locator('.writing-surface .ProseMirror');
      const form = page.locator('#item-edit');
      const state = page.locator('[data-save-state]');
      await writing.locator('p').first().click();
      const original = await writing.innerText();
      await expect(state).toHaveAttribute('data-current', 'none');
      await pasteText(writing, '');
      await pasteText(writing, 'ignored', 'application/octet-stream');
      await expect(writing).toContainText(original);
      await expect(form).not.toHaveAttribute('data-has-unsaved', '');
      await expect(state).toHaveAttribute('data-current', 'none');

      await pasteText(writing, text, type);
      await expect(writing.locator('strong', { hasText: marker })).toBeVisible();
      await expect(form).toHaveAttribute('data-has-unsaved', '');
      await expect(state).toHaveAttribute('data-current', 'unsaved');
      await expect(state.locator('[data-save-live]')).toHaveText('Niet opgeslagen wijzigingen');
      await writing.press('ControlOrMeta+z');
      await expect(writing).toHaveText(original);
      await writing.press('ControlOrMeta+Shift+z');
      await expect(writing).toContainText(marker);

      let asked = false;
      page.once('dialog', (dialog) => {
        asked = dialog.type() === 'beforeunload';
        void dialog.dismiss();
      });
      await page.locator(`a[href$="${edit}/revisions"]`).click();
      await expect.poll(() => asked).toBe(true);
      await expect(writing).toContainText(marker);
      await page.getByRole('button', { name: 'Opslaan', exact: true }).click();
      await expect(page).toHaveURL(/saved/);
      await expect(state).toHaveAttribute('data-current', 'done');
      await page.goto(`${edit}?locale=${locale}`);
      await expect(writing.locator('strong', { hasText: marker })).toBeVisible();
      await expect(state).toHaveAttribute('data-current', 'none');
      const { revision: after } = await read();
      expect(after.id).not.toBe(before.id);
      expect(after.document.blocks.map((block: { id: string }) => block.id)).toEqual(
        before.document.blocks.map((block: { id: string }) => block.id)
      );
      expect(after.document.blocks[0].props.content[locale === 'nl' ? 'en' : 'nl']).toEqual(
        before.document.blocks[0].props.content[locale === 'nl' ? 'en' : 'nl']
      );
      expect(after.document.title).toEqual(before.document.title);
    });
  }
}
