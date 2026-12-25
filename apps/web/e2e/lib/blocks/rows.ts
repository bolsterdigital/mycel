// Rows on a page in the frame layout, on three themes and four widths: the registry's four examples
// and a heading with a word longer than a phone is wide, straight after each other. What is held is
// what makes such a page calm (docs/architecture/content-layout.md § Rows): two starting lines,
// tops at one height measured at the capitals, one distance between rows, and enough of each photo
// left in its box. After the rows come the other parts of such a page, held to the same lines and
// distances by wide-page.ts. The theme is swapped on its way to the browser, as in quality-corpus.spec.ts.
// Rejected: a site per theme, which needs its own images, and screenshots to compare, which break
// on every font update and do not say what moved.
import {
  DEFAULT_THEME,
  THEME_PRESETS,
  Theme,
  systemPrincipal,
  useCases,
  type Block,
} from '@mycel/core';
import { expect, type APIRequestContext, type Page } from '@playwright/test';
import { themeCss } from '../../../src/lib/theme/tokens';
import { callApi } from '../api';
import { expectNoAxeViolations } from '../axe';
import { tenantId, withInvoker } from '../invoker';
import { NARROW, layoutGate, setTextSize } from '../layout';
import { sizesProblems } from './frame-page';
import { PARTS, WIDE_LEAD, expectWidePage } from './wide-page';

const SLUG = 'grid-rows-v2';
const EXAMPLES = ['landscape', 'portrait-short', 'landscape-long', 'without-image'];
const LONG_WORD = 'Vrijwilligersvergoeding en verzekeringsvoorwaarden';

const THEMES = {
  standard: DEFAULT_THEME,
  capitals: Theme.parse({ ...DEFAULT_THEME, headingCase: 'upper', baseSize: 16 }),
  editorial: Theme.parse(THEME_PRESETS.editorial),
};

/** Publishes the page once, from the example pages the seed made with real images. */
async function seedRows(request: APIRequestContext) {
  const find = async (slug: string) =>
    (await callApi(request, 'content.item.list', { type: 'page', slug })).items[0];
  if (await find(SLUG)) return;
  const blocks: Block[] = [];
  for (const name of EXAMPLES) {
    const { id } = await find(`blok-row-${name}`);
    const { revision } = await callApi(request, 'content.item.get', { itemId: id });
    blocks.push({ ...revision.document.blocks[0], id: name });
  }
  const plain = blocks.at(-1)! as Extract<Block, { type: 'row' }>;
  const title = { nl: LONG_WORD, en: LONG_WORD };
  blocks.push({ ...plain, id: 'long-word', props: { ...plain.props, title } });
  const probe = await tenantId();
  await withInvoker(async (invoker) => {
    const principal = systemPrincipal(probe, 'e2e');
    const { item, revision } = await invoker.run(useCases.createItem, principal, {
      slug: SLUG,
      document: {
        type: 'page',
        defaultLocale: 'nl',
        locales: ['nl', 'en'],
        title: { nl: 'Rijen onder elkaar', en: 'Rows after each other' },
        lead: WIDE_LEAD,
        presentation: { layout: 'frame' },
        blocks: [...blocks, ...PARTS],
      } as never,
    });
    await invoker.run(useCases.publishItem, principal, {
      itemId: item.id,
      revisionId: revision.id,
      locale: 'nl',
    });
  });
}

/** Every row as numbers. A trimmed text box starts at its capitals, so its top is theirs. */
const measure = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('main > .row')].map((row) => {
      const box = row.getBoundingClientRect();
      const one = (selector: string) => {
        const element = row.querySelector<HTMLElement>(selector);
        const r = element?.getBoundingClientRect();
        return element && r
          ? {
              left: r.left - box.left,
              top: r.top - box.top,
              bottom: r.bottom - box.top,
              width: r.width,
              ratio: r.width / r.height,
              size: parseFloat(getComputedStyle(element).fontSize),
            }
          : null;
      };
      const title = row.querySelector<HTMLElement>('.row-title')!;
      const probe = document.createElement('span');
      probe.style.cssText = 'position:absolute;white-space:nowrap';
      const words = title.textContent!.split(' ').map((word) => {
        probe.textContent = word;
        title.append(probe);
        const { width } = probe.getBoundingClientRect();
        probe.remove();
        return width;
      });
      const img = row.querySelector('img');
      return {
        name: row.id.replace('block-', ''),
        top: box.top,
        bottom: box.bottom,
        width: box.width,
        right: parseFloat(getComputedStyle(row).columnGap) / 2 + box.width / 2,
        title: one('.row-title')!,
        text: one('.row-body > :first-child')!,
        body: one('.row-body')!,
        actions: one('.actions'),
        media: one('.row-box'),
        image: img && Number(img.getAttribute('width')) / Number(img.getAttribute('height')),
        longestWord: Math.max(...words),
        hyphens: getComputedStyle(title).hyphens,
      };
    })
  );
type Row = Awaited<ReturnType<typeof measure>>[number];

/** The share of a camera's photo left in the box: 3:2, or 2:3 upright. The seeded images are drawn
 *  at 16:9 and 4:5, which lose another part of themselves in the same box. */
const visible = (row: Row) => {
  const photo = row.image! > 1 ? 3 / 2 : 2 / 3;
  return Math.min(row.media!.ratio / photo, photo / row.media!.ratio);
};

function expectRows(rows: Row[], width: number, label: string) {
  const beside = width >= 1024;
  const gaps = rows.slice(1).map((row, i) => row.top - rows[i]!.bottom);
  for (const gap of gaps)
    expect(gap, `${label}: one distance between rows`).toBeCloseTo(gaps[0]!, 0);
  for (const row of rows) {
    const at = `${label}: ${row.name}`;
    const starts = [row.title, row.body, row.actions, row.media].flatMap((p) =>
      p ? [p.left] : []
    );
    for (const left of starts)
      expect(
        Math.min(Math.abs(left), beside ? Math.abs(left - row.right) : Infinity),
        `${at} starts on a line, not at ${left}`
      ).toBeLessThanOrEqual(1);
    if (beside && row.media) {
      expect(row.media.left, `${at}: image on the second line`).toBeGreaterThan(row.width / 2);
      const under = (row.title.top - row.media.top) / row.title.size;
      expect(under, `${at}: capitals under the edge of the image`).toBeGreaterThanOrEqual(0.15);
      expect(under, `${at}: capitals under the edge of the image`).toBeLessThanOrEqual(0.25);
    } else if (beside) {
      const apart = Math.abs(row.title.top - row.text.top);
      expect(apart, `${at}: title and text start at one height`).toBeLessThanOrEqual(2);
    } else if (row.media) {
      expect(row.media.top, `${at}: image under the text`).toBeGreaterThan(row.body.bottom);
    }
    if (width === 1440)
      expect(row.title.size / row.text.size, `${at}: title over text`).toBeGreaterThanOrEqual(2);
    // A word that does not fit may only break where the browser puts a hyphen.
    if (row.longestWord > row.title.width) expect(row.hyphens, at).toBe('auto');
  }
  const shown = (name: string) => visible(rows.find((row) => row.name === name)!);
  if (width === 1440) {
    expect(shown('portrait-short'), `${label}: portrait beside a sentence`).toBeGreaterThan(0.6);
    expect(shown('landscape-long'), `${label}: landscape beside 160 words`).toBeGreaterThan(0.85);
  }
  if (width === 390)
    expect(shown('portrait-short'), `${label}: portrait on a phone`).toBeGreaterThan(0.8);
}

export async function exerciseRows(page: Page) {
  await seedRows(page.request);
  let theme: Theme = DEFAULT_THEME;
  await page.route('**/_theme/*.css', async (route) =>
    route.fulfill({ response: await route.fetch(), body: themeCss(theme) })
  );
  for (const [name, next] of Object.entries(THEMES)) {
    theme = next;
    for (const width of [390, 768, 1024, 1440]) {
      const label = `${name} at ${width}px`;
      await page.setViewportSize({ width, height: 900 });
      // A query of its own, or the browser keeps the previous theme's stylesheet.
      expect((await page.goto(`/probe/${SLUG}?${name}-${width}`))?.status()).toBe(200);
      await page.evaluate(() => document.fonts.ready);
      const rows = await measure(page);
      expect(rows.map((row) => row.name)).toEqual([...EXAMPLES, 'long-word']);
      expectRows(rows, width, label);
      await expectWidePage(page, width, label);
      expect(await sizesProblems(page), label).toEqual([]);
      await layoutGate(page, label, 'main');
    }
    await expectNoAxeViolations(page, { label: `rows, ${name}`, dark: true });
    await page.setViewportSize(NARROW);
    await setTextSize(page, '200%');
    await layoutGate(page, `rows, ${name}, at 320 px and 200% text`, 'main');
  }
  // In the reading layout a row is part of the column: under each other at every width.
  await page.setViewportSize({ width: 1440, height: 900 });
  expect((await page.goto('/probe/blok-row-landscape-long'))?.status()).toBe(200);
  const [reading] = await measure(page);
  expect(reading!.media!.top).toBeGreaterThan(reading!.body.bottom);
  expect(reading!.media!.left).toBeCloseTo(reading!.title.left, 0);
  expect(await sizesProblems(page)).toEqual([]);
}
