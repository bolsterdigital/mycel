// An image from the image editor to Media (MY-346; docs/reference/media.md § Images from the image
// editor). The editor is played by a page on its configured origin, so the browser itself decides
// what the opener policy, `event.source` and `event.origin` are worth. Shown: only this page keeps
// the link to a window it opens; a message from another origin, another window or about another
// project changes nothing; the same export key gives one item; and after an expired session the
// same export works once the operator logged in again in another tab, without a reload here.
// Without JavaScript the page says what to do instead.
// Rejected: starting the real editor in the gate, a private repository with a login of its own;
// that run is done by hand at delivery.
import { randomUUID } from 'node:crypto';
import { systemPrincipal, useCases } from '@mycel/core';
import { expect, type Page } from '@playwright/test';
import { expectNoAxeViolations } from '../axe';
import { tenantId, withInvoker } from '../invoker';
import { layoutGate, NARROW, setTextSize } from '../layout';
import { login } from '../login';
import { isA11y } from '../project';

const PAGE = '/admin/probe/media/create/window';
const EDITOR = 'https://image-creator.test';
const SCHEMA = 'dreamkit.image-export/draft-1';

interface Message {
  kind: string;
  project?: string;
  exportKey?: string;
  title?: string;
  alt?: string;
  /** A name makes the page attach a real PNG under it. */
  name?: string;
}

/** Sends from `editor` to the page that opened it, or with `via` to its opener's opener. */
const post = (editor: Page, message: Message, via: 'opener' | 'grand' = 'opener') =>
  editor.evaluate(
    async ({ schema, message: { name, ...rest }, via }) => {
      const target = via === 'opener' ? window.opener : window.opener.opener;
      let file;
      if (name) {
        const canvas = Object.assign(document.createElement('canvas'), { width: 64, height: 64 });
        canvas.getContext('2d')!.fillRect(0, 0, 32, 64);
        const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done));
        file = new File([blob!], name, { type: 'image/png' });
      }
      target.postMessage({ schema, project: 'pilot-probe', ...rest, ...(file && { file }) }, '*');
    },
    { schema: SCHEMA, message, via }
  );

const answers = (editor: Page) =>
  editor.evaluate(() => (window as unknown as { answers: Record<string, unknown>[] }).answers);

const stored = async (filename: string) => {
  const principal = systemPrincipal(await tenantId(), 'e2e');
  return withInvoker(
    async (invoker) =>
      (await invoker.run(useCases.listMedia, principal, { q: filename, limit: 10 })).items
  );
};

export async function exerciseImageCreator(page: Page) {
  await login(page, '/admin/probe/media');
  await page.getByRole('link', { name: 'Beeld maken' }).click();
  await page.getByRole('link', { name: 'Liever de losse beeldmaker?' }).click();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Beeldmaker in een eigen venster' })
  ).toBeVisible();
  const open = page.getByRole('button', { name: 'Beeldmaker openen' });
  const fallback = page.getByText('Hiervoor is JavaScript nodig.');
  if (!isA11y()) {
    await expect(open).toBeHidden();
    await expect(fallback).toBeVisible();
    await expect(page.getByRole('link', { name: 'Naar Media' })).toBeVisible();
    return;
  }

  await expect(fallback).toBeHidden();

  // The header of this page, and of the pages around it.
  const opener = async (path: string) =>
    (await page.request.get(path)).headers()['cross-origin-opener-policy'];
  expect(await opener(PAGE)).toBe('same-origin-allow-popups');
  for (const path of [
    '',
    '/media',
    '/media/create',
    '/media/video',
    '/media/trash',
    '/content',
    '/site',
    '/leden',
  ])
    expect(await opener(`/admin/probe${path}`), path).toBe('same-origin');

  const context = page.context();
  for (const origin of [EDITOR, 'https://elsewhere.test'])
    await context.route(`${origin}/**`, (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: `<!doctype html><title>Editor</title><script>
          window.answers = [];
          addEventListener('message', (e) => answers.push({ ...e.data, from: e.origin }));
        </script>`,
      })
    );
  const uploads: string[] = [];
  page.on('request', (request) => {
    if (request.url().endsWith('/media/upload')) uploads.push(request.url());
  });

  const popup = page.waitForEvent('popup');
  await open.click();
  const editor = await popup;
  await expect(editor).toHaveURL(`${EDITOR}/projects/pilot-probe`);

  const tag = randomUUID().slice(0, 8);
  const name = `kaart-${tag}.png`;
  const alt = `Een kaart met de tekst ${tag}`;
  const image = {
    kind: 'export',
    exportKey: `${tag}.1.vierkant`,
    title: `Kaart ${tag}`,
    alt,
    name,
  };

  // Every `ready` gets an answer. It also proves what came before it was handled, so each refusal
  // below is followed by one.
  let ready = 0;
  const sync = async () => {
    await post(editor, { kind: 'ready' });
    ready += 1;
    await expect
      .poll(async () => (await answers(editor)).filter((a) => a['kind'] === 'connected').length)
      .toBe(ready);
  };
  await sync();
  await sync();
  expect((await answers(editor))[0]).toEqual({
    schema: SCHEMA,
    project: 'pilot-probe',
    kind: 'connected',
    site: 'probe',
    from: new URL(page.url()).origin,
  });

  // Another project, a title over two lines, no alt text: not ours, or not the contract.
  await post(editor, { ...image, project: 'pilot-other' });
  await post(editor, { ...image, title: 'Twee\nregels' });
  await post(editor, { ...image, alt: ' ' });
  await sync();
  // Another window on the right origin.
  const second = editor.waitForEvent('popup');
  await editor.evaluate((url) => void window.open(url), `${EDITOR}/other`);
  const stranger = await second;
  await stranger.waitForLoadState();
  await post(stranger, image, 'grand');
  await post(stranger, { kind: 'ready' }, 'grand');
  await sync();
  expect(await answers(stranger)).toEqual([]);
  await stranger.close();
  expect(await answers(editor)).toHaveLength(ready);
  expect(uploads).toEqual([]);

  // The right window, twice at once and once more afterwards: one upload, one item, three answers.
  await Promise.all([post(editor, image), post(editor, image)]);
  const told = (kind: string) => async () =>
    (await answers(editor)).filter((a) => a['kind'] === kind).length;
  await expect.poll(told('stored')).toBe(2);
  await post(editor, image);
  await expect.poll(told('stored')).toBe(3);
  expect(uploads).toHaveLength(1);
  const [item, ...more] = await stored(name);
  expect(more).toEqual([]);
  await expect(page.getByRole('status')).toHaveText('Het beeld staat in Media.');
  const link = page.getByRole('link', { name: `Bekijk “Kaart ${tag}” in Media` });
  await expect(link).toHaveAttribute('href', `/admin/probe/media/${item!.id}`);
  await expect(page.getByText(alt, { exact: true })).toBeVisible();

  // The session ends while the editor is open; the same page stores it after a login elsewhere.
  const again = { ...image, exportKey: `${tag}.2.vierkant`, name: `opnieuw-${tag}.png` };
  await context.clearCookies({ name: 'mycel_session' });
  await post(editor, again);
  await expect.poll(told('refused')).toBe(1);
  expect((await answers(editor)).at(-1)).toMatchObject({
    exportKey: again.exportKey,
    reason: 'signed-out',
  });
  await expect(page.getByRole('link', { name: /^Inloggen/ })).toBeVisible();
  const tab = await context.newPage();
  await login(tab, '/admin/probe/media');
  await tab.close();
  await post(editor, again);
  await expect.poll(told('stored')).toBe(4);
  expect(await stored(again.name)).toHaveLength(1);
  await expect(page.getByRole('link', { name: /^Inloggen/ })).toBeHidden();

  // The same window, gone to another origin by itself: a navigation from outside would cut the link.
  const follow = async (url: string) => {
    await editor.evaluate((to) => void location.assign(to), url);
    await editor.waitForURL(url);
  };
  await follow('https://elsewhere.test/');
  await post(editor, { ...image, exportKey: `${tag}.3.vierkant` });
  await post(editor, { kind: 'ready' });
  await follow(`${EDITOR}/projects/pilot-probe`);
  ready = 0;
  await sync();
  expect(uploads).toHaveLength(3);
  await editor.close();

  await expectNoAxeViolations(page, { label: 'image editor page with stored images' });
  await page.setViewportSize(NARROW);
  await setTextSize(page, '200%');
  await layoutGate(page, 'image editor page with stored images');
}
