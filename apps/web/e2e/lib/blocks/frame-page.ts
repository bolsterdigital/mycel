// A page in the frame layout (ADR 025, amended 2026-12-24) with the parts a front page or an archive
// has: title, lead, an opening, headings, text with a long link, card rows, an image beside text, a
// call to action over the full width and a people grid. Every part starts on the line of the site's
// logo, and a card grid has the columns its room allows. Called by the composition tests of
// public-site.spec.ts at each width and text size. Rejected: tests of its own (the run budget) and
// recomputing the grid's formula here, which passes as long as test and CSS share a mistake.

import { expect, type APIRequestContext, type Page } from '@playwright/test';
import { BLOCK_DEFINITIONS as DEFS, systemPrincipal, useCases, type Block } from '@mycel/core';
import { randomUUID } from 'node:crypto';
import { callApi } from '../api';
import { expectNoAxeViolations } from '../axe';
import { chromeRails, expectChromeOnFrame } from '../chrome';
import { tenantId, withInvoker } from '../invoker';
import { layoutGate, setTextSize, type TextSize } from '../layout';

const SLUG = 'grid-frame-v1';

/** The columns of a row of cards, and of a grid of people. */
const COLUMNS: Record<TextSize, Record<number, [cards: number, people: number]>> = {
  '100%': { 320: [1, 1], 768: [2, 4], 1440: [3, 5] },
  '200%': { 320: [1, 1], 768: [1, 1], 1440: [2, 3] },
};

const both = (nl: string, en: string) => ({ nl, en });
const block = (id: string, type: Block['type'], props: object) => ({
  id: `frame-${id}`,
  type,
  version: DEFS[type].version,
  props,
});
const cards = (id: string, limit: string, props: object = {}) =>
  block(id, 'overview', { source: 'article', layout: 'cards', width: 'wide', limit, ...props });

/** Creates and publishes the page once; its images are those of `source`, a published page. */
export async function seedFramePage(request: APIRequestContext, source: Block[]) {
  const { items } = await callApi(request, 'content.item.list', { type: 'page', slug: SLUG });
  if (items.length) return;
  const [pinned] = (
    await callApi(request, 'content.item.list', { type: 'article', slug: 'quality-article-v3' })
  ).items;
  const image = source.find((b) => b.type === 'image')!;
  const url = 'https://example.org/verslagen/2026/buurtonderzoek-verkeersveiligheid-oversteken';
  const prose = (text: string) => ({
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: `${text} ` },
          { type: 'text', text: url, marks: [{ type: 'link', attrs: { href: url } }] },
        ],
      },
    ],
  });
  const text = (id: string) =>
    block(id, 'rich-text', {
      content: {
        nl: prose('Wat we dit jaar maakten, met de bronnen erbij:'),
        en: prose('What we made this year, with its sources:'),
      },
    });
  const probe = await tenantId();
  await withInvoker(async (invoker) => {
    const principal = systemPrincipal(probe, 'e2e');
    const people = [];
    for (const name of ['Fatima el Amrani', 'Jan de Boer', 'Kim Bakker', 'Noor van den Berg'])
      people.push(
        await invoker.run(useCases.createPerson, principal, {
          slug: `frame-${randomUUID().slice(0, 8)}`,
          name,
          imageId: (image.props as { mediaId: string }).mediaId,
        })
      );
    const made = await invoker.run(useCases.createItem, principal, {
      slug: SLUG,
      document: {
        type: 'page',
        defaultLocale: 'nl',
        locales: ['nl', 'en'],
        title: both('Alles over de buurt', 'All about the neighbourhood'),
        lead: both('Nieuws, mensen en acties bij elkaar.', 'News, people and actions together.'),
        presentation: { layout: 'frame' },
        blocks: [
          cards('opening', '4', { layout: 'opening', pinned: [{ itemId: pinned.id }] }),
          block('heading', 'heading', { text: both('Nieuws', 'News') }),
          text('text'),
          cards('one', '1'),
          cards('two', '2'),
          cards('three', '3'),
          { ...image, id: 'frame-float', props: { ...image.props, layout: 'float-left' } },
          text('beside'),
          cards('seven', '7'),
          block('cta', 'cta', {
            title: both('Doe mee', 'Join in'),
            actions: [
              {
                label: both('Meld je aan', 'Sign up'),
                target: { kind: 'url', url: 'https://example.org/' },
              },
            ],
            width: 'full',
          }),
          { ...image, id: 'frame-wide', props: { ...image.props, layout: 'wide' } },
          block('people', 'people-grid', {
            source: 'selection',
            people: people.map((p) => ({ personId: p.id })),
          }),
        ],
      } as never,
    });
    for (const locale of ['nl', 'en'])
      await invoker.run(useCases.publishItem, principal, {
        itemId: made.item.id,
        revisionId: made.revision.id,
        locale,
      });
  });
}

/** What does not start on the line, ends past the frame, or asks for an image of another size. */
const frameProblems = (page: Page, line: { left: number; right: number }) =>
  page.evaluate(({ left, right }) => {
    const main = document.querySelector('main.page')!;
    const px = (value: string) => parseFloat(value) || 0;
    const width = main.getBoundingClientRect().width;
    const problems: string[] = [];
    for (const part of main.children) {
      const box = part.getBoundingClientRect();
      const full = box.width >= width - 1;
      const start = box.left + (full ? px(getComputedStyle(part).paddingInlineStart) : 0);
      const name = part.id || part.className || part.tagName;
      // Text beside a floated image keeps its box on the line; its lines start after the image.
      if (Math.abs(start - left) > 1) problems.push(`${name} starts at ${start}, not ${left}`);
      if (!full && box.right > right + 1) problems.push(`${name} ends past the frame`);
      const inner = full && part.firstElementChild?.getBoundingClientRect();
      if (inner && Math.abs(inner.left - left) > 1) problems.push(`${name} text at ${inner.left}`);
    }
    return problems;
  }, line);

/** The width an image's `sizes` promises against the width it has. Under 400 px the gutter is less
 *  than the 1rem of `sizes`, so a promise may stay 3% short there. A landscape portrait fills its
 *  square from the height, so the width it is drawn at is the square's times its ratio. */
export const sizesProblems = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLImageElement>('main img[sizes]')].flatMap((img) => {
      const rule = img.sizes
        .split(/,\s*(?![^(]*\))/)
        .map((part) => /^(\([^)]*\))\s+(.*)$/.exec(part) ?? [part, '', part])
        .find(([, query]) => !query || matchMedia(query).matches)!;
      const probe = document.createElement('div');
      probe.style.width = rule[2]!;
      document.body.append(probe);
      const promised = probe.getBoundingClientRect().width;
      probe.remove();
      const ratio = Number(img.getAttribute('width')) / Number(img.getAttribute('height'));
      const cut = img.closest('.person-photo') ? Math.min(2, Math.max(1, ratio)) : 1;
      const has = img.parentElement!.parentElement!.getBoundingClientRect().width * cut;
      return promised < has * 0.97 - 2 || promised > has * 1.15 + 2
        ? [`${img.closest('[id]')?.id}: ${rule[2]} is ${promised}, shown at ${has}`]
        : [];
    })
  );

export async function expectFramePage(page: Page, width: number, size: TextSize) {
  for (const prefix of ['', 'en/']) {
    expect((await page.goto(`/probe/${prefix}${SLUG}`))?.status()).toBe(200);
    // A title without a place to break stays in its card (red without `minmax(0, 1fr)` there).
    await page
      .locator('.recent-story .overview-card-title a')
      .first()
      .evaluate((title) => (title.textContent = '0a1b2c3d4e5f'.repeat(5)));
    await setTextSize(page, size);
    const rails = await chromeRails(page);
    expectChromeOnFrame(rails);
    expect(rails.wide, 'wide is the frame').toEqual(rails.frame);
    expect(await frameProblems(page, rails.frame)).toEqual([]);
    if (size === '100%') expect(await sizesProblems(page)).toEqual([]);
    await expect(page.locator('.page-opening > h1')).toHaveCSS('text-align', 'start');
    const columns = (selector: string) =>
      page
        .locator(selector)
        .evaluateAll((grids) =>
          grids.map((grid) => getComputedStyle(grid).gridTemplateColumns.split(' ').length)
        );
    const [ofCards, ofPeople] = COLUMNS[size][width]!;
    expect(await columns('.overview-cards .overview-items')).toEqual(Array(4).fill(ofCards));
    expect(await columns('.people-grid > ul')).toEqual([ofPeople]);
    await layoutGate(page, `frame ${prefix}${width}px ${size}`, 'main');
  }
  await expectNoAxeViolations(page);
}
