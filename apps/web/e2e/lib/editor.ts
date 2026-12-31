// What the edit-screen specs share: making a page through the "new" form, reaching a block card,
// saving, and waiting until the screen's scripts have run. `newPage` and the block helpers used to
// be copied per describe, which is how the block cards ended up in the wrong spec.
// Rejected: a page object for the whole screen, because the specs mostly use the page itself and
// these few steps are the only ones they repeat.

import { type APIRequestContext, type Locator, type Page, expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { callApi } from './api';
import { login } from './login';
import { isA11y } from './project';

/** With JavaScript: the edit screen's own script has run (`edit-screen.js`). */
export const editScreen = (page: Page): Promise<void> =>
  expect(page.locator('form#item-edit')).toHaveAttribute('data-edit-screen', '');

/**
 * With JavaScript: everything that moves or changes the screen after hydration has run. Three
 * separate signals, because `tabs.js`, `edit-screen.js` and the block chooser start independently;
 * a late `tabs.js` still moved the choices 26 px after the other two. Without
 * JavaScript the document is final. Only for the edit screen of someone who may write.
 */
export async function editorReady(page: Page): Promise<void> {
  if (!isA11y()) return;
  await editScreen(page);
  await expect(page.locator('form#item-edit .ui-tabs:not([data-tabs])')).toHaveCount(0);
  await expect(page.locator('[data-block-picker]:not([data-picker-ready])')).toHaveCount(0);
}

/**
 * Run `submit`, which posts the edit form natively, and wait until the next edit screen is ready.
 * Without the mark, `editorReady` right after the click still sees the old document, which is
 * ready, and the next fill or click lands in a page that is about to go or is not hydrated yet
 * (a duplicate test once typed into a title that still held its old value).
 * Rejected: waiting for a URL, because a refused save comes back on the same address.
 */
export async function reloadsEditor(page: Page, submit: () => Promise<void>): Promise<void> {
  if (!isA11y()) return submit();
  await page.evaluate(() => {
    document.documentElement.dataset.e2eLeaving = '';
  });
  await submit();
  await expect(page.locator('html[data-e2e-leaving]')).toHaveCount(0);
  await editorReady(page);
}

/**
 * Open the edit screen as the server sent it: all the HTML is in and no script has moved anything
 * yet. Returns what lets the scripts go. Both kinds are held: the app's, and the admin modules with
 * a tag of their own. Those run before `DOMContentLoaded`, so waiting for that event measures a
 * page they already changed, and right after `commit` the side column may still be coming in.
 * `nav.js` is not held: it is classic and holds up the HTML itself, to run before the first paint.
 * A later call holds again, as Playwright asks the newest route first.
 */
export async function openUnscripted(page: Page, url: string): Promise<() => void> {
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/(_app\/immutable\/.+|_admin\/(?!nav\.js)[\w-]+)\.js$/, async (route) => {
    await released;
    await route.continue();
  });
  await page.goto(url, { waitUntil: 'commit' });
  await expect.poll(() => page.evaluate(() => document.readyState)).not.toBe('loading');
  return release;
}

/** Make a page in nl and en through the "new" form; returns its edit URL. */
export async function newPage(page: Page, slug: string, title: string, en = `${title} (en)`) {
  await page.goto('/admin/probe/content/new?type=page');
  await page.getByLabel('Slug').fill(slug);
  await page.getByLabel('Titel (nl)').fill(title);
  await page.getByLabel('Titel (en)').fill(en);
  await page.getByRole('button', { name: 'Concept maken' }).click();
  await expect(page).toHaveURL(/\/admin\/probe\/content\/[0-9a-f-]{36}$/);
  // The first click on the new edit screen must not come before its scripts.
  await editorReady(page);
  return new URL(page.url()).pathname;
}

/** A page of its own for one block test; returns its edit URL. */
export function blockPage(page: Page, what: string): Promise<string> {
  const slug = `b-${what}-${test.info().project.name}-${randomUUID()}`;
  return newPage(page, slug, 'Blokkenproef', 'Block test');
}

/** The card of block `n` (1-based): its head holds the block's actions (#66 PR 3). */
export const card = (page: Page, n: number): Locator =>
  page.locator('section.ui-block-card').nth(n - 1);

/** Block `n` (1-based) of the edit page, opened, with its Display and Source folds open. */
export async function block(page: Page, n: number): Promise<Locator> {
  const details = card(page, n).locator('details.block');
  if ((await details.getAttribute('open')) === null)
    await details.locator(':scope > summary').click();
  // Visible ones: what belongs to an image is hidden until one is chosen, for a person too.
  const closed = details.locator(
    'details.ui-block-group:not([open]):visible, details[data-block-alt]:not([open]):visible'
  );
  while ((await closed.count()) > 0) await closed.first().locator(':scope > summary').click();
  return details;
}

/** Sends text through the writer's real paste handler, as a browser clipboard event. */
export const pasteText = (writer: Locator, text: string, type = 'text/plain') =>
  writer.evaluate(
    (element, { source, type }) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData(type, source);
      element.dispatchEvent(
        new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData })
      );
    },
    { source: text, type }
  );

/** The control with the focus shows at its middle: neither off screen nor under the item bar. */
export const focusInSight = (page: Page): Promise<boolean> =>
  page.evaluate(() => {
    const focus = document.activeElement!;
    const { x, y, width, height } = focus.getBoundingClientRect();
    return focus.contains(document.elementFromPoint(x + width / 2, y + height / 2));
  });

/** Opens "More actions" of block `n` (MY-110 A) and returns its card. */
export async function more(page: Page, n: number): Promise<Locator> {
  const menu = card(page, n).locator('details.ui-block-card-more');
  if ((await menu.getAttribute('open')) === null) await menu.locator(':scope > summary').click();
  return card(page, n);
}

/**
 * Save the one edit form after editing block `n` (#66 PR 2: one form, one save). Through
 * `reloadsEditor`: after an earlier save the old screen already has `?saved` and says so, so
 * those two alone pass before the new screen is there.
 */
export async function save(page: Page, n: number): Promise<void> {
  await block(page, n);
  await reloadsEditor(page, () =>
    page.getByRole('button', { name: 'Opslaan', exact: true }).click()
  );
  await expect(page).toHaveURL(/\?saved/);
  await expectSaved(page);
}

/** What was typed reached the server. The bar says so; a plain save has no notice beside it. */
export const expectSaved = (page: Page) =>
  expect(page.locator('[data-save-live]')).toHaveText('Alles opgeslagen');

/**
 * Point button `n` (0-based) inside `scope` at an address: with JavaScript through the target's
 * search, which takes an address on leaving the field; without, the select plus address field.
 */
export async function linkTo(scope: Locator, n: number, url: string): Promise<void> {
  const target = scope.getByRole('combobox', { name: 'Linkt naar' }).nth(n);
  if (isA11y()) {
    await target.fill(url);
    await target.press('Tab');
    await expect(target).toHaveValue(url);
    return;
  }
  await target.selectOption({ label: 'Het adres hieronder' });
  await scope.getByLabel('Adres (URL)').nth(n).fill(url);
}

/** Native fragment switches keep fields in the same form and expose browser validation errors. */
export async function nativeTabNavigation(page: Page, titles: readonly string[]) {
  const nav = page.getByRole('navigation', { name: 'Onderdelen van dit item' });
  await page.locator('#title\\.nl').fill('Native tab input');
  for (const name of titles) {
    await nav.getByRole('link', { name, exact: true }).click();
    await expect(page.getByRole('heading', { level: 2, name, exact: true })).toBeAttached();
    const target = await nav.getByRole('link', { name, exact: true }).getAttribute('href');
    await expect(page.locator(target!)).toBeVisible();
  }
  await nav.getByRole('link', { name: 'Inhoud', exact: true }).click();
  await expect(page.locator('#title\\.nl')).toHaveValue('Native tab input');
  await page.locator('#title\\.nl').fill('');
  await nav.getByRole('link', { name: 'Zoeken en delen', exact: true }).click();
  await page.getByRole('button', { name: 'Opslaan', exact: true }).click();
  await expect(page.locator('#title\\.nl')).toBeVisible();
  await expect(page.locator('#title\\.nl')).toBeFocused();
  await nav.getByRole('link', { name: 'Zoeken en delen', exact: true }).click();
  await expect(page.locator('#item-tabs-findability')).toBeVisible();
}

/** Tabs enhance fragment links; both paths stay within the one unsaved document form. */
export async function showEditorTab(page: Page, name: string): Promise<void> {
  if (isA11y()) await page.getByRole('tab', { name, exact: true }).click();
  else await page.locator('.ui-tabs-list').getByRole('link', { name, exact: true }).click();
}

/**
 * In the writer, select the first card itself (a node selection) and wipe it from the keyboard,
 * as someone who clicked the card's edge and pressed Backspace. Rejected: clicking the edge,
 * which lands in the card's fields as often as on the card.
 */
export async function wipeFirstCard(page: Page): Promise<void> {
  const surface = page.locator('.writing-surface .ProseMirror').first();
  await surface.evaluate((node) => {
    type Doc = { forEach(f: (n: { type: { name: string } }, p: number) => void): void };
    const { editor } = node as HTMLElement & {
      editor: {
        state: { doc: Doc };
        commands: { setNodeSelection(p: number): boolean };
        view: { focus(): void };
      };
    };
    let at = -1;
    editor.state.doc.forEach((child, pos) => {
      if (child.type.name === 'mycelCard' && at < 0) at = pos;
    });
    editor.commands.setNodeSelection(at);
    editor.view.focus();
  });
  await surface.press('Backspace');
  await expect(surface.locator('.editor-card')).toHaveCount(0);
}

/**
 * Select words in `writer` as a person does: the editor has read the selection before the next key.
 * Pressed right after `selectText`, a key can come first. The browser then takes out one letter by
 * itself and reports it, which hides an edit that the editor failed to report.
 */
export async function chosen(writer: Locator, select: () => Promise<void>): Promise<void> {
  await select();
  await expect
    .poll(() =>
      writer.evaluate((node) => {
        const { editor } = node as HTMLElement & {
          editor: { state: { selection: { empty: boolean } } };
        };
        return editor.state.selection.empty;
      })
    )
    .toBe(false);
}

// ProseMirror reads the selection a moment later: a Backspace before that takes one letter, and
// the block keeps its words. Rejected: select all, which takes the cards too.
export async function emptyProse(page: Page) {
  const surface = page.locator('.writing-surface .ProseMirror').first();
  const prose = surface.locator('.editor-prose');
  await expect(prose).toBeVisible();
  await expect(async () => {
    // Select text in the writing host, then address the key to that host. A page-wide
    // Backspace can delete the last character of the textarea filled immediately before it.
    await surface.focus();
    await prose.locator('p').first().selectText();
    await expect(surface).toBeFocused();
    await surface.press('Backspace');
    await expect(prose).toHaveText('', { timeout: 1000 });
  }).toPass();
}

// Sends the edit form as it stands to the unsaved-document route, as the live-preview panel does.
// An article has no live-preview panel yet, so its specs post the unchanged native form themselves.
export async function postDraftPreview(page: Page, itemId: string, site = 'probe', locale = 'nl') {
  await page.locator('[data-live-preview-source]').evaluate(
    (node, { id, site, locale }) => {
      const form = node as HTMLFormElement;
      form.action = `/admin/${site}/preview/draft`;
      for (const [name, value] of [
        ['itemId', id],
        ['previewLocale', locale],
      ]) {
        const input = document.createElement('input');
        input.name = name!;
        input.value = value!;
        form.append(input);
      }
      form.submit();
    },
    { id: itemId, site, locale }
  );
}

/** Articles with specific card and prose positions, read back through the same API. */
export const storedBlocks = async (request: APIRequestContext, itemId: string) =>
  (
    await callApi<{
      revision: {
        document: {
          blocks: {
            id: string;
            type: string;
            props: { text?: { nl?: string }; content?: Record<string, unknown> };
          }[];
        };
      };
    }>(request, 'content.item.get', { itemId })
  ).revision.document.blocks;

export const openWriter = async (
  page: Page,
  request: APIRequestContext,
  blocks: unknown[],
  locales = ['nl']
): Promise<string> => {
  const { item } = await callApi<{ item: { id: string } }>(request, 'content.item.create', {
    // Random: with the time in it, two repeats of one test that start together take the same.
    slug: `writer-gone-${randomUUID()}`,
    document: {
      type: 'article',
      defaultLocale: 'nl',
      locales,
      title: { nl: 'Leeg' },
      blocks,
    },
  });
  await login(page, `/admin/probe/content/${item.id}`);
  await editScreen(page);
  return item.id;
};

// A field in a folded card: the fold hides it from `fill`.
export const setFoldedField = (page: Page, name: string, value: string) =>
  page.locator(`[name="${name}"]`).evaluate((field, text) => {
    (field as HTMLTextAreaElement).value = text as string;
    field.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
