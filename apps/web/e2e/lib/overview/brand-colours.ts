// A site with a heading colour and a dark pair for its lead story and its split page header
//, as a visitor sees it in the light and the dark palette: headings and card titles take
// the colour on page and surface and nowhere else, the lead story and the panel are dark with light
// text while the other cards stay as they were, and pointing at a card answers as before. Axe
// reads every text on the background it really stands on, which is how a panel that is missing
// from the list in type/headings.css shows. tokens.test.ts holds the lines of the stylesheet.
// On the site of opening-rows.ts, whose front page has the lead, the rows and the cards.
// Rejected: a test of its own (the run budget is full).
import { expect, test, type Page } from '@playwright/test';
import {
  BLOCK_DEFINITIONS as DEFS,
  DEFAULT_THEME,
  useCases,
  type Palette,
  type Principal,
} from '@mycel/core';
import { expectNoAxeViolations } from '../axe';
import { withInvoker } from '../invoker';
import { NARROW, layoutGate, setTextSize } from '../layout';
import { isA11y } from '../project';

const { light, dark } = DEFAULT_THEME.palettes;
const COLOURS = {
  light: {
    ...light,
    heading: '#1f4f8f',
    leadStory: { foreground: '#ffffff', background: '#10233f' },
    splitHeader: { foreground: '#ffffff', background: '#3a1030' },
  },
  // No pair for the lead here: in the dark palette it is a card like the others.
  dark: {
    ...dark,
    heading: '#9cc3f5',
    splitHeader: { foreground: '#f2f2f0', background: '#2c0d25' },
  },
} satisfies Record<'light' | 'dark', Palette>;

const rgb = (hex: string) =>
  `rgb(${[1, 3, 5].map((offset) => parseInt(hex.slice(offset, offset + 2), 16)).join(', ')})`;
const paint = (page: Page, selector: string) =>
  page
    .locator(selector)
    .first()
    .evaluate((el) => {
      const { color, backgroundColor } = getComputedStyle(el);
      return [color, backgroundColor];
    });
const colourOf = async (page: Page, selector: string) => (await paint(page, selector))[0];

const text = (words: string) => ({
  nl: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: words }] }] },
});
const block = (type: keyof typeof DEFS, props: object) => ({
  type,
  version: DEFS[type].version,
  props,
});
const more = (label: string) => [
  { label: { nl: label }, target: { kind: 'url', url: 'https://example.org/meer' } },
];

export async function exerciseBrandColours(
  page: Page,
  { path, principal, imageId }: { path: string; principal: Principal; imageId: string }
) {
  await withInvoker(async (invoker) => {
    const { item, revision } = await invoker.run(useCases.createItem, principal, {
      slug: 'merk',
      document: {
        type: 'page',
        defaultLocale: 'nl',
        locales: ['nl'],
        title: { nl: 'Een stad waar iedereen kan wonen en rondkomen' },
        lead: { nl: 'Wat we dit jaar doen, en hoe je kunt helpen in je eigen buurt.' },
        heroImageId: imageId,
        heroAlt: { nl: 'Mensen op de kade' },
        presentation: {
          header: 'split',
          action: {
            label: { nl: 'Doe mee' },
            target: { kind: 'url', url: 'https://example.org/' },
          },
        },
        blocks: [
          block('heading', { text: { nl: 'Wat we doen' } }),
          block('callout', {
            variant: 'warning',
            title: { nl: 'Let op' },
            body: text('De brug is dicht.'),
          }),
          block('faq', {
            title: { nl: 'Vragen' },
            variant: 'accordion',
            entries: [{ question: { nl: 'Kan ik helpen?' }, answer: text('Graag.') }],
          }),
          block('cards', {
            accent: 'filled',
            cards: ['Word lid', 'Help mee'].map((title) => ({
              title: { nl: title },
              body: { nl: 'Samen staan we sterker.' },
              actions: more(title),
            })),
          }),
          block('cta', {
            title: { nl: 'Teken nu' },
            body: { nl: 'Elke naam telt.' },
            actions: more('Teken'),
          }),
        ],
      },
    } as never);
    await invoker.run(useCases.publishItem, principal, {
      itemId: item.id,
      revisionId: revision.id,
      locale: 'nl',
    });
    const { version } = await invoker.run(useCases.getSiteTheme, principal, {});
    await invoker.run(useCases.updateSiteTheme, principal, {
      baseVersion: version,
      theme: { ...DEFAULT_THEME, palettes: COLOURS },
    });
  });

  await page.setViewportSize({ width: 1280, height: 900 });
  const shot = async (name: string) => {
    if (isA11y())
      await page.screenshot({ path: test.info().outputPath(`${name}.png`), fullPage: true });
  };
  for (const mode of ['light', 'dark'] as const) {
    const p: Palette = COLOURS[mode];
    const heading = rgb(p.heading!);
    await page.emulateMedia({ colorScheme: mode });
    await page.mouse.move(0, 0);

    // A query of its own: the page stays fresh in the browser for a minute, with the theme before.
    await page.goto(`${path}?brand=${mode}`);
    const lead = '.lead-story';
    const card = '.overview-cards:not(.overview-opening) .overview-card';
    const title = '.overview-card-title a';
    expect(await colourOf(page, '.block.heading'), `${mode}, a heading`).toBe(heading);
    expect(await colourOf(page, `.recent-story ${title}`), `${mode}, a row`).toBe(heading);
    expect(await colourOf(page, `${card} ${title}`), `${mode}, a card`).toBe(heading);
    const surface = [rgb(p.surface.foreground), rgb(p.surface.background)];
    expect(await paint(page, card), `${mode}, the other cards`).toEqual(surface);
    const own = p.leadStory && [rgb(p.leadStory.foreground), rgb(p.leadStory.background)];
    expect(await paint(page, lead), `${mode}, the lead`).toEqual(own ?? surface);
    expect(await colourOf(page, `${lead} ${title}`), `${mode}, its title`).toBe(
      own?.[0] ?? heading
    );
    await shot(`brand-front-${mode}`);
    // Pointed at, each turns its own pair round, and its title goes along.
    const turned = [rgb(p.primary.foreground), rgb(p.primary.background)];
    await page.locator(card).first().hover();
    expect(await paint(page, card), `${mode}, a card pointed at`).toEqual(turned);
    expect(await colourOf(page, `${card} ${title}`)).toBe(turned[0]);
    await page.locator(lead).hover();
    expect(await paint(page, lead), `${mode}, the lead pointed at`).toEqual(
      own ? [own[1], own[0]] : turned
    );
    expect(await colourOf(page, `${lead} ${title}`)).toBe(own?.[1] ?? turned[0]);
    await page.mouse.move(0, 0);

    await page.goto(`${path.replace(/[^/]+$/, 'merk')}?brand=${mode}`);
    const panel = p.splitHeader!;
    expect(await paint(page, '.page-split'), `${mode}, the split header`).toEqual([
      rgb(panel.foreground),
      rgb(panel.background),
    ]);
    expect(await colourOf(page, '.page-split h1')).toBe(rgb(panel.foreground));
    expect(await colourOf(page, '.block.heading')).toBe(heading);
    // On a panel nobody measured the colour on, a heading is in that panel's text colour.
    for (const selector of [
      '.callout-warning',
      '.faq-accordion summary',
      '.cards-filled .cards-item',
      '.cta-band',
    ]) {
      const colour = await colourOf(page, `${selector} :is(h2, h3)`);
      expect(colour, `${mode}, ${selector}`).toBe(await colourOf(page, selector));
      expect(colour, `${mode}, ${selector}`).not.toBe(heading);
    }
    await shot(`brand-page-${mode}`);
  }
  await page.emulateMedia({ colorScheme: 'light' });
  await expectNoAxeViolations(page, { label: 'brand colours, a page', dark: true });
  await page.goto(`${path}?brand=axe`);
  await expectNoAxeViolations(page, { label: 'brand colours, the front page', dark: true });
  await page.setViewportSize(NARROW);
  await setTextSize(page, '200%');
  await layoutGate(page, 'a larger title on the lead story', 'main');
  await shot('brand-front-320-200');
  await setTextSize(page, '16px');
  await page.setViewportSize({ width: 1280, height: 900 });
}
