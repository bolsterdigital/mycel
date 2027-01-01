// The screens of Manage and Settings (docs/architecture/admin-patterns.md § Menu). One <details>
// stands in two places: from 60rem a panel beside the menu, over the page, and on a phone a list in
// the menu. So what has to hold depends on the width. Beside the menu no entry moves, every screen is
// in the window, and the panel closes when the work goes on; in the menu it stays open until you
// close it. Rejected: the position of the panel in px, which a font or a new screen changes while
// nothing is wrong.

import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectNoAxeViolations } from '../axe';
import { layoutGate } from '../layout';
import { isA11y } from '../project';

/** The entry of the menu with these screens under it. */
const entry = (page: Page, label: string) =>
  page
    .locator('.admin-menu .ui-navgroup-disclosure')
    .filter({ has: page.locator('summary', { hasText: new RegExp(`^${label}$`) }) });

/** Opens the screens under an entry, unless they are, and returns them. */
export async function openScreens(page: Page, label: string): Promise<Locator> {
  const group = entry(page, label);
  if ((await group.getAttribute('open')) === null) await group.locator('summary').click();
  await expect(group).toHaveAttribute('open');
  return group.locator('.ui-navgroup-sub');
}

/** Each entry with its screens open, one after the other: a second one closes the first. */
export async function eachScreens(page: Page, check: (label: string) => Promise<void>) {
  for (const summary of await page.locator('.admin-menu .ui-navgroup-disclosure > summary').all()) {
    const label = (await summary.innerText()).trim();
    await openScreens(page, label);
    await expect(page.locator('.admin-menu .ui-navgroup-disclosure[open]')).toHaveCount(1);
    await check(label);
  }
}

/** Where the entries of the menu stand, and by how many px the menu is too high for the window. */
export const menu = (page: Page) =>
  page.locator('.admin-sidebar-scroll').evaluate((scroll) => ({
    over: scroll.scrollHeight - scroll.clientHeight,
    entries: [...scroll.querySelectorAll('.ui-navgroup > ul > li > a, .ui-navgroup summary')].map(
      (row) => {
        const { left, top, right } = row.getBoundingClientRect();
        return [row.textContent!.trim(), left, top, right].join(' ');
      }
    ),
  }));

/** The links in a panel that are not whole in the window, or have something over them. */
export const outOfReach = (screens: Locator) =>
  screens.locator('a').evaluateAll((links) =>
    links
      .filter((link) => {
        const { left, top, right, bottom, width, height } = link.getBoundingClientRect();
        // Rounded: what is scrolled to the edge of the window can end a fraction of a px past it.
        const end = Math.round(bottom);
        const inside = left >= 0 && top >= 0 && right <= innerWidth && end <= innerHeight;
        const hits = [0.05, 0.5, 0.95].map((x) =>
          document.elementFromPoint(left + x * width, top + height / 2)
        );
        return !inside || !hits.every((hit) => link.contains(hit));
      })
      .map((link) => link.textContent!.trim())
  );

/** On a list, signed in as an administrator with the admin in English; ends on Team. */
export async function exerciseSidePanel(page: Page) {
  await page.setViewportSize({ width: 1280, height: 720 });
  const manage = entry(page, 'Manage');
  const summary = manage.locator('summary');
  const team = manage.getByRole('link', { name: 'Team', exact: true });
  await expect(team).toBeHidden();
  const closed = await menu(page);
  expect(closed.over, 'px the menu is too high').toBe(0);
  await summary.click();
  await expect(page).toHaveURL(/\/content\?type=page$/);
  await expect(team).toBeVisible();
  expect(await menu(page), 'the menu with a panel open').toEqual(closed);
  await page.screenshot({ path: test.info().outputPath('side-panel.png') });
  await eachScreens(page, async (label) => {
    expect(await outOfReach(entry(page, label)), `under ${label}`).toEqual([]);
    await layoutGate(page, `the panel of ${label}`, '.admin-sidebar');
  });
  await expect(manage, 'one panel at a time').not.toHaveAttribute('open');

  // From the keyboard, and closed again without going anywhere.
  await summary.focus();
  await page.keyboard.press('Enter');
  await expect(manage).toHaveAttribute('open');
  await page.keyboard.press('Space');
  await expect(manage).not.toHaveAttribute('open');
  await expect(team).toBeHidden();
  if (isA11y()) await exerciseClosing(page, manage);

  await (
    await openScreens(page, 'Manage')
  )
    .getByRole('link', { name: 'Team', exact: true })
    .click();
  await expect(page).toHaveURL(/\/leden$/);
  await expect(manage, 'over the screen you came for').not.toHaveAttribute('open');
  await expect(summary).toHaveAttribute('aria-current', 'true');
  await expect(manage.locator('a[aria-current="page"]')).toHaveText('Team');
  expect((await menu(page)).over, 'px too high on a screen of Manage').toBe(0);
}

/** The panel and its script: what closes it, and beside the menu when that is collapsed. */
async function exerciseClosing(page: Page, manage: Locator) {
  const summary = manage.locator('summary');
  const links = manage.locator('.ui-navgroup-sub a');
  await summary.click();
  await expectNoAxeViolations(page, { dark: true });
  await links.nth(2).focus();
  await page.keyboard.press('Escape');
  await expect(manage).not.toHaveAttribute('open');
  await expect(summary, 'the focus after Escape').toBeFocused();
  await page.keyboard.press('Enter');
  await links.last().focus();
  await page.keyboard.press('Tab');
  await expect(manage, 'after its last link').not.toHaveAttribute('open');
  await expect(entry(page, 'Settings').locator('summary')).toBeFocused();
  await summary.click();
  await page.getByRole('heading', { level: 1 }).click();
  await expect(manage, 'after a press beside it').not.toHaveAttribute('open');

  await page.locator('[data-nav-toggle]').click();
  const root = page.locator('html');
  await expect(root).toHaveAttribute('data-admin-nav', 'rail');
  await summary.click();
  expect(await outOfReach(manage), 'beside the rail').toEqual([]);
  await expect(root, 'a panel leaves the rail').toHaveAttribute('data-admin-nav', 'rail');
  // The panel starts with the word of its icon. The word of another icon stands over the panel.
  expect((await summary.locator('span').boundingBox())!.width).toBeLessThan(2);
  const media = page.locator('.admin-menu').getByRole('link', { name: 'Media' });
  await media.hover();
  expect(
    await media.locator('span').evaluate((word) => {
      const { left, top, width, height } = word.getBoundingClientRect();
      return word.contains(document.elementFromPoint(left + width / 2, top + height / 2));
    }),
    'the word of another icon'
  ).toBe(true);
  await expectNoAxeViolations(page);
  await page.screenshot({ path: test.info().outputPath('side-panel-rail.png') });
  // The account is in the bar: opening it closes the panel and leaves the menu collapsed.
  const account = page.locator('.admin-bar .admin-account');
  await account.locator('summary').click();
  await expect(account).toHaveAttribute('open');
  await expect(manage).not.toHaveAttribute('open');
  await expect(root).toHaveAttribute('data-admin-nav', 'rail');
  await expect(page.getByRole('link', { name: 'Profile', exact: true })).toBeVisible();
  await expectNoAxeViolations(page);
  await page.locator('[data-nav-toggle]').click();
  await expect(root).toHaveAttribute('data-admin-nav', 'full');
  // Chrome keeps a page it leaves and brings it back as it was.
  await summary.click();
  await page.evaluate(() =>
    dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }))
  );
  await expect(manage, 'in a page the browser keeps').not.toHaveAttribute('open');
}

/** On Team with the menu closed: on a phone the same screens stand in the menu. */
export async function exerciseScreensInMenu(page: Page) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('.admin-menu > summary').click();
  const manage = entry(page, 'Manage');
  // With its script the menu opens on where you are.
  if (isA11y()) await expect(manage).toHaveAttribute('open');
  const screens = await openScreens(page, 'Manage');
  await expect(screens.locator('a[aria-current="page"]')).toBeVisible();
  const settings = entry(page, 'Settings').locator('summary');
  expect(
    await settings.evaluate((e) => e.getBoundingClientRect().top),
    'the next entry stands under the screens'
  ).toBeGreaterThan(await screens.evaluate((e) => e.getBoundingClientRect().bottom - 1));
  await page.locator('.admin-menu .admin-account > summary').click();
  await expect(manage, 'going on in the menu').toHaveAttribute('open');
  await settings.click();
  await expect(manage, 'one list at a time').not.toHaveAttribute('open');
  await expect(page.locator('.admin-menu')).toHaveAttribute('open');
}
