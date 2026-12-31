// A save leaves the writer on the line they were typing, and a move leaves the block and its button
// below everything that stays at the top. In the article writer and in a newsletter, whose bars
// take a third of a laptop's window: a landing that counted the item bar alone ended under them.
// Rejected: asking whether the line is still in the window. A page that comes back at the block has
// its last paragraph there too when the text is short, a screen away from where it was.

import { type APIRequestContext, type Page, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { callApi } from '../api';
import { editorReady, focusInSight, reloadsEditor } from '../editor';

const heading = (nl: string) => ({ type: 'heading', version: 1, props: { text: { nl } } });
const prose = (paragraphs: number) => ({
  type: 'rich-text',
  version: 1,
  props: {
    content: {
      nl: {
        type: 'doc',
        content: Array.from({ length: paragraphs }, (_, i) => ({
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: `${i + 1}. ${'De raad besprak de plannen voor het plein en de buurt was verdeeld. '.repeat(3).trim()}`,
            },
          ],
        })),
      },
    },
  },
});

const make = async (request: APIRequestContext, blocks: unknown[], more = {}) => {
  const { item } = await callApi<{ item: { id: string } }>(request, 'content.item.create', {
    slug: `same-line-${randomUUID()}`,
    document: {
      type: 'article',
      defaultLocale: 'nl',
      locales: ['nl'],
      title: { nl: 'Besluit over het plein' },
      blocks,
      ...more,
    },
  });
  return item.id;
};

const open = async (page: Page, path: string) => {
  await page.goto(path);
  await editorReady(page);
  await expect(page.locator('.ProseMirror').first()).toBeVisible();
};

/** By keyboard: Playwright scrolls the page before it clicks a button in the sticky bar. */
const saveByKey = (page: Page) => reloadsEditor(page, () => page.keyboard.press('Control+s'));

/** As a click of the mouse: the button takes the focus from the text first. */
const saveByClick = (page: Page) =>
  reloadsEditor(page, () =>
    page.getByRole('button', { name: 'Opslaan', exact: true }).evaluate((button: HTMLElement) => {
      button.focus({ preventScroll: true });
      button.click();
    })
  );

/** Someone types far down an article, saves twice and types on. */
async function typesOn(page: Page, request: APIRequestContext): Promise<void> {
  const id = await make(request, [heading('Vooraf'), prose(24), heading('Tot slot'), prose(4)]);
  await open(page, `/admin/probe/content/${id}`);
  const line = page.locator('.ProseMirror p', { hasText: /^24\. / });
  const top = () => line.evaluate((element) => element.getBoundingClientRect().top);
  // One click behind the last word, as someone who goes on there. Rejected: a click and then a caret
  // set by script, as the editor may read the click last.
  await line.evaluate((element) => element.scrollIntoView({ block: 'center' }));
  const [x, y] = await line.evaluate((element) => {
    const words = document.createRange();
    words.selectNodeContents(element);
    const last = [...words.getClientRects()].at(-1)!;
    return [last.right + 3, last.top + last.height / 2] as const;
  });
  await page.mouse.click(x, y);
  // Not a key before the editor has read that: it would land where the caret was before.
  await expect
    .poll(() =>
      line.evaluate((element) => {
        const { editor } = element.closest('.ProseMirror') as HTMLElement & {
          editor: {
            state: {
              selection: { $head: { parentOffset: number; parent: { textContent: string } } };
            };
          };
        };
        const { parent, parentOffset } = editor.state.selection.$head;
        return (
          parent.textContent === element.textContent && parentOffset === parent.textContent.length
        );
      })
    )
    .toBe(true);
  await page.keyboard.type(' Getypt');
  await expect(line).toContainText('verdeeld. Getypt');
  const was = await top();
  for (const [nth, save] of [
    ['first', saveByKey],
    ['second', saveByClick],
  ] as const) {
    await save(page);
    await expect.poll(async () => Math.abs((await top()) - was), `the ${nth} save`).toBeLessThan(3);
  }
  await page.keyboard.type(' verder');
  await expect(line).toContainText('verdeeld. Getypt verder');
}

/** Someone moves a block of a newsletter down on a small laptop and saves twice. */
async function movesOn(page: Page, request: APIRequestContext): Promise<void> {
  const id = await make(
    request,
    [heading('Deze week'), prose(2), heading('Uit de wijk'), prose(3), heading('Agenda'), prose(4)],
    {
      profile: 'edition',
      delivery: { email: { listId: 'nieuwsbrief', subject: { nl: 'Nieuws uit de wijk' } } },
    }
  );
  await page.setViewportSize({ width: 1024, height: 768 });
  await open(page, `/admin/probe/nieuwsbrief/edities/${id}/inhoud?locale=nl`);
  const moved = page.locator('section.ui-block-card:visible', {
    has: page.locator('.ui-block-card-name', { hasText: 'Uit de wijk' }),
  });
  const name = moved.locator('.ui-block-card-title');
  const inSight = async (what: string) => {
    await expect(moved.locator('.ui-block-card-more > summary'), what).toBeFocused();
    expect(await focusInSight(page), `${what}: the button is in sight`).toBe(true);
    const box = (await name.boundingBox())!;
    const hit = await name.evaluate(
      (element, [x, y]) => element.contains(document.elementFromPoint(x!, y!)),
      [box.x + box.width / 2, box.y + box.height / 2]
    );
    expect(hit, `${what}: the name is in sight`).toBe(true);
    return box.y;
  };
  await moved.locator('details.ui-block-card-more > summary').click();
  await reloadsEditor(page, () =>
    moved.getByRole('button', { name: 'Omlaag', exact: true }).click()
  );
  const was = await inSight('after the move');
  for (const nth of ['first', 'second']) {
    await saveByKey(page);
    expect(Math.abs((await inSight(`after the ${nth} save`)) - was)).toBeLessThan(2);
  }
}

export async function exerciseSameLine(page: Page, request: APIRequestContext): Promise<void> {
  await typesOn(page, request);
  await movesOn(page, request);
}
