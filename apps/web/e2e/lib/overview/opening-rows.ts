// The recent stories of an editorial opening as a visitor sees them: beside the lead, four rows
// with a title, a date and a small square of the story's image, or of the site's placeholder when
// it has none; no summary and no surface of their own. Pointed at, a row zooms its image and marks
// its title, and nothing inverts. On a phone with its text at 200% the square gives way to the
// title, and a word under ten letters is not hyphenated there. A row measures itself: beside the
// lead on a narrower laptop its title and its image are smaller than on a wide one.
// On the same page, in the frame layout: a heading of the page is a step under what it was and
// still clearly above a card's title, and the credit under the lead is as small as under any
// other image.
// A site of its own, because the opening of `probe` lists whatever another test published last.
// Assertions are relational where CI's wider font would move a pixel size; the two heading sizes
// are the brief's own numbers. Rejected: a test of its own (the run budget is full; the opening's
// task in ui-gate.spec.ts calls this) and faking a missing image in the page (the placeholder
// comes from the read, which is what changed).
import { expect, type Locator, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { BLOCK_DEFINITIONS as DEFS, systemPrincipal, useCases } from '@mycel/core';
import { testTenant } from '@mycel/db/testing';
import { callApi } from '../api';
import { expectNoAxeViolations } from '../axe';
import { asOwner, withInvoker } from '../invoker';
import { NARROW, layoutGate, setTextSize } from '../layout';
import { isA11y } from '../project';
import { exerciseBrandColours } from './brand-colours';

const NEWSLETTER = 'Nieuwsbrief november: tien bruggen voor de winter';
const LONG = 'Faunapassages voor otters en andere dieren langs de drukste wegen van de stad';

/** A front page in the frame layout with an opening, a heading, an image and a row of cards, on a
 *  site of its own with six articles besides the lead. */
async function seedOpeningRows(page: Page) {
  const slug = `rows-${randomUUID().slice(0, 8)}`;
  const tenant = await asOwner((owner) =>
    testTenant(owner, slug, {
      name: 'Opening rows',
      locales: ['nl'],
      platformDomain: process.env['PLATFORM_DOMAIN']!,
    })
  );
  const principal = systemPrincipal(tenant.id, 'e2e');
  // Through the API with a key of this site: the e2e invoker has no image processor.
  const { token } = await withInvoker((invoker) =>
    invoker.run(useCases.createKey, principal, { name: 'e2e', capabilities: ['media:write'] })
  );
  const image = await callApi<{ id: string }>(
    page.request,
    'media.upload',
    {
      ...useCases.uploadMedia.examples[0]!.input,
      credit: { work: null, photographer: 'Sam de Vries' },
    },
    token
  );
  await withInvoker(async (invoker) => {
    const header = { defaultLocale: 'nl', locales: ['nl'] };
    const publish = (itemId: string, revisionId: string) =>
      invoker.run(useCases.publishItem, principal, { itemId, revisionId, locale: 'nl' });
    const article = async (itemSlug: string, title: string, extra: object = {}) => {
      const made = await invoker.run(useCases.createItem, principal, {
        slug: itemSlug,
        document: { ...header, type: 'article', title: { nl: title }, blocks: [], ...extra },
      } as never);
      await publish(made.item.id, made.revision.id);
      return made.item.id;
    };
    // Oldest first: the opening lists by first publication, newest first.
    await article('zesde', 'Het zesde verhaal past er niet meer bij');
    await article('vijfde', NEWSLETTER, { lead: { nl: 'Kort erover.' } });
    // For members with its lead as the teaser: publishing asks for that lead.
    await article('leden', 'Alleen voor leden', {
      access: { level: 'members' },
      lead: { nl: 'Wat leden deze maand lezen.' },
    });
    await article('zonder-foto', LONG);
    await article('met-foto', 'Nieuwe bomen langs de singel', {
      featuredImageId: image.id,
      lead: { nl: 'Een inleiding die een kleine rij niet toont.' },
    });
    const lead = await article('kade', 'Wat er verandert aan de kade', {
      lead: { nl: 'De buurt maakt ruimte voor wandelaars.' },
      heroImageId: image.id,
      heroAlt: { nl: 'Mensen op de kade' },
    });
    const block = (type: 'overview' | 'heading' | 'image', props: object) => ({
      type,
      version: DEFS[type].version,
      props,
    });
    const home = await invoker.run(useCases.createItem, principal, {
      slug: 'voorpagina',
      document: {
        ...header,
        type: 'page',
        title: { nl: 'Voorpagina' },
        presentation: { layout: 'frame' },
        blocks: [
          block('overview', { layout: 'opening', limit: '4', pinned: [{ itemId: lead }] }),
          block('heading', { text: { nl: 'Nieuws uit de buurt' } }),
          block('image', { mediaId: image.id, decorative: true, alt: null }),
          block('overview', { source: 'article', limit: '3', width: 'wide' }),
        ],
      },
    } as never);
    await publish(home.item.id, home.revision.id);
  });
  return { path: `/${slug}/voorpagina`, principal, imageId: image.id };
}

const fontSize = (page: Page, selector: string) =>
  page
    .locator(selector)
    .first()
    .evaluate((el) => parseFloat(getComputedStyle(el).fontSize));

/** How a card is painted and how far its image is zoomed: the measures of overview-cards.ts,
 *  handed in because that file calls this one. */
interface CardMeasures {
  paint: (card: Locator) => Promise<{ inverted: boolean; underline: string }>;
  zoomOf: (card: Locator) => Promise<number>;
}

export async function exerciseOpeningRows(page: Page, { paint, zoomOf }: CardMeasures) {
  const site = await seedOpeningRows(page);
  const { path } = site;
  const opening = page.locator('.overview-opening');
  const rows = opening.locator('.recent-story');
  const row = (title: string) => rows.filter({ hasText: title });
  await page.setViewportSize({ width: 1280, height: 900 });
  expect((await page.goto(path))?.status()).toBe(200);
  await page.evaluate(() => document.fonts.ready);

  // Four rows, newest first; the sixth article stays out. Each is a title and a date, never a
  // summary, and the one for members says so on the same line.
  await expect(rows.locator('.overview-card-title')).toHaveText([
    'Nieuwe bomen langs de singel',
    LONG,
    'Alleen voor leden',
    NEWSLETTER,
  ]);
  await expect(rows.locator('time.overview-date')).toHaveCount(4);
  await expect(rows.locator('.overview-excerpt')).toHaveCount(0);
  await expect(opening).not.toContainText('Een inleiding die een kleine rij niet toont.');
  await expect(row('Alleen voor leden').locator('.overview-meta')).toContainText('Voor leden');

  // The image is a small square that asks for a small file; without one the placeholder has the
  // same square.
  const picture = row('Nieuwe bomen').locator('.campaign-card-image');
  const placeholder = row(LONG).locator('.card-placeholder');
  await expect(picture.locator('img')).toHaveAttribute('sizes', '6rem');
  const square = (await picture.boundingBox())!;
  const empty = (await placeholder.boundingBox())!;
  expect(Math.abs(square.width - square.height)).toBeLessThan(1);
  expect(Math.abs(empty.width - empty.height)).toBeLessThan(1);
  expect(Math.abs(square.width - empty.width)).toBeLessThan(1);
  expect(await placeholder.innerText()).toBe('O');

  // Beside the lead, from its upper edge and not past its lower one, with nothing painted behind.
  const lead = (await opening.locator('.lead-story').boundingBox())!;
  const boxes = await rows.evaluateAll((all) =>
    all.map((r) => {
      const { x, y, bottom } = r.getBoundingClientRect();
      return { x, y, bottom, background: getComputedStyle(r).backgroundColor };
    })
  );
  expect(Math.abs(boxes[0]!.y - lead.y)).toBeLessThan(1);
  // The first title itself stands on that edge, not a row's inset under it.
  const firstText = (await rows.first().locator('.recent-story-text').boundingBox())!;
  expect(Math.abs(firstText.y - lead.y)).toBeLessThan(1);
  for (const box of boxes) {
    expect(box.x).toBeGreaterThan(lead.x + lead.width);
    expect(box.bottom).toBeLessThanOrEqual(lead.y + lead.height + 1);
    expect(box.background).toBe('rgba(0, 0, 0, 0)');
  }

  // The lead's title stops at four fifths of its line beside the rows; on a phone it has the whole.
  const titleShare = () =>
    opening
      .locator('.lead-story .overview-card-title')
      .evaluate((el) => el.getBoundingClientRect().width / el.parentElement!.clientWidth);
  expect(await titleShare()).toBeLessThanOrEqual(0.8);

  // Pointed at: the image zooms in its square, the title takes the primary pair, the row stays
  // on the page's pair.
  const [x, y] = [square.x + square.width / 2, square.y + square.height / 2];
  expect(await zoomOf(row('Nieuwe bomen'))).toBe(1);
  await page.mouse.move(x, y);
  expect(await zoomOf(row('Nieuwe bomen'))).toBe(1.05);
  const pointed = await paint(row('Nieuwe bomen'));
  expect(pointed).toMatchObject({ inverted: false, underline: 'none' });
  expect(
    await row('Nieuwe bomen')
      .locator('.overview-card-title a')
      .evaluate((a) => {
        const probe = document.createElement('i');
        probe.style.background = 'var(--color-primary-bg)';
        a.closest('li')!.append(probe);
        const same =
          getComputedStyle(a).backgroundColor === getComputedStyle(probe).backgroundColor;
        probe.remove();
        return same;
      })
  ).toBe(true);
  await page.mouse.move(0, 0);

  // The credit under the lead is as small as the one under an image of the page.
  expect(await fontSize(page, '.lead-story .credit')).toBe(
    await fontSize(page, 'figcaption > .credit')
  );
  expect(await fontSize(page, '.lead-story .credit')).toBeLessThan(
    await fontSize(page, '.lead-story .overview-excerpt')
  );

  // A row measures itself: a third of a narrower block gives a smaller title and a smaller image.
  const measures = async () => ({
    title: await fontSize(page, '.recent-story .overview-card-title'),
    image: (await picture.boundingBox())!.width,
    beside: (await rows.first().boundingBox())!.x > lead.x,
  });
  const wide = await measures();
  await page.setViewportSize({ width: 900, height: 900 });
  const slim = await measures();
  expect(slim.beside).toBe(true);
  expect(slim.title).toBeLessThan(wide.title);
  expect(slim.title).toBeGreaterThanOrEqual(0.89 * wide.title - 0.1);
  expect(slim.image).toBeLessThan(wide.image);
  await page.setViewportSize({ width: 1280, height: 900 });

  // A heading of a frame page: under 47 px on a laptop and under 28 px on a phone, where it was
  // until 2027-01, and clearly above the title of a card on both.
  const sizes = async () => ({
    heading: await fontSize(page, 'main > .heading'),
    card: await fontSize(page, '.overview-cards .overview-card-title'),
  });
  const laptop = await sizes();
  expect(laptop.heading).toBeLessThan(47);
  expect(laptop.heading).toBeGreaterThan(1.5 * laptop.card);
  await page.setViewportSize({ width: 390, height: 844 });
  const phone = await sizes();
  expect(phone.heading).toBeLessThan(28);
  expect(phone.heading).toBeGreaterThan(1.15 * phone.card);
  expect(await titleShare()).toBeGreaterThan(0.8);
  // Under the lead on a phone, the image still at the end of the line.
  const under = (await rows.first().boundingBox())!;
  const below = (await opening.locator('.lead-story').boundingBox())!;
  expect(under.y).toBeGreaterThanOrEqual(below.y + below.height);

  // 320 px: the square stays beside the title. With the text at 200% it gives way: the title has
  // the whole row, breaks inside it, and the row stays a target of 44 px.
  await page.setViewportSize(NARROW);
  await expect(picture).toBeVisible();
  await setTextSize(page, '200%');
  await expect(picture).toBeHidden();
  await expect(placeholder).toBeHidden();
  await layoutGate(page, 'opening rows at 320 px and 200% text', 'main');
  const narrow = await row(LONG).evaluate((r) => {
    const text = r.querySelector('.recent-story-text')!.getBoundingClientRect();
    const title = r.querySelector<HTMLElement>('.overview-card-title a')!;
    const box = r.getBoundingClientRect();
    // The marker behind a pointed-at title reaches a few pixels past its letters.
    const mark = parseFloat(getComputedStyle(title).paddingInlineStart) + 1;
    return {
      share: text.width / box.width,
      height: box.height,
      inside: [...title.getClientRects()].every(
        (line) => line.left >= box.left - mark && line.right <= box.right + mark
      ),
    };
  });
  // The title has the whole row there, so "november" stays whole: only a word of ten letters or
  // more is hyphenated.
  const broken = await rows.evaluateAll((all) =>
    all.flatMap((r) => {
      const text = r.querySelector('.overview-card-title a')!.firstChild as Text;
      return [...text.data.matchAll(/\p{L}+/gu)]
        .filter((word) => word[0].length < 10)
        .filter((word) => {
          const range = document.createRange();
          range.setStart(text, word.index);
          range.setEnd(text, word.index + word[0].length);
          return range.getClientRects().length > 1;
        })
        .map((word) => word[0]);
    })
  );
  expect(broken).toEqual([]);
  expect(narrow.share).toBeGreaterThan(0.99);
  expect(narrow.height).toBeGreaterThanOrEqual(44);
  expect(narrow.inside).toBe(true);
  if (isA11y()) await expectNoAxeViolations(page, { label: 'opening rows', dark: true });
  await setTextSize(page, '16px');
  await exerciseBrandColours(page, site);
}
