// Floating pairs in the browser: the rendered overview, Cards CTA and byline name the parts
// that travel between pages in both directions. Names clear after each transition; reduced
// motion and disabled JavaScript still allow navigation. A card's image leaves as the reader saw
// it, zoomed in inside its frame, not at the size it has outside it.
// A probe added before the page's own script records what is named at each side in
// `sessionStorage`, which both pages of the tab share: in the old page it listens to `pageswap`
// from `load` on, so after `transitions.js`; in the new page it waits for the transition's
// `ready`, by which the page's `pagereveal` listener has run. Nothing in production code knows of
// the test. Rejected: a test hook in `transitions.js`, which would stay public.
// Called from ui-gate.spec.ts: the spec budget allows no new file.

import { expect, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { systemPrincipal, useCases } from '@mycel/core';
import { LONG, seedOverviewCards, zoomOf } from '../blocks/overview-cards';
import { tenantId, withInvoker } from '../invoker';
import { isA11y } from '../project';
import { transitionSettled } from './transition';

interface Side {
  transition: boolean;
  media: string[];
  title: string[];
  portrait: string[];
}

function probe() {
  const where = (el: Element) => {
    if (el.matches('.cards-item :is(h2, h3, h4, h5, h6)')) return 'cards-title';
    if (el.matches('.page-meta a:not(.section-link)')) return 'byline-link';
    if (el.matches('.person-portrait img')) return 'profile-portrait';
    if (el.closest('.overview-card')) return 'card';
    if (el.closest('.page-hero')) return 'header';
    return el.tagName.toLowerCase();
  };
  const named = (name: string) =>
    [...document.querySelectorAll('body *')]
      .filter((el) => getComputedStyle(el).viewTransitionName === name)
      .map(where);
  const record = (key: string, transition: boolean) =>
    sessionStorage.setItem(
      key,
      JSON.stringify({
        transition,
        media: named('doc-media'),
        title: named('doc-title'),
        portrait: named('person-portrait'),
      })
    );
  addEventListener('load', () =>
    addEventListener('pageswap', (event) => record('probe.swap', !!event.viewTransition))
  );
  addEventListener('pagereveal', (event) => {
    const transition = event.viewTransition;
    if (!transition) return record('probe.reveal', false);
    transition.ready.then(
      () => {
        const animations = document.getAnimations();
        // Sample the real group at three positions before the first frame. Restore its
        // clock so the normal finish and cleanup still run, even on a busy runner.
        const title = animations.find(
          (a) =>
            a.effect instanceof KeyframeEffect &&
            a.effect.pseudoElement === '::view-transition-group(doc-title)'
        );
        if (title?.effect instanceof KeyframeEffect) {
          const start = title.currentTime;
          const duration = Number(title.effect.getComputedTiming().duration);
          const positions = [0, 0.5, 0.99].map((fraction) => {
            title.currentTime = duration * fraction;
            const css = getComputedStyle(
              document.documentElement,
              '::view-transition-group(doc-title)'
            );
            return new DOMMatrix(css.transform).m42;
          });
          title.currentTime = start;
          sessionStorage.setItem('probe.positions', JSON.stringify(positions));
        }
        // The size the image leaves with: its group before the first frame, scale included.
        const media = animations.find(
          (a) =>
            a.effect instanceof KeyframeEffect &&
            a.effect.pseudoElement === '::view-transition-group(doc-media)'
        );
        if (media) {
          const start = media.currentTime;
          media.currentTime = 0;
          const css = getComputedStyle(
            document.documentElement,
            '::view-transition-group(doc-media)'
          );
          const { a, d } = new DOMMatrix(css.transform);
          sessionStorage.setItem(
            'probe.departure',
            JSON.stringify([parseFloat(css.width) * a, parseFloat(css.height) * d])
          );
          media.currentTime = start;
        }
        const timings = animations.flatMap(({ effect }) => {
          if (!(effect instanceof KeyframeEffect) || !effect.pseudoElement) return [];
          const { duration, delay } = effect.getComputedTiming();
          return [
            {
              pseudo: effect.pseudoElement,
              duration,
              delay,
              easing: effect.getKeyframes()[0]?.easing,
            },
          ];
        });
        sessionStorage.setItem('probe.timings', JSON.stringify(timings));
        record('probe.reveal', true);
      },
      () => record('probe.reveal', false)
    );
  });
}

/** What the probe saw on both sides of the last navigation; clears it for the next. */
async function sides(page: Page) {
  await expect
    .poll(() => page.evaluate(() => sessionStorage.getItem('probe.reveal')))
    .not.toBeNull();
  return page.evaluate(() => {
    const read = (key: string) => JSON.parse(sessionStorage.getItem(key) ?? 'null');
    const out = {
      swap: read('probe.swap') as Side | null,
      reveal: read('probe.reveal') as Side | null,
      positions: read('probe.positions') as [number, number, number] | null,
      departure: read('probe.departure') as [number, number] | null,
      timings: (read('probe.timings') ?? []) as {
        pseudo: string;
        duration: number;
        delay: number;
        easing: string;
      }[],
    };
    sessionStorage.removeItem('probe.swap');
    sessionStorage.removeItem('probe.reveal');
    sessionStorage.removeItem('probe.positions');
    sessionStorage.removeItem('probe.departure');
    sessionStorage.removeItem('probe.timings');
    return out;
  });
}

const one = (where: string, title: string): Side => ({
  transition: true,
  media: [where],
  title: [title],
  portrait: [],
});

const none: Side = { transition: false, media: [], title: [], portrait: [] };

async function expectSides(page: Page, swap: Side, reveal: Side, frame?: number[]) {
  if (isA11y()) {
    const observed = await sides(page);
    if (frame) expect(observed.departure!.map(Math.round), 'the image leaves').toEqual(frame);
    expect(observed.swap).toEqual(swap);
    expect(observed.reveal).toEqual(reveal);
    const snapshots = observed.timings.map(({ pseudo }) => pseudo);
    if (reveal.title.length && reveal.media.length) {
      expect(snapshots).toContain('::view-transition-group(doc-title)');
      const [from, middle, to] = observed.positions!;
      expect(middle).toBeGreaterThan(Math.min(from, to));
      expect(middle).toBeLessThan(Math.max(from, to));
      for (const timing of observed.timings) {
        if (timing.pseudo.endsWith('(doc-title)')) {
          expect(timing).toMatchObject({
            duration: 250,
            delay: 0,
            easing: 'cubic-bezier(0.22, 0.61, 0.36, 1)',
          });
        } else {
          expect(timing.duration, timing.pseudo).toBe(250);
        }
      }
    }
    for (const [elements, name] of [
      [reveal.media, 'doc-media'],
      [reveal.title, 'doc-title'],
      [reveal.portrait, 'person-portrait'],
    ] as const) {
      if (!elements.length) continue;
      expect(snapshots).toContain(`::view-transition-old(${name})`);
      expect(snapshots).toContain(`::view-transition-new(${name})`);
    }
  }
  await transitionSettled(page);
  await expect(page.locator('[data-transition]')).toHaveCount(0);
}

async function openPairSource(page: Page, path: string) {
  if (isA11y()) await page.addInitScript(probe);
  expect((await page.goto(path))?.status()).toBe(200);
  // Consume the initial reveal before clicking. Otherwise sides() can read it before the
  // destination's view transition is ready and mistake it for that navigation's reveal.
  if (isA11y()) await sides(page);
}

export async function exerciseFloatingPairs(page: Page) {
  const path = await seedOverviewCards(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await openPairSource(page, path);
  await expect(page.locator('script[src="/_site/transitions.js"]')).toHaveAttribute(
    'blocking',
    'render'
  );
  const card = page.locator('.overview-card').filter({ hasText: LONG });

  expect(
    await card.getByRole('link').evaluate((link) => link.getClientRects().length)
  ).toBeGreaterThan(1);

  // Card to article: the card's image and title fly to the header's. The click lands on a card
  // that is pointed at, so its image is zoomed in; it leaves from the frame that crops it.
  const { width, height } = (await card.locator('.campaign-card-image').boundingBox())!;
  await card.getByRole('link').hover();
  expect(await zoomOf(card)).toBe(1.05);
  await card.getByRole('link').click();
  await expect(page.locator('h1')).toHaveText(LONG);
  await expectSides(
    page,
    one('card', 'card'),
    one('header', 'h1'),
    [width, height].map(Math.round)
  );

  // Back: the header's fly back to the card that led there.
  await page.goBack();
  await expect(card).toBeVisible();
  await expectSides(page, one('header', 'h1'), one('card', 'card'));

  // Reduced motion: the theme's rule starts no transition, so nothing is named.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await card.getByRole('link').click();
  await expect(page.locator('h1')).toHaveText(LONG);
  await expectSides(page, none, none);
}

async function seedCardLinks(page: Page): Promise<string> {
  const suffix = randomUUID().slice(0, 8);
  const principal = systemPrincipal(await tenantId(), 'e2e');
  return withInvoker(async (invoker) => {
    const author = await invoker.run(useCases.createPerson, principal, {
      slug: `verborgen-auteur-${suffix}`,
      name: 'Bo de Vries',
      pagePolicy: 'never',
    });
    const content = { defaultLocale: 'nl', locales: ['nl'] };
    const publish = async (itemId: string, revisionId: string) =>
      invoker.run(useCases.publishItem, principal, { itemId, revisionId, locale: 'nl' });
    const article = await invoker.run(useCases.createItem, principal, {
      slug: `stadsnatuur-${suffix}`,
      document: {
        ...content,
        type: 'article',
        title: { nl: 'Stadsnatuur' },
        authorIds: [author.id],
        blocks: [],
      },
    });
    await publish(article.item.id, article.revision.id);
    const slug = `lees-verder-${suffix}`;
    const source = await invoker.run(useCases.createItem, principal, {
      slug,
      document: {
        ...content,
        type: 'page',
        title: { nl: 'Lees verder' },
        blocks: [
          {
            type: 'cards',
            version: 1,
            props: {
              cards: [
                {
                  title: { nl: 'Meer groen' },
                  actions: [
                    {
                      label: { nl: 'Lees over bomen' },
                      target: { kind: 'url', url: '/articles/bomen-in-de-straat' },
                    },
                  ],
                },
                {
                  title: { nl: 'Natuur in de stad' },
                  actions: [
                    {
                      label: { nl: 'Lees over stadsnatuur' },
                      target: { kind: 'item', itemId: article.item.id },
                    },
                  ],
                },
              ],
            },
          },
        ],
      },
    });
    await publish(source.item.id, source.revision.id);
    return `/probe/${slug}`;
  });
}

export async function exerciseCardsPair(page: Page) {
  const path = await seedCardLinks(page);
  await openPairSource(page, path);

  const cta = page.getByRole('link', { name: 'Lees over bomen', exact: true });
  const heading = page.locator('main h1');
  const cardTitle = { ...none, transition: true, title: ['cards-title'] };
  const articleTitle = { ...none, transition: true, title: ['h1'] };

  await cta.click();
  await expect(heading).toHaveText('Bomen in de straat');
  await expectSides(page, cardTitle, articleTitle);
  await page.goBack();
  await expect(cta).toBeVisible();
  await expectSides(page, articleTitle, cardTitle);

  // A text-only byline is still readable, without a link for the pairing script to pick up.
  await page.getByRole('link', { name: 'Lees over stadsnatuur' }).click();
  await expect(page.locator('.page-meta')).toContainText('Bo de Vries');
  await expect(page.locator('.page-meta a:not(.section-link)')).toHaveCount(0);
  await expectSides(page, cardTitle, articleTitle);
  await page.goBack();
  await expect(cta).toBeVisible();
  await expectSides(page, articleTitle, cardTitle);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await cta.click();
  await expect(heading).toHaveText('Bomen in de straat');
  await expectSides(page, none, none);
}

export async function exerciseBylinePair(page: Page) {
  await openPairSource(page, '/probe/articles/bomen-in-de-straat');

  const byline = page.locator('.page-meta').getByRole('link', { name: 'Sam de Vries' });
  const heading = page.locator('main h1');
  const authorLink = { ...none, transition: true, portrait: ['byline-link'] };
  const profilePortrait = { ...none, transition: true, portrait: ['profile-portrait'] };

  await byline.click();
  await expect(heading).toHaveText('Sam de Vries');
  await expectSides(page, authorLink, profilePortrait);
  await page.goBack();
  await expect(byline).toBeVisible();
  await expectSides(page, profilePortrait, authorLink);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await byline.click();
  await expect(heading).toHaveText('Sam de Vries');
  await expectSides(page, none, none);
}
