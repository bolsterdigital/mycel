// Someone copies a passage with a quote or an image between its paragraphs, or pastes a text with a
// quote in it, and it has to stand where the cursor is and save. The clipboard names a card by its
// id only: the save refused the second card with one id, and the first one went empty on the screen.
// Every place of the cursor is proven without a browser, in `src/lib/editor/paste/blocks.test.ts`.
// Rejected: a test of its own, with its own login and run in the budget (`MAX_RUNS`).
import { type APIRequestContext, type Page, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import {
  chosen,
  editorReady,
  openWriter,
  pasteText,
  reloadsEditor,
  setFoldedField,
  storedBlocks,
} from '../editor';
import { expectNoAxeViolations } from '../axe';
import { test } from '../evidence/page';

const doc = (...lines: string[]) => ({
  type: 'doc',
  content: lines.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })),
});

export async function cardsCopied(page: Page, request: APIRequestContext) {
  // `openWriter` signs in, which takes someone who is not signed in yet.
  await page.context().clearCookies();
  const id = await openWriter(
    page,
    request,
    [
      {
        type: 'rich-text',
        version: 1,
        props: { content: { nl: doc('Een', 'Twee'), en: doc('One', 'Two') } },
      },
      {
        type: 'quote',
        version: 1,
        props: { text: { nl: 'Citaat', en: 'Quote' }, attribution: { name: 'Bron' } },
      },
      {
        type: 'rich-text',
        version: 1,
        props: { content: { nl: doc('Drie', 'Vier'), en: doc('Three', 'Four') } },
      },
    ],
    ['nl', 'en']
  );
  await editorReady(page);
  const writer = page.locator('.writing-surface .ProseMirror').first();
  const cards = writer.locator('.editor-card');
  const lines = writer.locator('.editor-prose p');
  const caretBehind = async (text: string) => {
    await writer.evaluate((node, text) => {
      type Found = { isTextblock: boolean; textContent: string };
      const { editor } = node as HTMLElement & {
        editor: {
          state: { doc: { descendants(f: (n: Found, at: number) => void): void } };
          commands: { setTextSelection(at: number): boolean };
          view: { focus(): void };
        };
      };
      let end = 0;
      editor.state.doc.descendants((n, at) => {
        if (n.isTextblock && n.textContent === text) end = at + 1 + text.length;
      });
      editor.commands.setTextSelection(end);
      editor.view.focus();
    }, text);
  };
  const save = async () => {
    await reloadsEditor(page, () => page.keyboard.press('Control+s'));
    await expect(page).toHaveURL(/\?saved/);
  };

  await test.step('a passage copied with its card is a second card, with what its form says', async () => {
    const [, quote] = await storedBlocks(request, id);
    await setFoldedField(page, `b.${quote!.id}.p.text.nl`, 'Nieuw citaat');
    await chosen(writer, () =>
      writer.evaluate((node) => {
        const all = node.querySelectorAll('.editor-prose p');
        getSelection()!.setBaseAndExtent(all[1]!, 0, all[2]!, 1);
      })
    );
    await writer.press('ControlOrMeta+c');
    await caretBehind('Drie');
    await writer.press('ControlOrMeta+v');
    await expect(cards).toHaveCount(2);
    await expect(lines).toHaveText(['Een', 'Twee', 'Drie', 'Twee', 'Drie', 'Vier']);
    // The first card kept its fields; the second says what it is.
    await expect(cards.first().locator('details.block')).toHaveCount(1);
    await expect(cards.last()).toContainText('Citaat, kopie. Bewerken kan na het opslaan.');
    await expectNoAxeViolations(page);
    await save();
    const blocks = await storedBlocks(request, id);
    expect(blocks.map(({ type }) => type)).toEqual([
      'rich-text',
      'quote',
      'rich-text',
      'quote',
      'rich-text',
    ]);
    const [first, second] = blocks.filter(({ type }) => type === 'quote');
    expect(first!.id).toBe(quote!.id);
    expect(second!.id).not.toBe(quote!.id);
    expect(second!.props).toEqual(first!.props);
    expect(second!.props.text).toEqual({ nl: 'Nieuw citaat', en: 'Quote' });
    await expect(cards.locator('details.block')).toHaveCount(2);
  });

  await test.step('from another article only the text comes along, and the screen says so', async () => {
    await caretBehind('Een');
    await pasteText(
      writer,
      `<section data-mycel-prose="" data-block-id="${randomUUID()}"><p>Van elders</p></section>` +
        `<div data-mycel-card="" data-block-id="${randomUUID()}" data-block-type="quote">quote</div>`,
      'text/html'
    );
    await expect(cards).toHaveCount(2);
    await expect(lines.nth(1)).toHaveText('Van elders');
    await expect(page.getByRole('alert')).toHaveText(
      'Een kaart uit de geplakte tekst kwam niet mee. Voeg die hier opnieuw toe.'
    );
    await save();
  });

  await test.step('a pasted text with a quote stands at the cursor', async () => {
    await caretBehind('Van elders');
    await pasteText(
      writer,
      '<p>Plak</p><blockquote><p>Stem</p></blockquote><p>Slot</p>',
      'text/html'
    );
    const order = () =>
      writer.evaluate((node) =>
        [...node.querySelectorAll('.editor-prose p, .editor-card')].map((e) =>
          e.matches('p') ? e.textContent : '-'
        )
      );
    expect((await order()).slice(0, 6)).toEqual(['Een', 'Van elders', 'Plak', '-', 'Slot', 'Twee']);
    await page.getByLabel('Naam voor bronvermelding').fill('Sam');
    await page.getByRole('button', { name: 'Kaart toevoegen' }).click();
    await save();
    expect((await storedBlocks(request, id))[1]!.props.text).toEqual({ nl: 'Stem' });
  });
}
