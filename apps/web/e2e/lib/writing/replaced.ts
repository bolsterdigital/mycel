// Someone rewrites an article: all its text typed over, pasted over or cut, or paragraphs copied to
// another place in it. Each of those took the text block out of the writer, or put a second one in,
// and the save refused the whole article for it. A block carries every language, so the other one
// keeps its text here. Which edit leaves which blocks is proven without a browser, in
// `src/lib/editor/article-document.test.ts` and `block-identity.test.ts`; here is the way from the
// keys to the stored article and back.
// Rejected: a test per way, each with its own login and its own run in the budget (`MAX_RUNS`).
import { expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { chosen, editorReady, openWriter, pasteText, reloadsEditor, storedBlocks } from '../editor';
import { test } from '../evidence/page';
import { onlyA11y } from '../project';
import { cardsCopied } from './copied';

const doc = (...lines: string[]) => ({
  type: 'doc',
  content: lines.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })),
});
const prose = (nl: string, en: string) => ({
  type: 'rich-text',
  version: 1,
  props: { content: { nl: doc(nl), en: doc(en) } },
});
const quote = {
  type: 'quote',
  version: 1,
  props: { text: { nl: 'Citaat', en: 'Quote' }, attribution: { name: 'Bron' } },
};
const ENGLISH = doc('First', 'Second');

export function writingReplaced() {
  test('all text typed over, pasted over or cut is saved, and the other language stays', async ({
    page,
    request,
  }) => {
    onlyA11y('the writer needs JavaScript');
    const id = await openWriter(
      page,
      request,
      [prose('Eerste', 'First'), quote, prose('Tweede', 'Second')],
      ['nl', 'en']
    );
    await editorReady(page);
    const kept = (await storedBlocks(request, id))[0]!.id;
    const writer = page.locator('.writing-surface .ProseMirror').first();
    const lines = writer.locator('p');
    const card = writer.locator('.editor-card');
    const everything = async () => {
      await writer.focus();
      await writer.press('ControlOrMeta+a');
    };
    /** Selects whole lines, from the first to the last given. */
    const select = (from: number, to: number) =>
      chosen(writer, () =>
        writer.evaluate(
          (node, [from, to]) => {
            const all = node.querySelectorAll('p');
            getSelection()!.setBaseAndExtent(all[from!]!, 0, all[to!]!, 1);
          },
          [from, to]
        )
      );
    /** By keyboard, as the click of a button would take the caret out of the text. */
    const save = async (content: Record<string, unknown>, ...cards: string[]) => {
      await reloadsEditor(page, () => page.keyboard.press('Control+s'));
      await expect(page).toHaveURL(/\?saved/);
      const [text, ...rest] = await storedBlocks(request, id);
      expect([text!.id, text!.props.content]).toEqual([kept, content]);
      expect(rest.map((block) => block.type)).toEqual(cards);
    };

    await test.step('typed over, after one change of mind', async () => {
      await everything();
      await page.keyboard.type('Nieuw');
      await expect(writer).toHaveText('Nieuw');
      await expect(card).toHaveCount(0);
      await expect(async () => {
        await writer.press('ControlOrMeta+z');
        await expect(card).toHaveCount(1, { timeout: 500 });
      }).toPass();
      await expect(writer.locator('.editor-prose')).toHaveText(['Eerste', 'Tweede']);
      await everything();
      await page.keyboard.type('Nieuw');
      await save({ nl: doc('Nieuw'), en: ENGLISH });
      // And on the same line, as after any save.
      await expect(writer).toBeFocused();
      await page.keyboard.type(' begin');
      await expect(lines).toHaveText(['Nieuw begin']);
    });

    await test.step('pasted over by the text of another article', async () => {
      await everything();
      // As the writer copies it: in the block it stands in there, which this article does not have.
      const copied = '<p>Een</p><p>Twee</p><p>Drie</p>';
      await pasteText(
        writer,
        `<section data-mycel-prose="" data-block-id="${randomUUID()}">${copied}</section>`,
        'text/html'
      );
      await save({ nl: doc('Een', 'Twee', 'Drie'), en: ENGLISH });
      await expect(lines).toHaveText(['Een', 'Twee', 'Drie']);
    });

    await test.step('Enter on an empty line, and paragraphs copied within the text', async () => {
      await select(1, 1);
      await writer.press('Backspace');
      await writer.press('Enter');
      await page.keyboard.type('Midden');
      await expect(lines).toHaveText(['Een', 'Midden', 'Drie']);
      await select(0, 1);
      await writer.press('ControlOrMeta+c');
      await select(2, 2);
      await writer.press('ControlOrMeta+v');
      await save({ nl: doc('Een', 'Midden', 'Een', 'Midden'), en: ENGLISH });
    });

    await test.step('cut, and written again', async () => {
      await everything();
      await writer.press('ControlOrMeta+x');
      await save({ en: ENGLISH });
      await lines.first().click();
      await page.keyboard.type('Opnieuw');
      await save({ nl: doc('Opnieuw'), en: ENGLISH });
    });

    await test.step('pasted over by a text with a quote in it', async () => {
      await everything();
      await pasteText(writer, '<p>Vooraf</p><blockquote><p>Stem</p></blockquote>', 'text/html');
      await expect(lines).toHaveText(['Vooraf']);
      await page.getByLabel('Naam voor bronvermelding').fill('Sam');
      await page.getByRole('button', { name: 'Kaart toevoegen' }).click();
      await save({ nl: doc('Vooraf'), en: ENGLISH }, 'quote');
    });

    await cardsCopied(page, request);
  });
}
