// How high a row of the admin's menu is depends on the pointer: 36 px under a mouse, so the whole
// menu fits a small laptop without a scrollbar, and 44 px for a finger. The layout gate accepts the
// lower row only where the page reports a mouse. The touch screen here proves the other side: the
// rows are 44 px, and the gate refuses them as soon as they are made as low as under a mouse.
// Rejected: reading the media query from the stylesheet, which a later rule can undo unnoticed.

import { expect, type Page } from '@playwright/test';
import { layoutGate, layoutProblems } from '../layout';
import { forwarded } from '../login';

/** The height of a menu row in CSS px, by the pointer the page reports. */
export const MENU_ROW = { mouse: 36, finger: 44 } as const;

/** What an administrator has in the menu with its groups closed: a row more needs a place first. */
const MENU_ROWS = 16;

/** Every height among the rows, those inside a closed group included: they keep their box. */
const rowHeights = (page: Page) =>
  page
    .locator('.admin-menu')
    .locator('.ui-navgroup a, .ui-navgroup summary')
    .evaluateAll((rows) => [...new Set(rows.map((r) => r.getBoundingClientRect().height))]);

/** On a signed-in admin page with the sidebar in full; leaves `page` at 1280 × 720. */
export async function exerciseMenuRows(page: Page, locale: string) {
  await page.setViewportSize({ width: 1280, height: 720 });
  expect(await rowHeights(page), 'rows under a mouse').toEqual([MENU_ROW.mouse]);
  await expect(
    page.locator('.admin-menu').locator(':is(.ui-navgroup a, .ui-navgroup summary):visible')
  ).toHaveCount(MENU_ROWS);
  expect(
    await page
      .locator('.admin-sidebar')
      .evaluate((sidebar) => sidebar.scrollHeight - sidebar.clientHeight),
    'px the menu is too high for the window'
  ).toBe(0);
  await layoutGate(page, `menu under a mouse (${locale})`, '.admin-sidebar');

  const touch = await page
    .context()
    .browser()!
    .newContext({
      hasTouch: true,
      isMobile: true,
      viewport: { width: 1024, height: 1366 },
      extraHTTPHeaders: forwarded(),
      storageState: await page.context().storageState(),
      locale,
    });
  try {
    const tablet = await touch.newPage();
    await tablet.goto(page.url());
    expect(await rowHeights(tablet), 'rows for a finger').toEqual([MENU_ROW.finger]);
    await layoutGate(tablet, `menu for a finger (${locale})`, '.admin-sidebar');
    await tablet.evaluate((height) => {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(
        `.ui-navgroup :is(a, summary) { min-height: ${height}px !important; padding-block: 0 !important; }`
      );
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    }, MENU_ROW.mouse);
    expect(await layoutProblems(tablet, '.admin-sidebar'), 'a low row for a finger').toContain(
      'tap target under 44px: Dashboard'
    );
  } finally {
    await touch.close();
  }
}
