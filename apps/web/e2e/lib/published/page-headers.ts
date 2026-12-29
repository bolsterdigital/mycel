// A page's split header (MY-287, ADR 025 amended 2026-11-23): the editor chooses it on a page
// with a hero image, the button's text and address appear with the choice and save, and the
// published page opens with title, lead and button in a panel beside the image, one h1, whole at
// 320 px and 200% text. Core and component suites cover the schema, the fallbacks and an
// unavailable target. Rejected: a spec of its own (the e2e budget) and a test per layout, since
// the cover shares its markup with the article's, which public-site.spec.ts already measures.
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { systemPrincipal, useCases, type ContentDocument } from '@mycel/core';
import { callApi } from '../api';
import { expectNoAxeViolations } from '../axe';
import { editorReady, reloadsEditor } from '../editor';
import { tenantId, withInvoker } from '../invoker';
import { NARROW, layoutGate, setTextSize } from '../layout';
import { login } from '../login';
import { isA11y } from '../project';

/** A page with the quality article's image as its hero, in nl. */
async function heroPage(request: APIRequestContext, slug: string) {
  const [source] = (
    await callApi(request, 'content.item.list', { type: 'article', slug: 'quality-article-v3' })
  ).items;
  const { revision } = await callApi(request, 'content.item.get', { itemId: source.id });
  const image = (revision.document as ContentDocument).blocks.find((b) => b.type === 'image');
  expect(image, 'the quality article has an image block').toBeTruthy();
  return callApi(request, 'content.item.create', {
    slug,
    document: {
      type: 'page',
      defaultLocale: 'nl',
      locales: ['nl'],
      title: { nl: 'Rotterdam is van ons' },
      lead: { nl: 'Een stad waar iedereen kan rondkomen zonder zorgen.' },
      heroImageId: (image!.props as { mediaId: string }).mediaId,
      heroAlt: { nl: 'Een straat met bomen.' },
      blocks: [],
    },
  });
}

export async function exerciseSplitHeader(page: Page, request: APIRequestContext) {
  const slug = `e2e-split-287-${randomUUID().slice(0, 8)}`;
  const { item } = await heroPage(request, slug);
  await login(page, `/admin/probe/content/${item.id}`, undefined, { 'accept-language': 'en' });
  await editorReady(page);
  await page.locator('#headerLayout').selectOption('split');
  await reloadsEditor(page, () =>
    page.getByRole('button', { name: 'Save', exact: true }).first().click()
  );
  await page.locator('[id="headerActionLabel.nl"]').fill('Word actief');
  // With JavaScript the picker's search takes an address on leaving it; without, select and field.
  if (isA11y()) {
    await page.locator('#headerActionTarget-search').fill('https://example.org/doe-mee');
    await page.locator('#headerActionTarget-search').press('Tab');
  } else {
    await page.locator('#headerActionTarget').selectOption('url');
    await page.locator('#headerActionUrl').fill('https://example.org/doe-mee');
  }
  await reloadsEditor(page, () =>
    page.getByRole('button', { name: 'Save', exact: true }).first().click()
  );
  await expect(page.locator('#headerLayout')).toHaveValue('split');
  await expect(page.locator('[id="headerActionLabel.nl"]')).toHaveValue('Word actief');

  const principal = systemPrincipal(await tenantId(), 'e2e');
  await withInvoker(async (invoker) => {
    const { revision } = await invoker.run(useCases.getItem, principal, { itemId: item.id });
    await invoker.run(useCases.publishItem, principal, {
      itemId: item.id,
      revisionId: revision.id,
      locale: 'nl',
    });
  });
  for (const size of [
    { width: 1440, height: 900 },
    { width: 1280, height: 900 },
    { width: 800, height: 900 },
    { width: 375, height: 700 },
  ]) {
    await page.setViewportSize(size);
    expect((await page.goto(`/probe/${slug}`))?.status()).toBe(200);
    const header = page.locator('main > header.page-split');
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(header.locator('.page-split-panel h1')).toHaveText('Rotterdam is van ons');
    await expect(header.getByRole('link', { name: 'Word actief' })).toHaveAttribute(
      'href',
      'https://example.org/doe-mee'
    );
    await expect(header.locator('.page-split-media img')).toHaveAttribute('fetchpriority', 'high');
    await expect(header.locator('.page-split-media img')).toHaveAttribute(
      'sizes',
      '(min-width: 56rem) 50vw, 100vw'
    );
    const boxes = await page.evaluate(() => {
      const box = (s: string) => document.querySelector(s)!.getBoundingClientRect();
      const style = (s: string) => getComputedStyle(document.querySelector(s)!);
      return {
        panel: box('.page-split-panel'),
        heading: box('.page-split-panel h1'),
        media: box('.page-split-media'),
        identity: box('.site-identity'),
        header: box('main > header.page-split'),
        siteHeader: box('.site-header'),
        headingSize: Number.parseFloat(style('.page-split-panel h1').fontSize),
        leadSize: Number.parseFloat(style('.page-split-panel .lead').fontSize),
        align: style('.page-split-panel').textAlign,
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    });
    expect(boxes.overflow).toBeLessThanOrEqual(0);
    // Edge to edge like the cover, not in the text column, and right under the site header.
    expect(boxes.header.width).toBeGreaterThanOrEqual(size.width - 20);
    expect(Math.abs(boxes.header.top - boxes.siteHeader.bottom)).toBeLessThan(1);
    // Side by side on a wide screen, the image under the panel on a phone.
    if (size.width >= 1280) {
      expect(boxes.media.left).toBeGreaterThanOrEqual(boxes.panel.right - 1);
      expect(boxes.headingSize).toBeGreaterThan(2 * boxes.leadSize);
      expect(boxes.align).toBe('start');
      // The title starts where the site's logo does, on the frame.
      expect(Math.abs(boxes.heading.left - boxes.identity.left)).toBeLessThan(1);
    } else {
      expect(boxes.media.top).toBeGreaterThanOrEqual(boxes.panel.bottom - 1);
      expect(boxes.align).toBe('center');
    }
  }
  if (!isA11y()) return;
  await expectNoAxeViolations(page);
  await page.setViewportSize(NARROW);
  await setTextSize(page, '200%');
  await layoutGate(page, 'split header', 'main');
  await page.screenshot({
    path: test.info().outputPath('split-header-320-200.png'),
    fullPage: true,
  });
  await setTextSize(page, '100%');
}

/** Capture the first scroll event in the page: a worker polling for an intermediate
 *  position could miss the entire scroll. The native jump lands at the padding in one go. */
export async function exerciseCoverArrow(page: Page) {
  const arrow = page.locator('.page-cover-arrow');
  const target = page.locator('#page-content');
  if (isA11y()) {
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise<void>((done) =>
        requestAnimationFrame(() => requestAnimationFrame(() => done()))
      );
    });
  }
  const distance = () =>
    target.evaluate((el) => {
      const padding = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
      return Math.abs(el.getBoundingClientRect().top - padding);
    });
  const activate = async (smooth: boolean) => {
    await arrow.focus();
    if (isA11y()) {
      await arrow.evaluate((link) => {
        link.removeAttribute('data-scroll-ended');
        link.removeAttribute('data-first-frame');
        const start = scrollY;
        // A fast browser may scroll smoothly even if the style disappears before
        // the first paint. Check that frame as well as the actual movement below.
        link.addEventListener(
          'click',
          () =>
            requestAnimationFrame(() => {
              const behaviour = getComputedStyle(document.documentElement).scrollBehavior;
              link.setAttribute('data-first-frame', behaviour);
            }),
          { once: true }
        );
        document.addEventListener(
          'scroll',
          () => {
            const top = document.querySelector('#page-content')!.getBoundingClientRect().top;
            link.toggleAttribute('data-intermediate', scrollY > start && top > innerHeight / 3);
          },
          { once: true }
        );
        // Back before the last pixel has settled can race a pending compositor scroll.
        document.addEventListener('scrollend', () => link.setAttribute('data-scroll-ended', ''), {
          once: true,
        });
      });
    }
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/#page-content$/);
    if (isA11y()) await expect(arrow).toHaveAttribute('data-scroll-ended', '');
    await expect.poll(distance, { intervals: [50] }).toBeLessThanOrEqual(1);
    await expect(page.locator('html')).toHaveCSS('scroll-behavior', 'auto');
    if (isA11y())
      await expect(arrow).toHaveAttribute('data-first-frame', smooth ? 'smooth' : 'auto');
    expect(await arrow.evaluate((link) => link.hasAttribute('data-intermediate'))).toBe(smooth);
  };
  await activate(isA11y());
  if (!isA11y()) return;
  await page.goBack();
  await expect(page).not.toHaveURL(/#page-content$/);
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await activate(false);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
}
