// The frame every screen shares (docs/architecture/admin-patterns.md § Page header and Page
// order), at 1280 × 900: the title at one height with and without a path or an action, an action
// on the title's line whatever stands under the title, and a gap between a list's own heading and
// the list.
// Rejected: a screenshot comparison, which fails on a font and does not say which rule broke.
import { expect, type Page } from '@playwright/test';

/** Screens that differ in what stands in the header: a path, an explanation, an action. */
const SCREENS = [
  'connections', // path and action
  'status/audit', // path only
  'content/trash', // path and explanation
  'sections', // action only
  'access', // explanation and action
  'campaigns', // path, explanation, a button and a link
  'navigation', // a heading of the list's own
  'welcome-mails',
] as const;

export async function checkFrames(page: Page, site: string) {
  await page.setViewportSize({ width: 1280, height: 900 });
  const titles: Record<string, number> = {};
  for (const path of SCREENS) {
    await page.goto(`/admin/${site}/${path}`);
    const found = await page.evaluate(() => {
      const box = (el: Element) => el.getBoundingClientRect();
      const middle = (el: Element) => (box(el).top + box(el).bottom) / 2;
      const main = document.querySelector('main')!;
      const title = main.querySelector('.ui-page-heading h1')!;
      const action = main.querySelector('.ui-page-actions .ui-button');
      const own = main.querySelector('.ui-overview-bar h2:not(.ui-visually-hidden)');
      const list = main.querySelector('.ui-overview-list > :is(.ui-table-scroll, .ui-empty)');
      return {
        title: box(title).top - box(main).top,
        action: action ? Math.abs(middle(action) - middle(title)) : 0,
        gap: own && list ? box(list).top - box(own).bottom : null,
      };
    });
    titles[path] = Math.round(found.title);
    expect(found.action, `${path}: the action on the line of the title`).toBeLessThanOrEqual(2);
    if (found.gap !== null)
      expect(found.gap, `${path}: the list touches its heading`).toBeGreaterThanOrEqual(4);
  }
  const heights = Object.values(titles);
  expect(
    Math.max(...heights) - Math.min(...heights),
    `the title stands at one height: ${JSON.stringify(titles)}`
  ).toBeLessThanOrEqual(1);
}
