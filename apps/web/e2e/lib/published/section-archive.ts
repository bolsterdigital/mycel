// Follow a section from a published article in both locales. The existing public-site flow runs
// this without JavaScript as well as with it. The shared layout gate checks the subscription group.
import { expect, test, type Page } from '@playwright/test';
import { expectNoAxeViolations } from '../axe';
import { NARROW, layoutGate, setTextSize } from '../layout';
import { isA11y } from '../project';

/** Under the cover stand the whole title and the start of the first article, without scrolling. */
async function articlesOnFirstScreen(page: Page) {
  const before = page.viewportSize()!;
  for (const size of [
    { width: 1280, height: 720 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(size);
    const name = `${size.width} x ${size.height}`;
    await expect(page.getByRole('heading', { level: 1 }), name).toBeInViewport({ ratio: 1 });
    const card = await page.locator('.archive-articles .overview-card').first().boundingBox();
    expect(card!.y, `${name}, the first article`).toBeLessThanOrEqual(size.height - 32);
  }
  await page.setViewportSize(before);
}

export async function exerciseSectionArchive(page: Page) {
  for (const [locale, title, subscribe, latest] of [
    ['nl', 'Stad', 'Abonneren', 'Laatste artikelen'],
    ['en', 'City', 'Subscribe', 'Latest articles'],
  ] as const) {
    const base = `/probe${locale === 'en' ? '/en' : ''}`;
    const archive = `${base}/sections/e2e-stad`;
    await page.goto(`${base}/articles/bomen-in-de-straat`);
    await page.locator('main').getByRole('link', { name: title, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${archive}$`));
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
    await expect(page.locator('.page-hero img')).toHaveAttribute('fetchpriority', 'high');
    await expect(
      page.locator('link[type="application/rss+xml"][href$="/sections/e2e-stad/feed.xml"]')
    ).toHaveAttribute('href', new RegExp(`/sections/e2e-stad/feed.xml$`));
    await expect(page.locator('.archive-articles .overview-card').first()).toBeVisible();
    await expect(page.locator('.section-page > section > h2')).toHaveText(latest);
    await articlesOnFirstScreen(page);

    const links = page.getByRole('navigation', { name: subscribe }).getByRole('link');
    await expect(links).toHaveText([
      'Apple Podcasts',
      'Spotify',
      locale === 'nl'
        ? 'Luister naar de hele reeks bij onze lokale omroep'
        : 'Find the complete series on our local community radio station',
    ]);
    if (isA11y()) {
      await page.setViewportSize(NARROW);
      await setTextSize(page, '200%');
      await layoutGate(page, `section-${locale}-320-200`, 'main');
      const brokenWords = await links.locator('span').evaluateAll((labels) =>
        labels.flatMap((label) => {
          const text = label.firstChild!;
          return [...(text.textContent ?? '').matchAll(/\p{L}+/gu)].flatMap((word) => {
            const range = document.createRange();
            range.setStart(text, word.index);
            range.setEnd(text, word.index + word[0].length);
            return [...range.getClientRects()].filter((rect) => rect.width > 0).length > 1
              ? [word[0]]
              : [];
          });
        })
      );
      expect(brokenWords, `${locale} subscription labels wrap between words`).toEqual([]);
      await expectNoAxeViolations(page);
      await page.screenshot({
        path: test.info().outputPath(`section-${locale}-320-200.png`),
        fullPage: true,
      });
      await setTextSize(page, '');
      await page.setViewportSize({ width: 1280, height: 900 });
    }
  }

  const sitemap = await (await page.request.get('/probe/sitemap.xml')).text();
  expect(sitemap).toContain('/sections/e2e-stad</loc>');
  expect(sitemap).toContain('/en/sections/e2e-stad</loc>');
}
