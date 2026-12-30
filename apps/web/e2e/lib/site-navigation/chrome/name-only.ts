// A site without a logo: its name stands where the logo would, a new site has no logo yet and
// organisations have long names. The name gives way to Menu over at most two lines instead of
// pushing it to a second row, also when it is one long word, and the link keeps the whole name as
// its accessible name. At 200% text on 320 px, where no readable name fits beside Menu, it gets a
// row of its own and shows in full. The first call to action takes at most two lines too: a line per
// word made a header of 130 px out of "Teken de petitie".
// Relational, as sticky.ts: which width wraps differs per font, that nothing passes two lines does
// not. Runs on the site of sticky.ts after its own steps, on the English page, whose call to action
// still has its three short words.
// Rejected: a test and a seed of its own (the run budget; it asks the same site one more question)
// and only the widths of a phone (the button's third line stood between two of them).
import { systemPrincipal, useCases } from '@mycel/core';
import { type Page, expect } from '@playwright/test';
import { asOwner, withInvoker } from '../../invoker';
import { layoutGate, setTextSize } from '../../layout';

const FIFTY = 'Actiecomité Behoud Openbaar Vervoer Rotterdam-Zuid';
const ONE_WORD = 'Klimaatrechtvaardigheidsbeweging';
const SHORT = 'Samen aan Zet';

/** The lines on which the name and the first call to action stand, and whether the name is whole. */
const texts = (page: Page) =>
  page.evaluate(() => {
    const lines = (el: Element | null) => {
      if (!el?.getClientRects().length) return { shown: 0, all: 0 };
      const box = el.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(el);
      const all = new Set(
        [...range.getClientRects()]
          .filter((r) => r.width > 0)
          .map((r) => Math.round((r.top + r.bottom) / 2))
      );
      // A line the clamp cuts off still has a place, below the box.
      return { shown: [...all].filter((y) => y < box.bottom).length, all: all.size };
    };
    const name = lines(document.querySelector('.site-identity > span'));
    return {
      name: name.shown,
      whole: name.shown === name.all,
      action: lines(document.querySelector('.site-tools > .site-action:not(.secondary)')).shown,
    };
  });

/** `header` measures the row, as sticky.ts does. */
export async function exerciseNameOnly(
  page: Page,
  { slug, tenantId }: { slug: string; tenantId: string },
  header: (page: Page) => Promise<{ oneRow: boolean; sticky: boolean }>
) {
  await withInvoker((invoker) =>
    invoker.run(useCases.removeBrandAsset, systemPrincipal(tenantId, 'e2e'), {
      kind: 'logo',
      baseVersion: 1,
    })
  );
  const menu = page.locator('.site-menu-toggle');
  const open = async (name: string) => {
    await asOwner((owner) =>
      owner.updateTable('tenants').set({ name }).where('id', '=', tenantId).execute()
    );
    // An address of its own per name: the browser may still hold the page under the last one.
    await page.goto(`/${slug}/en/home?name=${encodeURIComponent(name)}`);
    await expect(page.locator('.site-identity img')).toHaveCount(0);
    await expect(page.locator('.site-identity')).toHaveAccessibleName(name);
    await expect(page.locator('.site-header')).toHaveAttribute('data-enhanced', '');
  };
  const resize = async (width: number) => {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate(() => new Promise(requestAnimationFrame));
    await page.evaluate(() => new Promise(requestAnimationFrame));
  };

  for (const name of [FIFTY, ONE_WORD]) {
    await resize(320);
    await open(name);
    for (const width of [320, 390, 768]) {
      const at = `${name} at ${width} px`;
      await resize(width);
      expect(await header(page), at).toMatchObject({ oneRow: true, sticky: true });
      expect((await texts(page)).name, `lines of ${at}`).toBeLessThanOrEqual(2);
      await expect(menu, at).toBeInViewport({ ratio: 1 });
      await layoutGate(page, at, '.site-header');
    }
    await resize(320);
    await setTextSize(page, '200%');
    expect((await texts(page)).whole, `${name} whole at 320 px and 200% text`).toBe(true);
    await expect(menu).toBeInViewport({ ratio: 1 });
    await layoutGate(page, `${name} at 320 px and 200% text`, '.site-header');
    await setTextSize(page, '');
    // The clamp is back with the row: the state of large text does not stay behind.
    expect(await header(page), `${name} at ordinary text again`).toMatchObject({ oneRow: true });
    expect((await texts(page)).name).toBeLessThanOrEqual(2);
  }

  await open(SHORT);
  const seen: number[] = [];
  for (let width = 700; width >= 320; width -= 10) {
    await resize(width);
    const { name, action } = await texts(page);
    expect((await header(page)).oneRow, `one row at ${width} px`).toBe(true);
    expect(name, `lines of the name at ${width} px`).toBeLessThanOrEqual(2);
    expect(action, `lines of the call to action at ${width} px`).toBeLessThanOrEqual(2);
    seen.push(action);
  }
  expect(new Set(seen), 'on one line, on two, and in the panel').toEqual(new Set([1, 2, 0]));
  await expect(page.locator('[style]'), 'no style attribute left behind').toHaveCount(0);
}
