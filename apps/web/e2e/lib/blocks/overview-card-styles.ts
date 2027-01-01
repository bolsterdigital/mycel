// Every article card style a site's theme can choose (`cardStyle`, with `cardImage`) under every
// answer to the pointer (`cardHover`), in a browser on a site of its own: the pair the card
// stands in at rest, what it paints when pointed at and how far its image zooms, in the light and
// the dark palette, the shape of its image area, axe on every style at rest and in focus (the
// facts line is the caption colour of the background it stands on, which only a rendered page can
// measure), the rhythm and order of its text (card-rhythm.ts), and the layout at 320 px with 200%
// text. tokens.test.ts holds the lines each choice
// adds; this proves the stylesheet that reads them. The palettes link in their own text colour,
// as Tegenmacht's does: a style whose hover leant on the link colour would show no change at all
// there (MY-309), and every style must.
// Rejected: switching the theme of the shared `probe` tenant, which repaints every other test's
// cards while it runs.
import {
  CARD_HOVERS,
  CARD_IMAGES,
  CARD_STYLES,
  DEFAULT_THEME,
  systemPrincipal,
  useCases,
  type CardHover,
  type CardStyle,
  type Palette,
} from '@mycel/core';
import { testTenant } from '@mycel/db/testing';
import { expect, test, type Page } from '@playwright/test';
import { callApi } from '../api';
import { expectNoAxeViolations } from '../axe';
import { asOwner, withInvoker } from '../invoker';
import { NARROW, layoutGate, setTextSize } from '../layout';
import { isA11y } from '../project';
import { expectCardRhythm } from '../overview/card-rhythm';
import { zoomOf } from './overview-cards';

const rgb = (hex: string) =>
  `rgb(${[1, 3, 5].map((offset) => parseInt(hex.slice(offset, offset + 2), 16)).join(', ')})`;
const NONE = 'rgba(0, 0, 0, 0)';

type Paint = {
  color: string;
  background: string;
  facts: string;
  title: string;
  mark: string;
  line: string;
};

/** The default palettes with links in the text colour, which `checkTheme` allows. */
const SAME_LINK = Object.fromEntries(
  (['light', 'dark'] as const).map((mode) => {
    const p = DEFAULT_THEME.palettes[mode];
    return [mode, { ...p, link: p.body.foreground }];
  })
) as Record<'light' | 'dark', Palette>;

/** The pair each style stands in at rest. */
const atRest = (style: CardStyle, p: Palette) => {
  const { foreground, background } =
    p[({ surface: 'surface', outline: 'body', plain: 'body', primary: 'primary' } as const)[style]];
  const color = rgb(foreground);
  return {
    color,
    background: style === 'plain' ? NONE : rgb(background),
    title: color,
    mark: NONE,
  };
};

/** What a card paints when pointed at, from its paint at rest and the palette's primary pair. */
function pointedAt(style: CardStyle, hover: CardHover, p: Palette, rest: Paint): Paint {
  const text = rgb(p.primary.foreground);
  const plane = rgb(p.primary.background);
  // The primary card turns its own pair round, whether it fills or marks.
  const [fg, bg] = style === 'primary' ? [plane, text] : [text, plane];
  // No panel to turn, so its title is marked whatever the choice.
  if (style === 'plain') return { ...rest, facts: rest.color, title: fg, mark: bg };
  switch (hover) {
    case 'line':
      return { ...rest, line: `3px ${style === 'primary' ? text : plane}` };
    case 'image':
      return { ...rest, title: fg, mark: bg };
    case 'fill':
    case 'still':
      return { color: fg, background: bg, facts: fg, title: fg, mark: NONE, line: `1px ${NONE}` };
  }
}

export async function exerciseCardStyles(page: Page, stamp: string) {
  // Sixteen combinations, each in two palettes and seven of them under axe: some 8 s here and up
  // to twice that in CI, too near the default for a runner under load.
  test.setTimeout(60_000);
  const slug = `cards-${stamp}`;
  const tenant = await asOwner((owner) =>
    testTenant(owner, slug, {
      name: 'Card styles',
      locales: ['nl'],
      platformDomain: process.env['PLATFORM_DOMAIN']!,
    })
  );
  const principal = systemPrincipal(tenant.id, 'e2e');
  // Through the API with a key of this site: the e2e invoker has no image processor.
  const { token } = await withInvoker((invoker) =>
    invoker.run(useCases.createKey, principal, { name: 'e2e', capabilities: ['media:write'] })
  );
  const upload = useCases.uploadMedia.examples[0]!.input;
  const image = await callApi<{ id: string }>(page.request, 'media.upload', upload, token);
  await withInvoker(async (invoker) => {
    const section = await invoker.run(useCases.createSection, principal, {
      slug: 'nieuws',
      title: { nl: 'Nieuws' },
    });
    const publish = (itemId: string, revisionId: string) =>
      invoker.run(useCases.publishItem, principal, { itemId, revisionId, locale: 'nl' });
    for (const [itemSlug, title, featuredImageId] of [
      ['vrijwilliger', 'Een dag met een vrijwilliger', undefined],
      // Longer than its neighbour's by some lines: the facts of both still stand on one line.
      [
        'fauna',
        'Zes nieuwe faunapassages in één jaar, en waarom het er langs de rivier twaalf hadden moeten zijn',
        image.id,
      ],
    ] as const) {
      const { item, revision } = await invoker.run(useCases.createItem, principal, {
        slug: itemSlug,
        document: {
          type: 'article',
          defaultLocale: 'nl',
          locales: ['nl'],
          title: { nl: title },
          lead: { nl: `Kort over ${title.toLowerCase()}, in één zin die op een kaart past.` },
          sectionIds: [section.id],
          ...(featuredImageId ? { featuredImageId } : {}),
          blocks: [],
        },
      });
      await publish(item.id, revision.id);
    }
    const { item, revision } = await invoker.run(useCases.createItem, principal, {
      slug: 'kaarten',
      document: {
        type: 'page',
        defaultLocale: 'nl',
        locales: ['nl'],
        title: { nl: 'Kaarten' },
        blocks: [{ type: 'overview', version: 1, props: { sectionId: section.id } }],
      },
    });
    await publish(item.id, revision.id);
  });

  // The newest has an image, the other the placeholder.
  const card = page.locator('.overview-card').first();
  const placeholder = page.locator('.overview-card > .card-placeholder');
  const paint = (): Promise<Paint> =>
    card.evaluate((c) => {
      const own = getComputedStyle(c);
      const line = getComputedStyle(c, '::after');
      const title = getComputedStyle(c.querySelector('.overview-card-title a')!);
      return {
        color: own.color,
        background: own.backgroundColor,
        facts: getComputedStyle(c.querySelector('.overview-meta')!).color,
        title: title.color,
        mark: title.backgroundColor,
        line: `${line.borderTopWidth} ${line.borderTopColor}`,
      };
    });

  for (const [index, cardStyle] of CARD_STYLES.entries()) {
    // Both image shapes pass by, each under two styles.
    const cardImage = CARD_IMAGES[index % CARD_IMAGES.length]!;
    for (const cardHover of CARD_HOVERS) {
      await withInvoker(async (invoker) => {
        const { version } = await invoker.run(useCases.getSiteTheme, principal, {});
        await invoker.run(useCases.updateSiteTheme, principal, {
          baseVersion: version,
          theme: { ...DEFAULT_THEME, palettes: SAME_LINK, cardStyle, cardImage, cardHover },
        });
      });
      const label = `${cardStyle}, ${cardImage}, ${cardHover}`;
      for (const mode of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme: mode });
        await page.mouse.move(0, 0);
        // A query of its own: the page may stay fresh in the browser for a minute, with the
        // previous style's stylesheet in it.
        const path = `/${slug}/kaarten?card=${cardStyle}-${cardHover}-${mode}`;
        expect((await page.goto(path))?.status()).toBe(200);
        await expect(page.locator('.overview-card')).toHaveCount(2);
        const rest = await paint();
        expect(rest, `${label}, ${mode}, at rest`).toMatchObject(
          atRest(cardStyle, SAME_LINK[mode])
        );
        expect(await zoomOf(card), `${label}, ${mode}, zoom at rest`).toBe(1);
        const box = (await card.boundingBox())!;
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        const hover = await paint();
        expect(hover, `${label}, ${mode}, pointed at`).toEqual(
          pointedAt(cardStyle, cardHover, SAME_LINK[mode], rest)
        );
        // Pointing at a card shows, whatever the style.
        expect(hover, `${label}, ${mode}, pointed at differs from at rest`).not.toEqual(rest);
        expect(await zoomOf(card), `${label}, ${mode}, zoom`).toBe(
          cardHover === 'still' ? 1 : 1.05
        );
      }
      await page.emulateMedia({ colorScheme: 'light' });
      await page.mouse.move(0, 0);
      // The text of a card in focus, where it differs from what axe reads elsewhere: `line` leaves
      // it as it is at rest, `still` paints as `fill` does, a card without a panel always the same.
      if (isA11y() && (cardHover === 'fill' || (cardHover === 'image' && cardStyle !== 'plain'))) {
        await card.locator('a').focus();
        await expectNoAxeViolations(page, { label: `card style ${label} in focus`, dark: true });
        await card.locator('a').blur();
      }
    }

    // The image area has the site's one shape, also on the placeholder of a card without image.
    const label = `${cardStyle}, ${cardImage}`;
    const [w, h] = cardImage.split(':').map(Number) as [number, number];
    for (const area of [card.locator('.campaign-card-image'), placeholder]) {
      const { width, height } = (await area.boundingBox())!;
      expect(Math.abs(width / height - w / h), `${label}: image area`).toBeLessThan(0.02);
    }
    await expectCardRhythm(page, label, { framed: cardStyle !== 'plain' });
    await expectNoAxeViolations(page, { label: `card style ${label}`, dark: true });
    await page.setViewportSize(NARROW);
    await setTextSize(page, '200%');
    await layoutGate(page, `card style ${label} at 320 px and 200% text`, 'main');
    await setTextSize(page, '16px');
    await page.setViewportSize({ width: 1280, height: 900 });
  }
}
