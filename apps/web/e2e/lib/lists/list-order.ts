// Where the list of a list screen begins (docs/architecture/admin-patterns.md § Page order), at
// 1280 × 900: the first row within the budget below the top of the content. A list that holds
// nothing shows its empty state where the column headings would stand, so their line is added
// and an empty list is held to the same budget as a full one. In the a11y project also the
// layout gate at 320 CSS px in both text sizes. The content list has its own, fuller check
// (content-admin/page-order.ts) and so has media as a list (media/list-order.ts), whose rows and
// boxes need files; this one covers the other list screens with one number each, so
// a second line above a list is a failing test and not a remark in a review.
// Rejected: a screenshot comparison, which fails on a font and says nothing about the budget.
import { expect, test, type Page } from '@playwright/test';
import { FIRST_ROW } from '../content-admin/page-order';
import { NARROW, TEXT_SIZES, layoutGate, setTextSize } from '../layout';
import { isA11y } from '../project';
import { checkFrames } from './frame';

/** The lists of one subject behind tabs spend one more line, the tabs, above their filters. */
export const TABS = 56;
/** The line of column headings a full list has above its first row. */
const HEADINGS = 45;

/** One list screen: its path under the site's admin and whether tabs stand above its filters. */
export const LIST_SCREENS: readonly { path: string; tabs?: boolean }[] = [
  { path: 'donations', tabs: true },
  { path: 'donations/recurring', tabs: true },
  { path: 'campaigns', tabs: true },
  { path: 'announcements', tabs: true },
  { path: 'supporters' },
  { path: 'nieuwsbrief/abonnees' },
  { path: 'people' },
  { path: 'connections' },
  { path: 'leden' },
  { path: 'status/audit' },
  { path: 'media?view=list' },
];

/** How far below the top of the content the first row of the open page begins, in CSS px. */
export const listTop = (page: Page) =>
  page.evaluate((headings) => {
    const main = document.querySelector('main')!;
    const top = (el: Element) => el.getBoundingClientRect().top - main.getBoundingClientRect().top;
    const row = main.querySelector('.ui-overview-list tbody tr');
    const empty = main.querySelector('.ui-overview-list .ui-empty');
    return row ? top(row) : empty ? top(empty) + headings : null;
  }, HEADINGS);

export async function checkListScreens(page: Page, site = 'probe') {
  for (const { path, tabs } of LIST_SCREENS) {
    const name = path.replaceAll(/[/?=]/g, '-');
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`/admin/${site}/${path}`);
    const top = await listTop(page);
    expect(top, `${path} has a list`).not.toBeNull();
    expect(top, `${path}: the list below the top of the content`).toBeLessThanOrEqual(
      FIRST_ROW + (tabs ? TABS : 0)
    );
    if (!isA11y()) continue;
    await page.screenshot({ path: test.info().outputPath(`${name}-1280.png`) });
    await page.setViewportSize(NARROW);
    for (const size of TEXT_SIZES) {
      await page.reload();
      await setTextSize(page, size);
      await layoutGate(page, `${path} ${size}`, 'main');
      await page.screenshot({ path: test.info().outputPath(`${name}-320-${size}.png`) });
    }
  }
  await checkFrames(page, site);
}
