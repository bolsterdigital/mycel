// The built-in image editor (docs/reference/media.md § Making an image) on two sites of one
// operator, each with a theme, a logo and photos of its own. Shown on what the browser draws and
// what Media holds afterwards: an image is in the own site's colours and both formats arrive at
// their size with the photo's credit; a photo that may not be used never reaches the canvas; an
// id of the other site is a 404; nothing is stored twice; and an expired session, a removed
// membership, a lost connection or a failed credit leaves the design as it was. The admin's
// policy holds without an exception, so a violation anywhere fails the run.
// Without JavaScript the page names the ordinary upload.
import { readFile } from 'node:fs/promises';
import { FakeInputHasher } from '@mycel/core/testing';
import { THEME_PRESETS, systemPrincipal, useCases, type MediaLicence } from '@mycel/core';
import { uploadSiteFontFace } from '@mycel/db';
import { testTenant } from '@mycel/db/testing';
import { expect, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { expectNoAxeViolations } from '../axe';
import { asOwner, withInvoker } from '../invoker';
import { NARROW, layoutGate, setTextSize } from '../layout';
import { login } from '../login';
import { isA11y } from '../project';

const [THEME_A, THEME_B] = [Object.values(THEME_PRESETS)[0]!, Object.values(THEME_PRESETS)[1]!];
const STORE = 'Zet in Media';
const AGAIN = 'Nog een beeld maken';

interface Site {
  id: string;
  slug: string;
  email: string;
}

/** A site with `theme`, for an operator who edits both sites of the test. */
async function site(name: string, email: string, theme: typeof THEME_A): Promise<Site> {
  const slug = `beeld-${name}-${randomUUID().slice(0, 8)}`;
  const { id } = await asOwner((owner) =>
    testTenant(owner, slug, {
      locales: ['nl'],
      platformDomain: process.env['PLATFORM_DOMAIN']!,
    })
  );
  const by = systemPrincipal(id, 'e2e');
  await withInvoker(async (invoker) => {
    await invoker.run(useCases.updateSiteTheme, by, { baseVersion: 0, theme });
    await invoker.run(useCases.inviteMember, by, { email, capabilities: ['tenant:admin'] });
  });
  return { id, slug, email };
}

/** A photo in a site's library, sent as the picker sends it, with these facts. */
async function photo(
  page: Page,
  { id: tenant, slug }: Site,
  name: string,
  facts: { licence?: MediaLicence; access?: 'restricted' }
) {
  const buffer = await sharp({
    create: { width: 1600, height: 1200, channels: 3, background: { r: 200, g: 30, b: 30 } },
  })
    .jpeg()
    .toBuffer();
  const response = await page.request.post(`/admin/${slug}/media/upload`, {
    headers: { origin: new URL(page.url()).origin },
    multipart: { file: { name: `${name}.jpg`, mimeType: 'image/jpeg', buffer } },
  });
  expect(response.status(), name).toBe(201);
  const { id } = (await response.json()) as { id: string };
  await withInvoker((invoker) =>
    invoker.run(useCases.updateMedia, systemPrincipal(tenant, 'e2e'), {
      id,
      credit: { work: null, photographer: `Maker ${name}`, kind: 'photo' },
      source: `Bron ${name}`,
      ...facts,
    })
  );
  return id;
}

/** What the site's library holds under a file name. */
const stored = ({ id }: Site, q: string) =>
  withInvoker(
    async (invoker) =>
      (await invoker.run(useCases.listMedia, systemPrincipal(id, 'e2e'), { q, limit: 10 })).items
  );

/** The colour in the lower right corner, which every layout fills with the primary background. */
const corner = (page: Page) =>
  page.locator('canvas').evaluate((canvas: HTMLCanvasElement) => {
    const at = canvas.getContext('2d')!.getImageData(canvas.width - 4, canvas.height - 4, 1, 1);
    return `#${[...at.data.slice(0, 3)].map((n) => n.toString(16).padStart(2, '0')).join('')}`;
  });

async function choosePhoto(page: Page, name: string) {
  await page.getByRole('button', { name: /^(Beeld kiezen|Vervangen)$/ }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('radio', { name: `${name}.jpg` }).check();
  await dialog.getByRole('button', { name: 'Klaar' }).click();
  await expect(dialog).toBeHidden();
}

const open = (page: Page, { slug }: Site) => page.goto(`/admin/${slug}/media/create`);
/** By role: the canvas repeats a problem with the title as its label. */
const title = (page: Page) => page.getByRole('textbox', { name: 'Titel' });
const store = (page: Page) => page.getByRole('button', { name: STORE });
const says = (page: Page, text: string) =>
  expect(page.getByRole('status').filter({ hasText: text })).toBeVisible();

/** What the browser reports about the page, the policy included; a refused photo answers 422. */
function reports(page: Page): string[] {
  const seen: string[] = [];
  page.on('pageerror', (e) => seen.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().includes('status of 422')) seen.push(m.text());
  });
  return seen;
}

/** Stores one fixed design on a site and gives the pixels of the item Media then holds. */
async function storedPixels(page: Page, on: Site): Promise<Buffer> {
  const before = new Set((await stored(on, 'zelfde-ontwerp')).map((item) => item.id));
  await open(page, on);
  await title(page).fill('Zelfde ontwerp');
  await expect(store(page)).toBeEnabled();
  await store(page).click();
  await says(page, 'Het beeld staat in Media.');
  const made = (await stored(on, 'zelfde-ontwerp')).filter((item) => !before.has(item.id));
  expect(made).toHaveLength(1);
  const facts = await page.request.get(`/admin/${on.slug}/media/create/source?id=${made[0]!.id}`);
  const { url } = (await facts.json()) as { url: string };
  return sharp(await (await page.request.get(url)).body())
    .raw()
    .toBuffer();
}

/** The uploaded fonts the page loaded for the canvas. */
const ownFaces = (page: Page) =>
  page.evaluate(() =>
    [...document.fonts]
      .filter((face) => face.status === 'loaded' && face.family.startsWith('dk-font-'))
      .map((face) => face.family)
  );

async function start(page: Page) {
  const email = `beeld-${randomUUID().slice(0, 8)}@probe.test`;
  const [a, b] = [await site('a', email, THEME_A), await site('b', email, THEME_B)];
  await login(page, `/admin/${a.slug}/media`, email);
  return { a, b };
}

export async function exerciseImageEditor(page: Page) {
  const { a, b } = await start(page);
  await page.getByRole('link', { name: 'Beeld maken' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Beeld maken' })).toBeVisible();
  if (!isA11y()) {
    await expect(page.getByText('dan staat JavaScript uit')).toBeVisible();
    await page.getByRole('link', { name: 'Naar Media' }).click();
    await expect(page).toHaveURL(new RegExp(`/admin/${a.slug}/media$`));
    return;
  }
  const seen = reports(page);
  const free = await photo(page, a, 'vrij', { licence: { code: 'cc-by-sa' } });
  await photo(page, a, 'gesloten', { licence: { code: 'cc-by-nd' } });
  await photo(page, a, 'afgeschermd', { access: 'restricted' });
  await photo(page, a, 'onbekend', {});
  const foreign = await photo(page, b, 'elders', { licence: { code: 'own-work' } });

  const response = await open(page, a);
  expect(response!.headers()['cross-origin-opener-policy']).toBe('same-origin');
  await says(page, 'Vul een titel in.');
  await expect(store(page)).toBeDisabled();
  await expectNoAxeViolations(page, { label: 'image editor, empty', dark: true });

  // The colour layout, in this site's colours; the download is the same picture.
  await title(page).fill('Meer groen in de straat');
  await expect(store(page)).toBeEnabled();
  expect(await corner(page)).toBe(THEME_A.palettes.light.primary.background.toLowerCase());
  await page.getByRole('radio', { name: 'Donker' }).check();
  await expect
    .poll(() => corner(page))
    .toBe(THEME_A.palettes.dark.primary.background.toLowerCase());
  await page.getByRole('radio', { name: 'Licht' }).check();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download PNG' }).click();
  const file = await sharp(await readFile(await (await download).path())).metadata();
  expect([file.format, file.width, file.height]).toEqual(['png', 1080, 1080]);

  // Photos that may not be used, and one that asks first.
  await page.getByRole('radio', { name: 'Foto met tekst' }).check();
  const alert = page.locator('.photo-source [role=alert]');
  await choosePhoto(page, 'gesloten');
  await expect(alert).toContainText('CC BY-ND');
  await choosePhoto(page, 'afgeschermd');
  await expect(alert).toContainText('afgeschermd');
  await expect(store(page)).toBeDisabled();
  await expectNoAxeViolations(page, { label: 'image editor, photo refused', dark: true });
  await choosePhoto(page, 'onbekend');
  const confirm = page.getByRole('checkbox', { name: 'Ik mag deze foto bewerken en publiceren' });
  await expect(confirm).toBeVisible();
  await expect(store(page)).toBeDisabled();
  await confirm.check();
  await expect(store(page)).toBeEnabled();
  await confirm.uncheck();
  await expect(store(page)).toBeDisabled();

  // Both formats, each with the credit of the photo, and one item per image.
  await choosePhoto(page, 'vrij');
  await expect(page.locator('[data-photo-facts]')).toContainText('Maker vrij');
  await expect(page.locator('[data-photo-facts]')).toContainText('CC BY-SA 4.0');
  // The picker names the photo, so the package does not; the alt text is named by its label alone.
  const editor = page.locator('[data-image-editor]');
  await expect(editor.getByText('vrij.jpg').filter({ visible: true })).toHaveCount(1);
  const alt = editor.getByRole('textbox', { name: 'Alt-tekst', exact: true });
  await expect(alt).toHaveAccessibleDescription(/\S/);
  for (const [format, height] of [
    ['Vierkant (1:1)', 1080],
    ['Staand (4:5)', 1350],
  ] as const) {
    const words = `Groen ${height} ${a.slug}`;
    await page.getByRole('radio', { name: format }).check();
    await title(page).fill(words);
    await expect(store(page)).toBeEnabled();
    await store(page).dblclick();
    await says(page, 'Het beeld staat in Media.');
    const items = await stored(a, `groen-${height}`);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      width: 1080,
      height,
      access: 'public',
      source: 'Bron vrij',
      licence: { code: 'cc-by-sa' },
      credit: { photographer: 'Maker vrij' },
    });
    const link = page.getByRole('link', { name: `Bekijk “${words}” in Media` });
    await expect(link).toHaveAttribute('href', `/admin/${a.slug}/media/${items[0]!.id}`);
    await expect(page.locator(`[id="alt-${items[0]!.id}"]`)).toHaveText(words);
    await expect(page.locator(`[id="alt-${items[0]!.id}-copy"]`)).toBeVisible();
  }
  await expectNoAxeViolations(page, { label: 'image editor, stored', dark: true });
  await page.setViewportSize(NARROW);
  await setTextSize(page, '200%');
  await layoutGate(page, 'image editor, photo and stored images');
  for (const name of [AGAIN, 'Download PNG']) {
    const box = (await page.getByRole('button', { name }).boundingBox())!;
    expect(Math.min(box.width, box.height), name).toBeGreaterThanOrEqual(44);
  }
  await setTextSize(page, '100%');
  await page.getByRole('button', { name: AGAIN }).press('Enter');
  await expect(title(page)).toBeFocused();
  await expect(title(page)).toHaveValue('');

  // The other site: its own colours, and none of its photos here.
  const source = (id: string) => `/admin/${a.slug}/media/create/source?id=${id}`;
  expect((await page.request.get(source(free))).status()).toBe(200);
  expect((await page.request.get(source(foreign))).status()).toBe(404);
  const origin = await page.request.post(`/admin/${a.slug}/media/create/origin`, {
    headers: { origin: new URL(page.url()).origin },
    multipart: { id: free, source: foreign },
  });
  expect(origin.status()).toBe(404);
  await open(page, b);
  await title(page).fill('Elders');
  await expect(store(page)).toBeEnabled();
  expect(await corner(page)).toBe(THEME_B.palettes.light.primary.background.toLowerCase());
  expect(seen).toEqual([]);
}

/** The ways storing goes wrong; every one keeps the design, and none makes a second item. */
export async function exerciseImageEditorFailures(page: Page) {
  const { a, b } = await start(page);
  await photo(page, a, 'vrij', { licence: { code: 'own-work' } });
  await open(page, a);
  const words = `Blijft staan ${a.slug}`;
  await title(page).fill(words);
  await page.getByRole('radio', { name: 'Foto met tekst' }).check();
  await choosePhoto(page, 'vrij');
  await expect(store(page)).toBeEnabled();
  const kept = async () => {
    await expect(title(page)).toHaveValue(words);
    await expect(store(page)).toBeEnabled();
  };

  let uploads = 0;
  await page.route('**/media/upload', (route) => {
    uploads += 1;
    return route.abort();
  });
  await store(page).click();
  await says(page, 'Kijk eerst in Media');
  await kept();
  expect(uploads).toBe(1);
  await page.unroute('**/media/upload');

  await page.context().clearCookies({ name: 'mycel_session' });
  await store(page).click();
  await says(page, 'Je bent uitgelogd.');
  await expect(page.getByRole('link', { name: /^Inloggen/ })).toBeVisible();
  await kept();
  await expectNoAxeViolations(page, { label: 'image editor, logged out' });
  const tab = await page.context().newPage();
  await login(tab, `/admin/${a.slug}/media`, a.email);
  await tab.close();

  // Stored, but the credit is not: the row says so and repairs it without a second image.
  await page.route('**/media/create/origin', (route) => route.abort());
  await store(page).click();
  await says(page, 'Het beeld staat in Media.');
  await expect(page.getByText('nog niet overgenomen')).toBeVisible();
  await page.unroute('**/media/create/origin');
  await page.getByRole('button', { name: 'Opnieuw overnemen' }).click();
  await expect(page.getByText('zijn overgenomen')).toBeFocused();
  const items = await stored(a, 'blijft-staan');
  expect(items).toHaveLength(1);
  expect(items[0]).toMatchObject({ source: 'Bron vrij', licence: { code: 'own-work' } });

  // The membership goes while the page is open.
  await title(page).fill(`${words} later`);
  await expect(store(page)).toBeEnabled();
  await withInvoker(async (invoker) => {
    const by = systemPrincipal(a.id, 'e2e');
    const { members } = await invoker.run(useCases.listMembers, by, {});
    const { operatorId } = members.find((m) => m.email === a.email)!;
    // A site keeps one administrator, so another one comes first.
    await invoker.run(useCases.inviteMember, by, {
      email: `rest-${a.email}`,
      capabilities: ['tenant:admin'],
    });
    await invoker.run(useCases.removeMember, by, { operatorId });
  });
  await store(page).click();
  await says(page, 'geen toegang meer');
  await expect(page.getByRole('button', { name: 'Download PNG' })).toBeEnabled();
  expect(await stored(a, 'later')).toEqual([]);
  expect((await open(page, a))!.status()).toBe(403);

  // A site with a font of its own: the editor opens at once and the stored image is drawn in it,
  // so the same design in the catalogue font is another picture.
  const seen = reports(page);
  const inCatalogue = await storedPixels(page, b);
  expect(await ownFaces(page)).toEqual([]);
  const bytes = await readFile(
    new URL('../../../static/fonts/poppins/poppins-latin-700.woff2', import.meta.url)
  );
  await asOwner((owner) =>
    uploadSiteFontFace(
      owner,
      b.id,
      {
        family: {
          role: 'heading',
          family: 'Eigen Letter',
          category: 'sans',
          licence: { holder: 'Site', source: 'Foundry', domains: ['example.org'] },
        },
        weight: 700,
        style: 'normal',
        bytes: new Uint8Array(bytes),
        replaceFamily: false,
      },
      { actorId: 'e2e', hasher: new FakeInputHasher() },
      () => {}
    )
  );
  const inOwnFont = await storedPixels(page, b);
  expect(await ownFaces(page)).toEqual([expect.stringMatching(/^dk-font-heading-700-normal-/)]);
  expect(inOwnFont.equals(inCatalogue)).toBe(false);
  await expect(page.getByText('de eigen letter van jullie site')).toBeVisible();
  await expectNoAxeViolations(page, { label: 'image editor, own font', dark: true });
  await page.setViewportSize(NARROW);
  await setTextSize(page, '200%');
  await layoutGate(page, 'image editor, own font');
  expect(seen).toEqual([]);
}
