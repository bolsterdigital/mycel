// The photos of a gallery on the edit screen, from a new block to a stored one: chosen in one visit
// to the library, described one after the other, moved, taken out, refused by the photo's name and
// shown at rest, on a page and in an article. With JavaScript the six files are uploaded in the
// library, the series is described with the keyboard alone and a photo is dragged by mouse and by
// finger; without it the same six are ticked there and every step is a button of HTML. Dutch in the
// one project, English in the other (`flowLanguage`), so the grid, a photo's dialog and the library
// are measured with both catalogs. Files dropped on photos: `dropOnPhotos`, from media.spec.ts.
// Rejected: a test per step, which logs in and fills a gallery again each time.
import { type Locator, type Page, type Route, expect, test } from '@playwright/test';
import { BLOCK_DEFINITIONS, GALLERY_ROWS, useCases } from '@mycel/core';
import { fill, plural, ui, type UiKey } from '../../../src/i18n/index.js';
import { callApi } from '../api';
import { expectNoAxeViolations } from '../axe';
import { editorReady, reloadsEditor } from '../editor';
import { expectPixels } from '../images';
import { dragLeft, dropOn, pngFile } from '../media/drops';
import { NARROW, TEXT_SIZES, layoutGate, setTextSize } from '../layout';
import { login } from '../login';
import { flowLanguage, isA11y } from '../project';

const example = useCases.uploadMedia.examples[0]!.input;

/** The parts of the one gallery on the page, or in `within`, by the words an editor reads. */
function partsOf(page: Page, within = 'body') {
  const t = ui(flowLanguage());
  const grid = page.locator(`${within} [data-photo-grid]`);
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
    image: (n: number) => tile(n).locator(':scope > img'),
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

type Point = { x: number; y: number };
/** The middle of an element in the window. */
async function middle(at: Locator): Promise<Point> {
  const box = (await at.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** Puts the grid at `y` in the window. */
const stand = ({ grid }: Parts, y: number) =>
  grid.evaluate((element, y) => scrollBy(0, element.getBoundingClientRect().top - y), y);

/** Takes photo `from` with the mouse and holds it over the place of photo `to`. */
async function hold(page: Page, parts: Parts, from: number, to: number, y = 100) {
  await stand(parts, y);
  const [at, over] = [await middle(parts.image(from)), await middle(parts.image(to))];
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(over.x, over.y, { steps: 5 });
  await expect(parts.grid).toHaveAttribute('data-sorting', '');
  return { at, over };
}

/** A photo dragged by mouse, and by its dots under a finger, ends where the buttons would put it,
 *  with its words and the focus. A drag that is broken off moves nothing and opens nothing, and
 *  near the edge of the window the page scrolls along. */
async function dragPhotos(page: Page, parts: Parts) {
  const { grid, tile, image, photo, edit, files } = parts;
  const names = await files();
  const scrolled = () => page.evaluate(() => scrollY);
  // Broken off: with Escape at the edge of a low window, and let go where it came from.
  await page.setViewportSize({ width: 1280, height: 500 });
  const { over } = await hold(page, parts, 1, 3);
  const before = await scrolled();
  await page.mouse.move(over.x, 490);
  await expect.poll(scrolled).toBeGreaterThan(before + 20);
  await page.keyboard.press('Escape');
  await expect(grid).not.toHaveAttribute('data-sorting');
  await page.mouse.up();
  await page.setViewportSize({ width: 1280, height: 900 });
  const { at } = await hold(page, parts, 1, 3);
  await page.mouse.move(at.x + 4, at.y, { steps: 3 });
  await page.mouse.up();
  await expect(grid).not.toHaveAttribute('data-sorting');
  // Nothing was sent and nothing opened: this page still opens the photo on a plain press.
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await page.mouse.click(at.x, at.y);
  await expect(photo(1)).toBeVisible();
  await page.keyboard.press('Escape');
  expect(await files()).toEqual(names);

  await hold(page, parts, 1, 5);
  await reloadsEditor(page, () => page.mouse.up());
  const moved = [...names.slice(1, 5), names[0]!, ...names.slice(5)];
  expect(await files()).toEqual(moved);
  await expect(tile(5)).toContainText('Een plein');
  await expect(edit(5)).toBeFocused();

  // A finger on the photo scrolls the page; on the dots in its corner it takes the photo along.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true });
  const finger = (type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel', point?: Point) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: point ? [point] : [] });
  const start = await middle(image(5));
  const y = await scrolled();
  await finger('touchStart', start);
  for (const by of [20, 60, 120]) await finger('touchMove', { x: start.x, y: start.y - by });
  await expect.poll(scrolled).toBeGreaterThan(y);
  await expect(grid).not.toHaveAttribute('data-sorting');
  await finger('touchCancel');
  await stand(parts, 100);
  const dots = (n: number) => middle(tile(n).locator('[data-photo-grip]'));
  const [from, to] = [await dots(5), await dots(1)];
  await finger('touchStart', from);
  await finger('touchMove', { x: from.x, y: from.y - 40 });
  await finger('touchMove', to);
  await reloadsEditor(page, async () => void (await finger('touchEnd')));
  expect(await files()).toEqual(names);
  await expect(edit(1)).toBeFocused();
  await cdp.detach();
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
      } else {
        // The foot shows its buttons whole, and leaves at least half of the dialog to what it is of.
        const foot = await page.locator('dialog[open] > .ui-dialog-foot').evaluate((element) => ({
          hidden: element.scrollHeight - element.clientHeight,
          share: element.clientHeight / element.parentElement!.clientHeight,
        }));
        expect(foot.hidden, `the foot of ${name} at ${size}`).toBeLessThanOrEqual(1);
        expect(foot.share, `the foot of ${name} at ${size}`).toBeLessThanOrEqual(0.5);
        await page.keyboard.press('Escape');
      }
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
  if (isA11y()) await dragPhotos(page, parts);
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
  if (!isA11y()) return;
  // A new block that starts with choosing a photo starts there, an image as a gallery does. It
  // stays there when a script of the page comes later: only then does the browser go to the
  // fragment, and it takes the focus away.
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/_admin/media-picker.js', (route) => held.then(() => route.continue()));
  await page.goto(`/admin/probe/content/${itemId}?insert=image&place=end#block-new`, {
    waitUntil: 'commit',
  });
  const choose = fresh.getByRole('button', { name: t('admin.media.picker.choose'), exact: true });
  await expect(choose).toBeFocused();
  release();
  await editorReady(page);
  await page.waitForLoadState();
  await expect(choose).toBeFocused();
}

type Leftovers = { names: string[]; items: string[] };

/** Files that hang over the edit screen: what it answers, and how they go away again. */
function hanging(page: Page) {
  const panel = page.locator('[data-block-drop]');
  return {
    panel,
    over: async (selector: string, count: number, words: string) => {
      const many = Array.from({ length: count }, (_, n) => pngFile(`x${n}.png`));
      await dropOn(page, selector, many, false);
      await expect(panel).toContainText(words);
    },
    leave: async (selector: string) => {
      await page.keyboard.press('Escape');
      await expect(panel).toBeHidden();
      await dragLeft(page, selector);
    },
  };
}

/**
 * Files dropped on a gallery that has photos already, here the two of a new block, named `pair`,
 * on a page with another gallery: several are added to this one, and one on a photo takes that
 * photo's place, with Undo. What it makes is added to `leftovers`.
 */
export async function dropOnPhotos(
  page: Page,
  pair: string[],
  leftovers: Leftovers
): Promise<void> {
  const { t, grid, tile, photo, edit, alt, done, files } = partsOf(page, '#block-new');
  const { over, leave } = hanging(page);
  const [first, second] = ['0', '1'].map((n) => `#block-new [data-photo="${n}"] > img`);
  await edit(2).click();
  await alt(2).fill('De tweede');
  await done(2).click();

  await over(first!, 2, t('admin.block.photos.dropHere'));
  await expect(grid).toHaveAttribute('data-drop-at', 'gallery');
  await leave(first!);
  const more = ['erbij-a', 'erbij-b', 'ander'].map((name) => `${name}-${pair[0]}`);
  leftovers.names.push(...more);
  const other = more.pop()!;
  await reloadsEditor(page, () => dropOn(page, first!, more.map(pngFile)));
  expect(await files()).toEqual([...pair, ...more]);

  await over(second!, 1, t('admin.block.drop.replace'));
  await expect(tile(2)).toHaveAttribute('data-drop-at', 'replace');
  await expect(grid).not.toHaveAttribute('data-drop-at');
  await leave(second!);
  await dropOn(page, second!, [pngFile(other)]);
  await expect(alt(2)).toBeFocused();
  const status = photo(2).locator('[data-replace-status]');
  await expect(status).toContainText(
    fill(t('admin.block.drop.replacedDescribe'), { filename: other })
  );
  await expect(alt(2)).toHaveValue('');
  await expectNoAxeViolations(page, { label: 'a photo that another file was dropped on' });
  expect((await files())[1]).toBe(other);
  await status.getByRole('button', { name: t('admin.block.undo') }).click();
  await expect(alt(2)).toHaveValue('De tweede');
  expect((await files())[1]).toBe(pair[1]);
  await done(2).click();
  await expect(edit(2)).toBeFocused();
}

/**
 * A full gallery, of `file` as often as it holds, in an article: it says that it is full and takes
 * no more files, but one on a photo still replaces it, and that photo can be dragged, after which
 * the grid stands where it was in the window. The writer around it, which places files dropped in
 * the text itself and drags a card as a whole, leaves all of this alone.
 */
export async function dropOnFullGallery(
  page: Page,
  file: string,
  leftovers: Leftovers
): Promise<void> {
  const parts = partsOf(page);
  const { t, grid, tile, photo, alt, done, files } = parts;
  const { panel, over, leave } = hanging(page);
  const { items } = await callApi<{ items: { id: string }[] }>(page.request, 'media.list', {
    q: file,
  });
  const image = { mediaId: items[0]!.id, decorative: false, alt: { nl: 'Een foto' } };
  const images = Array.from({ length: GALLERY_ROWS }, () => image);
  const { item } = await callApi<{ item: { id: string } }>(page.request, 'content.item.create', {
    slug: `volle-galerij-${Date.now()}`,
    document: {
      type: 'article',
      defaultLocale: 'nl',
      locales: ['nl'],
      title: { nl: 'Vol' },
      blocks: [{ type: 'gallery', version: BLOCK_DEFINITIONS.gallery.version, props: { images } }],
    },
  });
  leftovers.items.push(item.id);
  await page.goto(`/admin/probe/content/${item.id}`);
  await editorReady(page);
  const text = page.locator('.writing-surface');
  await text.locator('.ui-block-card-fold > summary').click();
  const first = '[data-photo="0"] > img';
  await over(first, 2, fill(t('admin.block.photos.full'), { max: String(GALLERY_ROWS) }));
  await expect(grid).toHaveAttribute('data-drop-at', 'gallery');
  await leave(first);
  await dropOn(page, first, [pngFile('x.png'), pngFile('y.png')]);
  await expect(panel).toBeHidden();

  const last = `laatste-${file}`;
  leftovers.names.push(last);
  // Words typed while the file is on its way are about the new photo, and stay.
  const typeFirst = async (route: Route) => {
    await alt(1).fill('Een andere');
    await route.continue();
  };
  await page.route('**/media/upload', typeFirst, { times: 1 });
  await dropOn(page, first, [pngFile(last)]);
  await expect(photo(1).locator('[data-replace-status] button')).toBeVisible();
  await expect(alt(1)).toHaveValue('Een andere');
  await done(1).click();
  await expect(text.locator('fieldset.pending')).toHaveCount(0);
  // The first step on this page, so the browser has no place in the window to go back to.
  await hold(page, parts, 1, 3, 300);
  const top = async () => (await grid.boundingBox())!.y;
  const was = await top();
  // The page that comes back notes itself where the grid is in the first picture it shows.
  await page.addInitScript(() => {
    const look = () => {
      const grid = document.querySelector('[data-photo-grid]');
      if (grid) document.documentElement.dataset.e2eTop = `${grid.getBoundingClientRect().top}`;
      else requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  await reloadsEditor(page, () => page.mouse.up());
  const shown = Number(await page.locator('html').getAttribute('data-e2e-top'));
  expect(Math.abs(shown - was), 'the grid is where it was from the start').toBeLessThan(5);
  expect(Math.abs((await top()) - was), 'the grid stays where it was').toBeLessThan(5);
  expect((await files()).map((name) => name === last)).toEqual(images.map((_, i) => i === 2));
  await expect(tile(3)).toContainText('Een andere');
}
