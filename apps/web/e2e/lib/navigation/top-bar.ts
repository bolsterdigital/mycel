// The bar over every admin screen (docs/architecture/admin-patterns.md § Bar): one row whatever the
// length of the site's name, the same controls in the same place on every screen, words with its
// icons, panels that close when the work goes on, and an edit screen's actions in reach.
// The last of these also in a browser whose own text is set to 200%: a root font size set by a test
// (lib/layout.ts) leaves the media queries in rem where they were, and at that size they decide.
// Rejected: a screenshot comparison, which fails on a font and does not say which rule broke.

import { systemPrincipal, useCases } from '@mycel/core';
import { testTenant } from '@mycel/db/testing';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectNoAxeViolations } from '../axe';
import { asOwner, tenantId, withInvoker } from '../invoker';
import { layoutGate } from '../layout';
import { forwarded, login } from '../login';
import { isA11y } from '../project';

/** One row, its border included; an edit screen has at most two, with one border. */
const ROW = 56;
const NAME = 'Vereniging van bewoners Wilgenpark en de Nieuwe Haven';
const LONG_WORD = 'Natuurbeschermingsorganisatie';
const PHONE = { width: 390, height: 844 };

/** A site with a long name, two languages and a page that is live in the first. */
async function longName(email: string) {
  const slug = `balk-${test.info().project.name}-${Date.now().toString(36)}`;
  const { id } = await asOwner((owner) =>
    testTenant(owner, slug, {
      name: NAME,
      locales: ['nl', 'en'],
      platformDomain: process.env['PLATFORM_DOMAIN']!,
    })
  );
  const by = systemPrincipal(id, 'e2e');
  return withInvoker(async (invoker) => {
    await invoker.run(useCases.inviteMember, by, { email, capabilities: ['tenant:admin'] });
    const { item, revision } = await invoker.run(useCases.createItem, by, {
      slug: 'plein',
      document: {
        type: 'page',
        defaultLocale: 'nl',
        locales: ['nl', 'en'],
        title: { nl: 'Het plein', en: 'The square' },
        blocks: [],
      } as never,
    });
    const live = { itemId: item.id, revisionId: revision.id, locale: 'nl' };
    await invoker.run(useCases.publishItem, by, live);
    return { list: `/admin/${slug}/content?type=page`, edit: `/admin/${slug}/content/${item.id}` };
  });
}

const height = (part: Locator) => part.evaluate((e) => e.getBoundingClientRect().height);

/** The least room above and under a control of this bar: to its edge, or to the control over it. */
const room = (bar: Locator) =>
  bar.evaluate((host) => {
    const edge = host.getBoundingClientRect();
    const boxes = [...host.querySelectorAll('a, button, summary')]
      .filter((control) => {
        const dock = control.closest('.ui-item-bar-dock');
        return control.checkVisibility() && !(dock && getComputedStyle(dock).position === 'fixed');
      })
      .map((control) => control.getBoundingClientRect());
    const under = (box: DOMRect) =>
      boxes.filter((b) => b.top > box.top + 1 && b.left < box.right && box.left < b.right);
    return Math.min(
      ...boxes.flatMap((box) => [
        box.top - edge.top,
        edge.bottom - box.bottom,
        ...under(box).map((next) => next.top - box.bottom),
      ])
    );
  });

/** Lines of the name in sight, and whether all of it is there. */
const nameIn = (row: Locator) =>
  row.locator('.admin-site-name > span').evaluate((name) => ({
    lines: Math.round(name.clientHeight / parseFloat(getComputedStyle(name).lineHeight)),
    whole: name.scrollHeight <= name.clientHeight + 1,
  }));

async function oneRow(page: Page, { list, edit }: { list: string; edit: string }) {
  for (const width of [1440, 1280, 1000])
    for (const path of [list, edit]) {
      const at = `${path === edit ? 'an edit screen' : 'a list'} at ${width}`;
      await page.setViewportSize({ width, height: 720 });
      await page.goto(path);
      const bar = page.locator('.admin-bar');
      // Beside the whole menu an edit screen has no room for one row; an editor starts collapsed.
      const rows = path === edit && (width < 1280 || !isA11y()) ? 2 * ROW : ROW;
      expect(await height(bar), at).toBeLessThanOrEqual(rows);
      const { lines, whole } = await nameIn(bar);
      expect(lines, `the name on ${at}`).toBeLessThanOrEqual(2);
      // The actions of an edit screen come before the end of a long name.
      if (path === list) expect(whole, `the name on ${at}`).toBe(true);
      await layoutGate(page, at, '.admin-bar');
    }
  // The last resort, for a font or a word wider than ours: whole buttons take a line of their own.
  if (isA11y()) {
    await page.setViewportSize({ width: 1280, height: 720 });
    const bar = page.locator('.admin-bar');
    const name = bar.locator('.admin-site-name > span');
    await name.evaluate((text, word) => (text.textContent = word), LONG_WORD);
    expect(await height(bar), 'more than one line').toBeGreaterThan(ROW);
    expect(await room(bar), 'room between those lines').toBeGreaterThanOrEqual(4);
    await layoutGate(page, 'an edit screen with a long word', '.admin-bar');
  }
  // A word breaks with a hyphen where the site's language allows it, whatever the admin speaks.
  const row = page.locator('.admin-sidebar');
  await expect(row.locator('.admin-site-name')).toHaveAttribute('lang', 'nl');
  for (const width of [390, 320])
    for (const name of [NAME, LONG_WORD]) {
      const at = `the row on a phone at ${width}, ${name}`;
      await page.setViewportSize({ width, height: 844 });
      await row
        .locator('.admin-site-name > span')
        .evaluate((text, word) => (text.textContent = word), name);
      expect(await height(row), at).toBeLessThanOrEqual(ROW + 1);
      expect((await nameIn(row)).lines, at).toBeLessThanOrEqual(2);
      await layoutGate(page, at, '.admin-sidebar');
    }
}

/** Where the controls stand that every screen shares. */
const places = (page: Page) =>
  page.locator('.admin-bar').evaluate((bar) =>
    ['.admin-site-name', '.admin-bar-locale', '.admin-bell', '.admin-account'].map((name) => {
      const { left, top } = bar.querySelector(name)!.getBoundingClientRect();
      return `${name} ${Math.round(left)} ${Math.round(top)}`;
    })
  );

async function samePlace(page: Page) {
  await page.setViewportSize({ width: 1280, height: 720 });
  const site = systemPrincipal(await tenantId(), 'e2e');
  const { items } = await withInvoker((invoker) =>
    invoker.run(useCases.listItems, site, { type: 'page', slug: 'signup' })
  );
  await page.goto('/admin/probe');
  // A menu someone opened stays open, on an edit screen too.
  await page.evaluate(() => localStorage.setItem('mycel.admin.nav', 'full'));
  const dashboard = await places(page);
  // People has the longest label in the menu, which is bold there and as wide on every screen.
  for (const path of [
    'content?type=page',
    `content/${items[0]!.id}`,
    'people',
    'leden',
    'nieuwsbrief/edities',
    'profiel',
    'site?section=theme',
  ]) {
    await page.goto(`/admin/probe/${path}`);
    expect(await places(page), path).toEqual(dashboard);
  }
}

async function wordsAndPanels(page: Page) {
  const bell = page.locator('.admin-bar .admin-bell');
  const account = page.locator('.admin-bar .admin-account');
  const avatar = account.locator('summary');
  const word = bell.locator('.admin-bar-word');
  const shown = () => word.evaluate((w) => (w as HTMLElement).offsetWidth > 1);
  expect(await shown(), 'the word at rest').toBe(false);
  await bell.hover();
  expect(await shown(), 'the word under the pointer').toBe(true);
  await word.hover();
  expect(await shown(), 'the pointer on the word').toBe(true);
  if (isA11y()) {
    await page.keyboard.press('Escape');
    expect(await shown(), 'the word after Escape').toBe(false);
  }
  await avatar.click();
  await expect(account.getByRole('link').first()).toBeInViewport({ ratio: 1 });
  await expect(account.getByRole('button')).toBeInViewport({ ratio: 1 });
  if (!isA11y()) return;
  await layoutGate(page, 'the account in the bar', '.admin-bar');
  await expectNoAxeViolations(page, { dark: true });

  // Escape closes it and gives the focus back; going on beside it closes it and leaves the focus.
  await account.getByRole('link').first().focus();
  await page.keyboard.press('Escape');
  await expect(account).not.toHaveAttribute('open');
  await expect(avatar).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(account).toHaveAttribute('open');
  await account.getByRole('button').focus();
  await page.keyboard.press('Tab');
  await expect(account).not.toHaveAttribute('open');
  await avatar.click();
  await page.getByRole('heading', { level: 1 }).click();
  await expect(account).not.toHaveAttribute('open');

  await page.setViewportSize(PHONE);
  const menu = page.locator('.admin-menu');
  await menu.locator(':scope > summary').click();
  await menu.locator('nav a').first().focus();
  await page.keyboard.press('Escape');
  await expect(menu).not.toHaveAttribute('open');
  await expect(menu.locator(':scope > summary')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(menu).toHaveAttribute('open');
  await page.locator('.admin-sidebar').click({ position: { x: 2, y: 2 } });
  await expect(menu).not.toHaveAttribute('open');
}

/** Save and the publication button in a browser whose own text is twice as large. */
async function largeText(page: Page, edit: string) {
  const { origin } = new URL(page.url());
  const browser = await page
    .context()
    .browser()!
    .browserType()
    .launch({ args: ['--blink-settings=defaultFontSize=32'] });
  try {
    const large = await browser.newPage({
      viewport: PHONE,
      extraHTTPHeaders: forwarded(),
      storageState: await page.context().storageState(),
    });
    await large.goto(`${origin}${edit}`);
    await expect(large.locator('#item-edit')).toHaveAttribute('data-edit-screen', '');
    await large
      .locator('.ui-edit-main')
      .evaluate((main: HTMLElement) => (main.style.minBlockSize = '4000px'));
    for (const size of [PHONE, { width: 320, height: 844 }, { width: 1280, height: 720 }]) {
      const at = `200% text at ${size.width} × ${size.height}`;
      await large.setViewportSize(size);
      for (const bar of ['.admin-shell .ui-item-bar', '.admin-sidebar']) {
        await layoutGate(large, at, bar);
        expect(await room(large.locator(bar)), `room in ${bar}, ${at}`).toBeGreaterThanOrEqual(4);
      }
      // Twice as large and still beside each other; only on 320 px may Menu go under the name.
      if (size.width > 320)
        expect(await height(large.locator('.admin-sidebar')), at).toBeLessThanOrEqual(2 * ROW + 1);
      for (const where of [0, 2000, 9999]) {
        await large.evaluate((top) => window.scrollTo(0, top), where);
        for (const action of await large.locator('.ui-item-bar-dock :is(a, button)').all())
          await expect(action, `${at}, scrolled to ${where}`).toBeInViewport({ ratio: 1 });
      }
      const covered = await large.evaluate(() => {
        const box = (part: string) => document.querySelector(part)!.getBoundingClientRect();
        return Math.max(0, box('.ui-item-bar').bottom) + innerHeight - box('.ui-item-bar-dock').top;
      });
      expect(covered / size.height, `${at}: covered`).toBeLessThan(0.4);
      await large.screenshot({ path: test.info().outputPath(`text-200-${size.width}.png`) });
    }
  } finally {
    await browser.close();
  }
}

export async function exerciseTopBar(page: Page, language: string, email: string) {
  const site = await longName(email);
  await login(page, site.list, email, { 'accept-language': language });
  await expect(page.locator('html')).toHaveAttribute('lang', language);
  await oneRow(page, site);
  if (isA11y()) await largeText(page, site.edit);
  await samePlace(page);
  await wordsAndPanels(page);
}
