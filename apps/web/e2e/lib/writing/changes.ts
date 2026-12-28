// Someone corrects running text that is online. Every way they do it is an unsaved change: the
// publication button turns, its panel puts the text online and leaving asks first. All of that
// follows one mark on the form, proven in `../content-admin/publication-button.ts`; here is what
// has to set it. A typed letter does by the browser's own `input` event, but taking words out,
// cutting and formatting are the editor's work and fire none (`WritingSurface.svelte`).
// Rejected: a test per way, each with its own login and its own run in the budget (`MAX_RUNS`).
import { randomUUID } from 'node:crypto';
import { ContentDocumentInput, systemPrincipal, useCases } from '@mycel/core';
import { expect, type Locator } from '@playwright/test';
import { publicationButton } from '../content-admin/publication-button';
import { block, chosen, editorReady } from '../editor';
import { test } from '../evidence/page';
import { tenantId, withInvoker } from '../invoker';
import { login } from '../login';
import { onlyA11y } from '../project';
import { openPublication } from '../publication';

const SITE = 'http://probe.localhost:4173';
const KEPT = 'Deze zin blijft staan.';
const GONE = 'Deze zin moet eruit.';

/** An item with a paragraph per sentence: where it is edited and, online, where it is read. */
async function item(type: 'article' | 'page', ...sentences: string[]) {
  const site = systemPrincipal(await tenantId(), 'e2e');
  const slug = `correctie-${type}-${randomUUID()}`;
  const content = sentences.map((text) => ({
    type: 'paragraph',
    content: [{ type: 'text', text }],
  }));
  const document = ContentDocumentInput.parse({
    type,
    defaultLocale: 'nl',
    locales: ['nl'],
    title: { nl: 'Een correctie' },
    blocks: content.length
      ? [{ type: 'rich-text', version: 1, props: { content: { nl: { type: 'doc', content } } } }]
      : [],
  });
  return withInvoker(async (invoker) => {
    const { item, revision } = await invoker.run(useCases.createItem, site, { slug, document });
    if (content.length)
      await invoker.run(useCases.publishItem, site, {
        itemId: item.id,
        revisionId: revision.id,
        locale: 'nl',
      });
    return {
      edit: `/admin/probe/content/${item.id}`,
      url: `${SITE}/${type === 'article' ? 'articles/' : ''}${slug}`,
    };
  });
}

export function writingChanges() {
  test('words taken out, cut or formatted are unsaved, opening and clicking are not', async ({
    page,
    request,
  }) => {
    onlyA11y('the writer needs JavaScript');
    const empty = await item('article');
    const article = await item('article', KEPT, GONE);
    const text = await item('page', KEPT, GONE);
    const writer = page.locator('.writing-surface .ProseMirror').first();
    const last = writer.locator('p').last();
    const sentence = () => chosen(writer, () => last.selectText());
    const word = () => chosen(writer, () => last.dblclick({ position: { x: 12, y: 10 } }));
    const tool = (name: string): Locator =>
      page.getByRole('toolbar', { name: 'Tekstopmaak' }).getByRole('button', { name, exact: true });

    let asked = false;
    page.on('dialog', (dialog) => {
      asked = dialog.type() === 'beforeunload';
      void dialog.accept();
    });
    /** Leaves for `edit`, and says whether the browser asked first. */
    const leaveFor = async (edit: string) => {
      asked = false;
      await page.goto(edit);
      await editorReady(page);
      return asked;
    };

    await login(page, empty.edit);
    await editorReady(page);
    await writer.click();
    await expect(writer).toBeFocused();
    expect(await leaveFor(article.edit), 'an empty article, clicked').toBe(false);
    await sentence();
    await publicationButton(page, 'Gepubliceerd', 'rest');
    expect(await leaveFor(article.edit), 'a sentence only selected').toBe(false);

    const ways: [string, () => Promise<void>][] = [
      ['a sentence taken out', () => sentence().then(() => writer.press('Backspace'))],
      ['a word taken out', () => word().then(() => writer.press('Delete'))],
      ['a sentence cut', () => sentence().then(() => writer.press('ControlOrMeta+x'))],
      ['a word made bold', () => word().then(() => writer.press('ControlOrMeta+b'))],
      ['a list made in the bar', () => last.click().then(() => tool('Opsomming').click())],
    ];
    for (const [way, change] of ways)
      await test.step(way, async () => {
        await change();
        await publicationButton(page, 'Wijzigingen publiceren…', 'action');
        expect(await leaveFor(article.edit), 'leaving asks first').toBe(true);
      });

    // From the panel to the site, in an article and in a text block of a page.
    for (const { edit, url } of [article, text])
      await test.step(url, async () => {
        await leaveFor(edit);
        if (edit === text.edit) await block(page, 1);
        await sentence();
        await writer.press('Backspace');
        await openPublication(page);
        await page
          .locator('#publication-nl')
          .getByRole('button', { name: 'Wijzigingen publiceren', exact: true })
          .click();
        await expect(page).toHaveURL(/\?done=publish&/);
        const live = await (await request.get(url)).text();
        expect(live).toContain(KEPT);
        expect(live).not.toContain(GONE);
      });
  });
}
