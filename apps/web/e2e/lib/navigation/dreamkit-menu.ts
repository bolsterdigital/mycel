// The menu of the Dreamkit services (docs/architecture/admin-patterns.md § Menu), which the e2e
// installation has on. From 60rem it is a panel under the head of the menu, over the page; on a phone
// its rows are the last of the menu. Checked where it can break: the head holds its place in a box
// that scrolls, and that box would cut off a panel that hangs on it. So every row has to be whole and
// on top, beside the collapsed menu as well, and with the menu and the page scrolled. A press does not
// tell it all: on iPadOS a row is on top in a place where it is not drawn. So also what it hangs on.
// That an installation without it keeps the head it always had is a unit test
// (apps/web/src/lib/admin/ui/dreamkit/menu-head.test.ts), and so are the words and the addresses.
// Rejected: a login and a test of its own. It goes on where another exercise ends.

import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectNoAxeViolations } from '../axe';
import { NARROW, layoutGate, setTextSize } from '../layout';
import { isA11y } from '../project';
import { menu, outOfReach } from './side-panel';

/** The portal, the guides, support and this service. */
const SERVICES = 4;

/** On any screen of a site, signed in, with the menu in full; ends on a phone with the menu open. */
export async function exerciseDreamkitMenu(page: Page, locale: string) {
  const head = page.locator('.dreamkit-menu');
  const trigger = head.locator('summary');
  await page.setViewportSize({ width: 1280, height: 720 });
  const closed = await menu(page);
  expect(closed.over, 'px the menu is too high').toBe(0);
  await trigger.click();
  await expect(head.getByRole('link')).toHaveCount(SERVICES);
  expect(await outOfReach(head), 'under the head').toEqual([]);
  expect(await menu(page), 'the menu with the panel open').toEqual(closed);
  await layoutGate(page, `the services under the head (${locale})`, '.admin-sidebar');
  await page.screenshot({ path: test.info().outputPath(`dreamkit-menu-${locale}.png`) });
  await trigger.click();
  await expect(head, 'after a second press').not.toHaveAttribute('open');
  if (isA11y()) await exerciseWithScript(page, head, locale);

  await page.setViewportSize(NARROW);
  await setTextSize(page, '200%');
  await page.locator('.admin-menu > summary').click();
  await expect(head, 'the head on a phone').toBeHidden();
  const end = page.locator('.admin-menu-end');
  await expect(end.getByRole('link')).toHaveCount(SERVICES);
  await end.evaluate((rows) => rows.scrollIntoView({ block: 'end' }));
  expect(await outOfReach(end), 'at the end of the menu on a phone').toEqual([]);
  await layoutGate(page, `the services at 320px and 200% text (${locale})`, '.admin-sidebar');
  await expectNoAxeViolations(page, { dark: true });
  await page.screenshot({ path: test.info().outputPath(`dreamkit-menu-${locale}-320-200.png`) });
}

/** Whether the box that scrolls can cut the panel off: not in the top layer, nor from outside that box. */
const cutOff = (head: Locator) =>
  head.locator('.dreamkit-menu__panel').evaluate((panel) => {
    const on = (panel as HTMLElement).offsetParent;
    return !panel.matches(':popover-open') && (!on || !!on.closest('.admin-sidebar-scroll'));
  });

/** What closes the panel, and where it stands when something else has moved. */
async function exerciseWithScript(page: Page, head: Locator, locale: string) {
  const trigger = head.locator('summary');
  const rows = head.getByRole('link');
  await trigger.click();
  await expectNoAxeViolations(page, { dark: true });
  await rows.nth(1).focus();
  await page.keyboard.press('Escape');
  await expect(head).not.toHaveAttribute('open');
  await expect(trigger, 'the focus after Escape').toBeFocused();
  await page.keyboard.press('Enter');
  await rows.last().focus();
  await page.keyboard.press('Tab');
  await expect(head, 'after its last link').not.toHaveAttribute('open');
  // The guides open beside the admin, and do not leave the panel over the page you come back to.
  await page.context().route('https://docs.dreamkit.eu/', (route) => route.fulfill({ body: '' }));
  await trigger.click();
  const [guides] = await Promise.all([page.waitForEvent('popup'), rows.nth(1).click()]);
  await guides.close();
  await expect(head, 'after a service').not.toHaveAttribute('open');
  await expect(trigger, 'the focus after a service').toBeFocused();

  // So low that the menu scrolls. What is beside the panel is pressed for real: it must be there.
  await page.setViewportSize({ width: 1280, height: 400 });
  const scrolled = () =>
    page.evaluate(() => {
      const box = document.querySelector('.admin-sidebar-scroll')!;
      box.scrollTo(0, 100);
      scrollTo(0, 100);
      return [box.scrollTop, scrollY];
    });
  for (const view of ['full', 'rail']) {
    await expect(page.locator('html')).toHaveAttribute('data-admin-nav', view);
    await trigger.click();
    expect(Math.min(...(await scrolled())), `${view}: px scrolled`).toBeGreaterThan(0);
    expect((await head.boundingBox())!.y, `${view}: the head`).toBe(0);
    expect(await outOfReach(head), `${view}: scrolled`).toEqual([]);
    expect(await cutOff(head), `${view}: the menu can cut the panel off`).toBe(false);
    await expectNoAxeViolations(page, { label: view });
    await page.screenshot({ path: test.info().outputPath(`dreamkit-menu-${locale}-${view}.png`) });
    await page.mouse.click(1200, 380);
    await expect(head, `${view}: after a press beside it`).not.toHaveAttribute('open');
    await page.evaluate(() => scrollTo(0, 0));
    await page.locator('[data-nav-toggle]').click();
  }
}
