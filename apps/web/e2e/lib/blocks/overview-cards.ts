// An overview card as a visitor uses it (MY-266 PR E, brief public-chrome-polish § 5, Klaar als 4
// and 6): the title is the card's one link, stretched over the card, so a click on the image or
// on the text under the title opens the item; the title is not underlined at rest, is sized to
// the card and keeps "faunapassages" inside it at 1280 px and at 320 px with 200% text; a mouse
// hover and the keyboard focus invert the card to the primary pair at once (no transition, no
// underline: MY-277) while its image zooms in inside its frame, and the focus adds a ring
// around the card. The card itself keeps its place and size, and for a reader who asked for less
// movement the image does too. The image area runs
// to the card's top and side edges, also on a card without an image of its own, which shows the
// site's default image or the decorative placeholder (MY-277). The generic block suite renders
// every example; this task proves the states in a browser.
// Assertions are relational (fits, same colour as the primary pair), never a pixel size: CI's
// font is wider than a Mac's. Rejected: a new spec file (the spec budget is full; ui-gate.spec.ts
// calls this).
import { expect, test, type Locator, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { systemPrincipal, useCases } from '@mycel/core';
import { testTenant } from '@mycel/db/testing';
import { asOwner, withInvoker, tenantId } from '../invoker';
import { callApi } from '../api';
import { isA11y } from '../project';
import { expectNoAxeViolations } from '../axe';
import { NARROW, layoutGate, setTextSize } from '../layout';
import { login } from '../login';
import { block as editBlock, editorReady, save as saveBlock } from '../editor';
import { transitionSettled } from '../navigation/transition';
import { shareCardOf } from '../published/share-cards';
import { exerciseOpeningRows } from '../overview/opening-rows';

export const LONG = 'Zes nieuwe faunapassages in één jaar';

/** A section with two articles, the newest with the long title and one image as its featured
 *  image and its hero (the floating pairs fly the one to the other, MY-269 PR 2), and a page with
 *  an overview of that section; its public path. */
export async function seedOverviewCards(page: Page): Promise<string> {
  const suffix = randomUUID().slice(0, 8);
  const principal = systemPrincipal(await tenantId(), 'e2e');
  // Through the API: the e2e invoker has no image processor.
  const image = await callApi(page.request, 'media.upload', {
    ...useCases.uploadMedia.examples[0]!.input,
    filename: `kaart-${suffix}.png`,
  });
  return withInvoker(async (invoker) => {
    const section = await invoker.run(useCases.createSection, principal, {
      slug: `kaarten-${suffix}`,
      title: { nl: `Kaarten ${suffix}` },
    });
    const publish = async (itemId: string, revisionId: string) =>
      invoker.run(useCases.publishItem, principal, { itemId, revisionId, locale: 'nl' });
    for (const [slug, title, featuredImageId] of [
      ['vrijwilliger', 'Een dag met een vrijwilliger', undefined],
      ['fauna', LONG, image.id as string],
    ] as const) {
      const { item, revision } = await invoker.run(useCases.createItem, principal, {
        slug: `${slug}-${suffix}`,
        document: {
          type: 'article',
          defaultLocale: 'nl',
          locales: ['nl'],
          title: { nl: title },
          lead: { nl: `Kort over ${title.toLowerCase()}.` },
          sectionIds: [section.id],
          ...(featuredImageId ? { featuredImageId, heroImageId: featuredImageId } : {}),
          blocks: [],
        },
      });
      await publish(item.id, revision.id);
    }
    const { item, revision } = await invoker.run(useCases.createItem, principal, {
      slug: `kaarten-${suffix}`,
      document: {
        type: 'page',
        defaultLocale: 'nl',
        locales: ['nl'],
        title: { nl: 'Kaarten' },
        blocks: [{ type: 'overview', version: 1, props: { sectionId: section.id } }],
      },
    });
    await publish(item.id, revision.id);
    return `/probe/kaarten-${suffix}`;
  });
}

/** The card's colours, and those of the primary pair as this page's theme resolves them. */
const paint = (card: Locator) =>
  card.evaluate((c) => {
    const probe = document.createElement('i');
    probe.style.color = 'var(--color-primary-fg)';
    probe.style.background = 'var(--color-primary-bg)';
    c.parentElement!.append(probe);
    const primary = getComputedStyle(probe);
    const own = getComputedStyle(c);
    const link = getComputedStyle(c.querySelector('a')!);
    const out = {
      inverted: own.color === primary.color && own.backgroundColor === primary.backgroundColor,
      ring: own.outlineStyle !== 'none' && own.outlineWidth !== '0px',
      underline: link.textDecorationLine,
      transition: own.transitionDuration.split(',').every((d) => parseFloat(d) === 0),
      transform: own.transform,
    };
    probe.remove();
    return out;
  });

/** How far a card's image is zoomed in: its width against that of its frame, once the movement has
 *  ended. The movement is ended by hand, so no caller waits half a second for every state. */
export const zoomOf = (card: Locator) =>
  card.evaluate((c) => {
    const image = c.querySelector('picture img')!;
    for (const movement of image.getAnimations()) movement.finish();
    const frame = image.closest('.campaign-card-image')!;
    const width = (el: Element) => el.getBoundingClientRect().width;
    return Math.round((1000 * width(image)) / width(frame)) / 1000;
  });

/** The place and size of every card on the page. */
const boxes = (cards: Locator) =>
  cards.evaluateAll((all) =>
    all.map((c) => {
      const { x, y, width, height } = c.getBoundingClientRect();
      return [x + scrollX, y + scrollY, width, height];
    })
  );

/** The middle of an element, for the mouse: Playwright's own hover and click would wait for the
 *  element itself to receive the pointer, and the stretched link lies over it on purpose. */
async function middle(target: Locator) {
  const box = (await target.boundingBox())!;
  return [box.x + box.width / 2, box.y + box.height / 2] as const;
}

/** Every card title, link and all, inside its card. */
const titlesFit = (page: Page) =>
  page.locator('.overview-card-title').evaluateAll((titles) =>
    titles.map((h) => ({
      title: h.textContent!.trim(),
      fits:
        h.scrollWidth <= h.clientWidth &&
        h.getBoundingClientRect().right <=
          h.closest('.overview-card')!.getBoundingClientRect().right,
    }))
  );

export async function exerciseOverviewCards(page: Page) {
  const path = await seedOverviewCards(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  expect((await page.goto(path))?.status()).toBe(200);
  const cards = page.locator('.overview-card');
  await expect(cards).toHaveCount(2);
  const fauna = cards.filter({ hasText: LONG });

  // One link per card, its name the title; at rest not underlined, the surface pair.
  for (const card of await cards.all()) await expect(card.locator('a')).toHaveCount(1);
  // Every card has its image area at the card's top and side edges: the card without an image
  // gets the site's default image or the placeholder, which is decorative (MY-277).
  for (const card of await cards.all()) {
    const edges = await card.evaluate((c) => {
      const area = c.querySelector(':scope > .campaign-card-image')?.getBoundingClientRect();
      const r = c.getBoundingClientRect();
      return (
        area &&
        [area.top - r.top, area.left - r.left, r.right - area.right].map((d) =>
          Math.abs(Math.round(d))
        )
      );
    });
    expect(edges, 'image area at the top and side edges').toEqual([0, 0, 0]);
  }
  const stand = cards.filter({ hasNotText: LONG }).locator('.card-placeholder');
  if (await stand.count()) {
    await expect(stand).toHaveAttribute('aria-hidden', 'true');
    await expect(stand).toBeVisible();
  }
  await expect(fauna.getByRole('link')).toHaveAccessibleName(LONG);
  // The image fills its area (nobody framed it, so no bars above and under it), every card's area
  // is as tall as the next, and the facts and the excerpt are smaller than the title.
  await expect(fauna.locator('.campaign-card-image img')).toHaveCSS('object-fit', 'cover');
  const shape = await cards.evaluateAll((all) =>
    all.map((c) => {
      const size = (selector: string) =>
        parseFloat(getComputedStyle(c.querySelector(selector)!).fontSize);
      return {
        area: Math.round(c.querySelector('.campaign-card-image')!.getBoundingClientRect().height),
        title: size('.overview-card-title'),
        facts: size('.overview-meta'),
        excerpt: size('.overview-excerpt'),
      };
    })
  );
  expect(new Set(shape.map((s) => s.area)).size, 'one image area height').toBe(1);
  for (const s of shape) {
    expect(s.facts, 'facts smaller than the title').toBeLessThan(s.title);
    expect(s.excerpt, 'excerpt smaller than the title').toBeLessThan(s.title);
  }
  expect(await paint(fauna)).toMatchObject({ inverted: false, ring: false, underline: 'none' });

  // The title fits its card, at 1280 px and at 320 px with 200% text.
  for (const { title, fits } of await titlesFit(page))
    expect(fits, `${title} at 1280 px`).toBe(true);
  await page.setViewportSize(NARROW);
  await setTextSize(page, '200%');
  const gaps = await page.locator('.overview-items').evaluate((grid) => {
    const [first, second] = Array.from(grid.children);
    return {
      betweenRows: second!.getBoundingClientRect().top - first!.getBoundingClientRect().bottom,
      betweenColumns: parseFloat(getComputedStyle(grid).columnGap),
    };
  });
  // One gap both ways (layout/card-grid.css), and never less between rows than between columns.
  expect(gaps.betweenRows, 'room between rows of overview cards').toBeGreaterThanOrEqual(
    gaps.betweenColumns - 0.5
  );
  for (const { title, fits } of await titlesFit(page))
    expect(fits, `${title} at 320 px and 200% text`).toBe(true);
  await layoutGate(page, 'overview cards at 320 px and 200% text', 'main');
  await setTextSize(page, '16px');
  await page.setViewportSize({ width: 1280, height: 900 });

  // A mouse over the card inverts it at once, without an underline. Its image zooms in and back
  // out, slow to start and to stop, inside a frame that crops it; no card moves or grows.
  const image = fauna.locator('picture img');
  const frame = fauna.locator('.campaign-card-image');
  const place = await boxes(cards);
  expect(await zoomOf(fauna), 'zoom at rest').toBe(1);
  await expect(image).toHaveCSS('transition', 'scale 0.5s cubic-bezier(0.45, 0, 0.25, 1)');
  await expect(frame).toHaveCSS('overflow', 'clip');
  await page.mouse.move(...(await middle(frame)));
  const inverted = { inverted: true, underline: 'none', transition: true, transform: 'none' };
  expect(await paint(fauna)).toMatchObject({ ...inverted, ring: false });
  await expect(image).toHaveCSS('scale', '1.05');
  expect(await zoomOf(fauna), 'zoom when pointed at').toBe(1.05);
  expect(await boxes(cards), 'the cards around a zoomed image').toEqual(place);
  await page.mouse.move(0, 0);
  await expect(image).toHaveCSS('scale', 'none');

  // Asked for less movement: the colours only, and no jump to the larger image either.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.mouse.move(...(await middle(frame)));
  expect(await paint(fauna)).toMatchObject({ ...inverted, ring: false });
  expect(await zoomOf(fauna), 'zoom with reduced motion').toBe(1);
  await page.mouse.move(0, 0);
  await page.emulateMedia({ reducedMotion: 'no-preference' });

  // The keyboard: the same inversion and zoom, plus a ring around the card.
  await page.locator('h1').click();
  for (
    let i = 0;
    i < 40 && !(await fauna.locator('a').evaluate((a) => a === document.activeElement));
    i++
  )
    await page.keyboard.press('Tab');
  await expect(fauna.locator('a')).toBeFocused();
  expect(await paint(fauna)).toMatchObject({ ...inverted, ring: true });
  expect(await zoomOf(fauna), 'zoom in focus').toBe(1.05);
  expect(await boxes(cards), 'the cards around a focused one').toEqual(place);
  if (isA11y()) await expectNoAxeViolations(page, { label: 'overview card in focus' });

  // A click on the image or on the text under the title opens the item.
  await page.mouse.move(0, 0);
  await page.mouse.click(...(await middle(fauna.locator('.campaign-card-image'))));
  await expect(page.locator('h1')).toHaveText(LONG);
  await page.goBack();
  await transitionSettled(page);
  await page.mouse.click(...(await middle(fauna.locator('.campaign-card-text > p').last())));
  await expect(page.locator('h1')).toHaveText(LONG);
}

/** The registered opening shows the same five destinations with or without the router; then the
 *  rows of an opening on a site of its own (`../overview/opening-rows.ts`). */
export async function exerciseEditorialOpening(page: Page) {
  test.setTimeout(60_000); // five destinations by keyboard, then a site of its own at three sizes
  const opening = page.locator('.overview-opening');
  const links = opening.getByRole('link');
  // The seed has the lead and three more articles; the fourth row needs one more.
  const principal = systemPrincipal(await tenantId(), 'e2e');
  await withInvoker(async (invoker) => {
    const { item, revision } = await invoker.run(useCases.createItem, principal, {
      slug: `opening-row-${randomUUID().slice(0, 8)}`,
      document: {
        type: 'article',
        defaultLocale: 'nl',
        locales: ['nl'],
        title: { nl: 'Een vierde verhaal naast de opening' },
        blocks: [],
      },
    });
    await invoker.run(useCases.publishItem, principal, {
      itemId: item.id,
      revisionId: revision.id,
      locale: 'nl',
    });
  });
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto('/probe/journalistic-opening');
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  await expect(links).toHaveCount(5);
  await expect(links.first()).toHaveAttribute('href', '/probe/articles/editorial-lead');
  const destinations = await links.evaluateAll((nodes) =>
    nodes.map((node) => node.getAttribute('href'))
  );
  expect(new Set(destinations).size).toBe(5);
  const lead = (await opening.locator('.lead-story').boundingBox())!;
  for (const card of await opening.locator('.recent-story').all()) {
    const box = (await card.boundingBox())!;
    expect(box.x).toBeGreaterThan(lead.x + lead.width);
    expect(box.y + box.height).toBeLessThan(960);
  }
  await expect(opening.locator('.lead-story img')).toHaveAttribute('fetchpriority', 'high');
  // The lead's credit stands under its image in the same area, so the image zooms in a frame of
  // its own and never over the credit.
  await expect(opening.locator('.lead-story picture')).toHaveCSS('overflow', 'clip');
  await page.mouse.move(lead.x + lead.width / 2, lead.y + 40);
  expect(await zoomOf(opening.locator('.lead-story'))).toBe(1.05);
  await page.mouse.move(0, 0);
  await page.setViewportSize({ width: 390, height: 844 });
  // Hydration can shift both elements between browser calls after a resize.
  const { imageTop, imageBottom, titleTop, viewportHeight } = await opening.evaluate((section) => {
    const image = section.querySelector('.lead-story img')!.getBoundingClientRect();
    const title = section
      .querySelector('.lead-story .overview-card-title a')!
      .getBoundingClientRect();
    return {
      imageTop: image.top,
      imageBottom: image.bottom,
      titleTop: title.top,
      viewportHeight: window.innerHeight,
    };
  });
  expect(imageTop).toBeLessThan(viewportHeight);
  expect(imageBottom).toBeLessThan(titleTop);
  await page.setViewportSize(NARROW);
  await setTextSize(page, '200%');
  await layoutGate(page, 'editorial opening at 320 px and 200% text', 'main');
  for (let n = 0; n < destinations.length; n++) {
    await links.nth(n).focus();
    await expect(links.nth(n)).toBeFocused();
    expect((await paint(opening.locator('.overview-card').nth(n))).ring).toBe(true);
    if (n < destinations.length - 1) {
      await page.keyboard.press('Tab');
      await expect(links.nth(n + 1)).toBeFocused();
      await page.keyboard.press('Shift+Tab');
      await expect(links.nth(n)).toBeFocused();
    }
    const destination = await links.nth(n).getAttribute('href');
    await Promise.all([
      page.waitForURL((url) => url.pathname === destination),
      page.keyboard.press('Enter'),
    ]);
    await page.goto('/probe/journalistic-opening');
  }
  if (isA11y()) await expectNoAxeViolations(page, { label: 'editorial opening' });
  await setTextSize(page, '16px');
  await exerciseOpeningRows(page, { paint, zoomOf });
}

/** Conditional requests observe the live article even though the page itself stays untouched. */
export async function exerciseEditorialRevalidation(page: Page) {
  const tenant = `opening-${randomUUID().slice(0, 8)}`;
  const { id } = await asOwner((owner) =>
    testTenant(owner, tenant, { locales: ['nl'], platformDomain: process.env['PLATFORM_DOMAIN']! })
  );
  const principal = systemPrincipal(id, 'e2e');
  const path = `/${tenant}/voorpagina`;
  await withInvoker(async (invoker) => {
    const header = { defaultLocale: 'nl', locales: ['nl'] };
    const publish = (itemId: string, revisionId: string) =>
      invoker.run(useCases.publishItem, principal, { itemId, revisionId, locale: 'nl' });
    const first = await invoker.run(useCases.createItem, principal, {
      slug: 'eerste-verhaal',
      document: { ...header, type: 'article', title: { nl: 'Oude artikelkop' }, blocks: [] },
    });
    await publish(first.item.id, first.revision.id);
    const home = await invoker.run(useCases.createItem, principal, {
      slug: 'voorpagina',
      document: {
        ...header,
        type: 'page',
        title: { nl: 'Voorpagina' },
        blocks: [
          {
            type: 'overview',
            version: 1,
            props: { layout: 'opening', limit: '4', pinned: [{ itemId: first.item.id }] },
          },
        ],
      },
    });
    await publish(home.item.id, home.revision.id);
    // The head names the page's own share card once the worker drew it, which changes the ETag.
    await shareCardOf(page.request, path);
    const current = await page.request.get(path);
    expect(await current.text()).toContain('Oude artikelkop');
    const etag = current.headers()['etag']!;
    expect(etag).toBeTruthy();
    const conditional = () => page.request.get(path, { headers: { 'if-none-match': etag } });
    const edited = await invoker.run(useCases.updateItem, principal, {
      itemId: first.item.id,
      baseRevisionId: first.revision.id,
      document: { ...first.revision.document, title: { nl: 'Nieuwe artikelkop' } },
    });
    expect((await conditional()).status()).toBe(304);
    await publish(first.item.id, edited.revision.id);
    const response = await conditional();
    expect(response.status()).toBe(200);
    expect(response.headers()['etag']).not.toBe(etag);
    expect(await response.text()).toContain('Nieuwe artikelkop');
    await invoker.run(useCases.unpublishItem, principal, { itemId: first.item.id, locale: 'nl' });
    const empty = await page.request.get(path);
    expect(await empty.text()).not.toContain('overview-opening');
  });
}

/** A switch with two existing pins asks the editor for an explicit choice in either project. */
export async function exerciseEditorialPicker(page: Page) {
  const principal = systemPrincipal(await tenantId(), 'e2e');
  const longTitle = 'Faunapassages voor otters en andere dieren langs de drukste wegen van de stad';
  const ids = await withInvoker(async (invoker) => {
    const articles = await invoker.run(useCases.listItems, principal, {
      type: 'article',
      limit: 1,
    });
    const suffix = randomUUID().slice(0, 8);
    const { item: lead } = await invoker.run(useCases.createItem, principal, {
      slug: `lange-artikelkop-${suffix}`,
      document: {
        type: 'article',
        defaultLocale: 'nl',
        locales: ['nl'],
        title: { nl: longTitle },
        blocks: [],
      },
    });
    const { item } = await invoker.run(useCases.createItem, principal, {
      slug: `opening-editor-${suffix}`,
      document: {
        type: 'page',
        defaultLocale: 'nl',
        locales: ['nl'],
        title: { nl: 'Opening in de redactie' },
        blocks: [
          {
            type: 'overview',
            version: 1,
            props: { pinned: [{ itemId: lead.id }, { itemId: articles.items[0]!.id }] },
          },
        ],
      },
    });
    return { page: item.id, lead: lead.id, leadLabel: `${longTitle} (/${lead.slug})` };
  });
  await login(page, `/admin/probe/content/${ids.page}`, undefined, { 'accept-language': 'nl' });
  await editorReady(page);
  const fields = await editBlock(page, 1);
  const layout = fields.getByLabel('Plaatsing', { exact: true });
  await layout.selectOption('opening');
  if (!isA11y()) await page.getByRole('button', { name: 'Opslaan', exact: true }).click();
  await expect(page.getByText('Kies één hoofdverhaal.', { exact: false }).first()).toBeVisible();
  await page.setViewportSize(NARROW);
  await setTextSize(page, '200%');
  const nativePins = fields.locator('select[name$=".itemId"]');
  await expect(nativePins).toHaveCount(2);
  if (isA11y()) {
    const search = fields.getByRole('combobox', { name: 'Hoofdverhaal' }).last();
    await expect(search).toHaveAttribute('aria-autocomplete', 'list');
    await search.fill('Faunapassages');
    await expect(fields.getByRole('option', { name: ids.leadLabel, exact: true })).toBeVisible();
    await layoutGate(page, 'article chooser at 320 px and 200% text', '.ui-target');
    await search.fill('');
    await search.press('Tab');
  } else {
    await expect(nativePins.first().locator('option:checked')).toContainText(longTitle);
    await layoutGate(page, 'native article chooser at 320 px and 200% text', '.ui-target');
    await nativePins.last().selectOption('');
  }
  await expect(nativePins.first()).toHaveValue(ids.lead);
  await saveBlock(page, 1);
  await withInvoker(async (invoker) => {
    const { revision } = await invoker.run(useCases.getItem, principal, { itemId: ids.page });
    expect(revision.document.blocks[0]).toMatchObject({
      type: 'overview',
      props: {
        layout: 'opening',
        source: 'article',
        limit: '4',
        order: 'newest',
        pinned: [{ itemId: ids.lead }],
      },
    });
  });
}
