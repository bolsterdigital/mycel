// The photos of a gallery on the edit screen, from a new block to a stored one: chosen in one visit
// to the library, described one after the other, moved, taken out, refused by the photo's name and
// shown at rest, on a page and in an article. With JavaScript the six files are uploaded in the
// library and the series is described with the keyboard alone; without it the same six are ticked
// there and every step is a button of HTML. Dutch in the one project, English in the other
// (`flowLanguage`), so the grid, a photo's dialog and the library are measured with both catalogs.
// Rejected: a test per step, which logs in and fills a gallery again each time.
import { type Page, expect, test } from '@playwright/test';
import { useCases } from '@mycel/core';
import { fill, plural, ui, type UiKey } from '../../../src/i18n/index.js';
import { callApi } from '../api';
import { expectNoAxeViolations } from '../axe';
import { editorReady, reloadsEditor } from '../editor';
import { expectPixels } from '../images';
import { NARROW, TEXT_SIZES, layoutGate, setTextSize } from '../layout';
import { login } from '../login';
import { flowLanguage, isA11y } from '../project';

const example = useCases.uploadMedia.examples[0]!.input;

/** The parts of the one gallery on the page, by the words an editor reads. */
function partsOf(page: Page) {
  const t = ui(flowLanguage());
  const grid = page.locator('[data-photo-grid]');
  const library = grid.locator('.ui-photo-picker > dialog');
  const tile = (n: number) => grid.locator(`[data-photo="${n - 1}"]`);
  const photo = (n: number) => tile(n).locator(':scope > dialog');
  const button = (key: UiKey, values: Record<string, unknown> = {}) =>
    grid.getByRole('button', { name: fill(t(key), values as Record<string, string>) });
  return {
    t,
    grid,
    library,
    add: library.locator('[data-picker-done]'),
    tile,
    photo,
    button,
    edit: (n: number) => button('admin.block.photos.editOf', { n }),
    alt: (n: number) => photo(n).getByRole('textbox', { name: t('admin.block.field.alt') }),
    done: (n: number) => photo(n).getByRole('button', { name: t('admin.media.picker.done') }),
    more: (n: number) => tile(n).locator('.ui-row-more > summary'),
    /** The files the grid shows, in order. */
    files: () => grid.locator('[data-photo] [data-picker-name]').allTextContents(),
    save: () =>
      reloadsEditor(page, () =>
        page.getByRole('button', { name: t('admin.content.edit.save'), exact: true }).click()
      ),
  };
}
type Parts = ReturnType<typeof partsOf>;

/** Fills an empty gallery with `names`, in that order, in one visit to the library. */
async function chooseAll(page: Page, { t, library, add, button }: Parts, names: string[]) {
  await button('admin.block.photos.choose').click();
  await expect(library.getByRole('checkbox', { name: 'jaarverslag.pdf' })).toHaveCount(0);
  if (isA11y()) {
    const files = names.map((name) => ({
      name,
      mimeType: 'image/png',
      buffer: Buffer.from(example.bytes, 'base64'),
    }));
    // A refused file in the middle keeps its reason and holds up none of the others.
    files.splice(3, 0, { name: 'logo.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<') });
    await library.locator('input[type="file"]').setInputFiles(files);
    await expect(library).toContainText(`logo.svg: ${t('admin.media.error.svg')}`);
    await expect(add).toHaveText(plural(t, 'admin.block.photos.pick.add', names.length));
  } else for (const name of names) await library.getByRole('checkbox', { name }).check();
  await reloadsEditor(page, () => add.click());
}

/** Describes photo 1 and 2, with the keyboard alone where there is a script. */
async function describeTwo(page: Page, { grid, button, tile, photo, edit, alt, done, t }: Parts) {
  const start = button('admin.block.photos.describe');
  await expect(start).toBeFocused();
  if (!isA11y()) {
    await start.click();
    await alt(1).fill('Een boom');
    await done(1).click();
    await edit(2).click();
    await alt(2).fill('Een plein');
    await done(2).click();
    return;
  }
  await page.keyboard.press('Enter');
  await expect(alt(1)).toBeFocused();
  await page.keyboard.type('Een boom');
  await page.keyboard.press('Enter');
  await expect(alt(2)).toBeFocused();
  await page.keyboard.type('Een plein');
  const next = photo(2).getByRole('button', { name: t('admin.block.photos.next') });
  for (let i = 0; i < 9 && !(await next.evaluate((b) => b === document.activeElement)); i++)
    await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(alt(3)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(edit(3)).toBeFocused();
  // The tiles say it before anything is saved.
  await expect(tile(1)).toContainText('Een boom');
  await expect(grid).toContainText(plural(t, 'admin.block.photos.undescribed', 4));
}

/** The grid with a menu open, a photo and the library: axe, then 320 CSS px in both text sizes. */
async function measure(page: Page, { more, edit, photo, button }: Parts) {
  const states: [string, () => Promise<unknown>][] = [
    ['the grid', () => more(2).click()],
    [
      'a photo',
      async () => {
        await edit(2).click();
        const maker = photo(2).locator('.ui-fold:not([open]) > summary');
        if (await maker.count()) await maker.click();
      },
    ],
    ['the library', () => button('admin.block.photos.add').click()],
  ];
  for (const size of [null, ...TEXT_SIZES]) {
    if (size) {
      await page.setViewportSize(NARROW);
      await setTextSize(page, size);
    }
    for (const [name, show] of states) {
      await show();
      if (size) await layoutGate(page, `${name} at ${size}`, '[data-photo-grid]');
      else await expectNoAxeViolations(page, { label: name });
      if (name === 'the grid') {
        // A description may end in an ellipsis on its tile; that it is missing is read whole.
        const cut = page
          .locator('.ui-photo-words.attention > span')
          .evaluateAll(
            (signals) => signals.filter((signal) => signal.scrollWidth > signal.clientWidth).length
          );
        expect(await cut, `signals cut off at ${size}`).toBe(0);
        await more(2).click();
      } else await page.keyboard.press('Escape');
    }
  }
  await page.setViewportSize({ width: 1280, height: 900 });
}

/** Another file for the first photo of the closed, stored gallery: what the gallery has already is
 *  no choice, the description is asked about, and the block shows the new photo once it closes. */
async function replaceFirst(page: Page, { t, tile, photo, edit, done }: Parts) {
  const fold = page.locator('.ui-block-card-fold > summary');
  await fold.click();
  await edit(1).click();
  await photo(1)
    .getByRole('button', { name: t('admin.block.photos.another') })
    .click();
  const files = photo(1).locator('dialog[open]');
  const found = async (name: string) => {
    await files.getByLabel(t('admin.media.picker.search')).fill(name);
    return files.getByRole('radio', { name }).first();
  };
  await expect(await found('bomen.jpg')).toBeDisabled();
  await (await found('water.jpg')).check();
  await files.getByRole('button', { name: t('admin.media.picker.done') }).click();
  await expect(photo(1).getByRole('status')).toHaveText(t('admin.block.photos.replaced'));
  await done(1).click();
  const now = await tile(1)
    .locator(':scope > img')
    .evaluate((img: HTMLImageElement) => img.src);
  await fold.click();
  await expect(page.locator('.ui-photo-strip img').first()).toHaveJSProperty('src', now);
}

export async function exerciseGallery(page: Page): Promise<void> {
  // Every step of the form is a page: some fifteen of them.
  test.setTimeout(60_000);
  const parts = partsOf(page);
  const { t, grid, library, add, tile, photo, button, edit, alt, done, more, files, save } = parts;
  const stamp = `${flowLanguage()}-${Date.now()}`;
  const names = [1, 2, 3, 4, 5, 6].map((n) => `serie-${n}-${stamp}.png`);
  // The library starts with the newest file, so the first photo comes last.
  if (!isA11y())
    for (const filename of [...names].reverse())
      await callApi(page.request, 'media.upload', { ...example, filename });
  const make = async (type: 'page' | 'article', blocks: object[]) => {
    const { item } = await callApi<{ item: { id: string } }>(page.request, 'content.item.create', {
      slug: `galerij-${type}-${stamp}`,
      document: { type, defaultLocale: 'nl', locales: ['nl'], title: { nl: 'Galerij' }, blocks },
    });
    return item.id;
  };
  const itemId = await make('page', []);
  await login(page, `/admin/probe/content/${itemId}`);
  await editorReady(page);
  const type = t('admin.block.type.gallery');
  await page
    .locator('[data-block-picker]')
    .last()
    .getByRole('button', { name: type, exact: true })
    .click();
  const fresh = page.locator('#block-new');
  await expect(fresh.getByRole('heading')).toHaveText(fill(t('admin.block.new'), { type }));
  await editorReady(page);

  // A new gallery asks one thing, and a save without photos says what is missing.
  for (const field of ['textbox', 'combobox'] as const)
    await expect(fresh.getByRole(field)).toHaveCount(0);
  await save();
  const refusal = page
    .getByRole('listitem')
    .filter({ hasText: t('admin.block.issue.tooFewImages') });
  await expect(refusal.first()).toBeVisible();

  await chooseAll(page, parts, names);
  expect(await files()).toEqual(names);
  await expect(grid).toContainText(plural(t, 'admin.block.photos.undescribed', 6));
  await describeTwo(page, parts);

  // Moving and taking out come back on the photo they were about, nothing saved yet.
  const act = async (n: number, key: UiKey) => {
    await more(n).click();
    await reloadsEditor(page, () =>
      tile(n)
        .getByRole('button', { name: t(key) })
        .click()
    );
  };
  await act(2, 'admin.block.photos.earlier');
  expect(await files()).toEqual([names[1], names[0], ...names.slice(2)]);
  await expect(tile(1)).toContainText('Een plein');
  await expect(tile(1).getByRole('button', { name: t('admin.block.photos.later') })).toBeFocused();
  await act(3, 'admin.block.photos.remove');
  await expect(edit(3)).toBeFocused();

  // A second visit: what the gallery has cannot be chosen again, and a search keeps the ticks. The
  // ticks decide the order; without a script the library does, with its newest file first.
  await button('admin.block.photos.add').click();
  await expect(library.getByRole('checkbox', { name: names[0]! })).toBeDisabled();
  const chosen = ['bomen.jpg', 'plein.jpg'];
  for (const name of chosen) {
    if (isA11y()) await library.getByLabel(t('admin.media.picker.search')).fill(name);
    await library.getByRole('checkbox', { name }).first().check();
  }
  if (isA11y()) await expect(add).toHaveText(plural(t, 'admin.block.photos.pick.add', 2));
  await reloadsEditor(page, () => add.click());
  const all = [names[1], names[0], ...names.slice(3), ...(isA11y() ? chosen : chosen.reverse())];
  expect(await files()).toEqual(all);
  await measure(page, parts);

  // Refused by name: the tile says so and the link opens the photo on the field.
  const decorative = photo(1).getByRole('checkbox', { name: t('admin.block.field.decorative') });
  await edit(1).click();
  await decorative.check();
  await done(1).click();
  await save();
  await expect(tile(1)).toContainText(t('admin.block.photos.refused'));
  const field = fill(t('admin.content.issue.photo'), { field: t('admin.block.field.alt'), n: '1' });
  await page.getByRole('link', { name: field }).first().click();
  await expect(alt(1)).toBeVisible();
  if (isA11y()) await expect(alt(1)).toBeFocused();
  await decorative.uncheck();
  await done(1).click();
  await save();

  // Stored in that order with the two descriptions; five photos without one held up nothing.
  const { revision } = await callApi(page.request, 'content.item.get', { itemId });
  const [block] = revision.document.blocks;
  expect(block.props.images).toHaveLength(all.length);
  expect(block.props.images.slice(0, 2).map((image: { alt: object }) => image.alt)).toEqual([
    { nl: 'Een plein' },
    { nl: 'Een boom' },
  ]);
  // At rest both a page and an article show the photos themselves.
  for (const id of [itemId, await make('article', [block])]) {
    await page.goto(`/admin/probe/content/${id}`);
    await editorReady(page);
    const strip = page.locator('.ui-photo-strip');
    await expect(strip).toBeVisible();
    await expect(strip).toContainText(plural(t, 'admin.block.photos.count', all.length));
    expect(await expectPixels(strip.locator('img'), 'a gallery at rest')).toBe(all.length);
    if (id === itemId && isA11y()) await replaceFirst(page, parts);
  }
}
