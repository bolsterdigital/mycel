// Read two public articles and a paid interview in the same site so the editorial prompt and
// the server's access boundary are exercised through the same public routes.
import { expect, test, type Page } from '@playwright/test';
import {
  BLOCK_DEFINITIONS,
  systemPrincipal,
  useCases,
  type Access,
  type ContentDocumentInput,
} from '@mycel/core';
import { rich } from '@mycel/core/testing';
import type { z } from 'zod';
import { requireApi } from '../api';
import { expectNoAxeViolations } from '../axe';
import { tenantId, withInvoker } from '../invoker';
import { layoutGate, NARROW, setTextSize } from '../layout';
import { isA11y, OTHER_SCRIPTS } from '../project';

const fixture = BLOCK_DEFINITIONS.cta.examples.find(
  (example) => example.name === 'cta-continue-reading'
)!;

export async function exerciseReadingSupport(page: Page, locale: 'nl' | 'en') {
  const key = crypto.randomUUID().slice(0, 8);
  const base = locale === 'nl' ? '/probe' : '/probe/en';
  const signupPath = `/support-${key}`;
  const signup = { nl: 'Word abonnee', en: 'Become a subscriber' };
  const resume = { nl: 'Doorgaan met lezen', en: 'Continue reading' }[locale];
  const title = { nl: 'De buurt in beeld', en: 'A closer look at the neighbourhood' };
  const publicOpening = {
    nl: 'De bewoners kwamen samen aan de kade. Ze stonden tussen de stalen hekken en namen hun eigen klapstoelen mee. Al voordat de eerste spreker begon, ging het over de brug.',
    en: 'Neighbours met at the quay. They gathered between the steel barriers and brought their own folding chairs. Before the first speaker began, the conversation turned to the bridge.',
  };
  const open = rich.say(publicOpening);
  const continuation = {
    nl: 'Na de vergadering liepen we langs het water. Achter de loods kwamen we uit bij de oude veerpont. Een bewoner wees aan waar de gemeente een voetpad wil aanleggen. De route volgt de kade tot voorbij het gemaal.',
    en: 'After the meeting we walked along the water. Behind the warehouse we reached the old ferry. A resident showed us where the council wants to add a footpath. The route follows the quay past the pumping station.',
  };
  const more = { nl: 'Kaart van de buurt', en: 'Map of the neighbourhood' }[locale];
  const footnote = { nl: 'Oude veerkaart.', en: 'Old ferry map.' };
  const privateLine = `Private interview transcript ${key}`;
  const variants = ['highlight', 'card'] as const;
  const language = { defaultLocale: 'nl', locales: ['nl', 'en'] };
  const principal = systemPrincipal(await tenantId(), 'e2e');

  await withInvoker(async (invoker) => {
    async function publish(slug: string, document: z.input<typeof ContentDocumentInput>) {
      const { item, revision } = await invoker.run(useCases.createItem, principal, {
        slug,
        document,
      });
      await invoker.run(useCases.publishItem, principal, {
        itemId: item.id,
        revisionId: revision.id,
        locale,
      });
      return { item, revision };
    }
    const { item: subscription } = await publish(signupPath.slice(1), {
      ...language,
      type: 'page',
      title: signup,
      blocks: [],
    });
    const tier = await invoker.run(useCases.createAccessTier, principal, {
      slug: `tier-${key}`,
      kind: 'paid',
      name: signup,
      prices: { month: 500 },
      signupPath,
    });
    for (const variant of variants) {
      const { revision } = await publish(`support-${variant}-${key}`, {
        ...language,
        type: 'article',
        title,
        blocks: [
          open,
          {
            ...rich.block('cta', {
              ...fixture.props,
              variant,
              actions: [
                {
                  label: fixture.props.actions[0]!.label,
                  target: { kind: 'item', itemId: subscription.id },
                },
              ],
            }),
            id: 'support',
          },
          rich.text({
            nl: [
              rich.p(continuation.nl),
              rich.p(rich.href('Kaart van de buurt', signupPath)),
              rich.p(rich.note('Kaart uit het archief', footnote.nl)),
            ],
            en: [
              rich.p(continuation.en),
              rich.p(rich.href('Map of the neighbourhood', signupPath)),
              rich.p(rich.note('Map from the archive', footnote.en)),
            ],
          }),
        ],
      });
      expect(revision.document.blocks[1]).toMatchObject({
        type: 'cta',
        version: 4,
        props: { continueReading: true },
      });
    }
    const access: Access = { level: 'tier', tierIds: [tier.id], teaser: 'marker' };
    await publish(`subscriber-interview-${key}`, {
      ...language,
      type: 'article',
      title,
      access,
      blocks: [open, rich.block('paywall', {}), rich.say({ nl: privateLine, en: privateLine })],
    });
  });

  const compact = { ...NARROW, height: 568 };
  const viewports = [compact, { width: 1280, height: 720 }];
  const layouts = viewports.flatMap((viewport) =>
    variants.map((variant) => ({ viewport, variant }))
  );
  for (const { viewport, variant } of layouts) {
    await page.setViewportSize(viewport);
    const path = `${base}/articles/support-${variant}-${key}`;
    const response = await page.goto(path);
    expect(response?.status()).toBe(200);
    expect(await response?.text()).toContain(continuation[locale]);
    await expect(page.locator(OTHER_SCRIPTS)).toHaveCount(0);
    const prompt = page.locator('#block-support');
    const subscribe = prompt.getByRole('link', {
      name: fixture.props.actions[0]!.label[locale]!,
      exact: true,
    });
    const readOn = prompt.getByRole('link', { name: resume, exact: true });
    await expect(prompt.getByRole('link')).toHaveCount(2);
    await expect(subscribe).toHaveAttribute('href', `${base}${signupPath}`);
    const excerpt = page.locator('.reading-preview');
    const text = page.locator('.rich-text').getByText(continuation[locale], { exact: true });
    const map = page.getByRole('link', { name: more });
    await expect(excerpt.getByText(continuation[locale], { exact: true })).toBeVisible();
    await expect(excerpt).toHaveAttribute('inert', '');
    await expect(excerpt).toHaveCSS('mask-image', /linear-gradient/);
    await expect(text).toBeHidden();
    await expect(map).toHaveCount(0);
    await setTextSize(page, '200%');
    if (isA11y() && viewport.width === NARROW.width) {
      await layoutGate(page, `Reading support ${variant} at 320 px and 200%`, '#block-support');
      for (const link of [subscribe, readOn]) {
        const box = (await link.boundingBox())!;
        expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
      }
      const first = (await readOn.boundingBox())!;
      expect((await subscribe.boundingBox())!.y).toBeGreaterThanOrEqual(first.y + first.height);
      await expectNoAxeViolations(page);
      await page.screenshot({
        fullPage: true,
        path: test.info().outputPath(`support-${variant}-${locale}-320-200.png`),
      });
    }
    if (variant === 'highlight') {
      await subscribe.focus();
      await page.keyboard.press('Shift+Tab');
      await expect(readOn).toBeFocused();
      await expect(readOn).toHaveCSS('outline-style', 'solid');
    }
    await readOn.evaluate((link) => link.scrollIntoView({ block: 'center' }));
    const before = await page.evaluate(() => scrollY);
    const excerptTop = (await excerpt.locator('p').first().boundingBox())!.y;
    if (variant === 'card') {
      // Locator.click can itself scroll before dispatching the pointer event.
      const { x, y, width, height } = (await readOn.boundingBox())!;
      await page.mouse.click(x + width / 2, y + height / 2);
    } else await page.keyboard.press('Enter');
    await expect(prompt).toBeHidden();
    await expect(excerpt).toBeHidden();
    await expect(page.locator('#cta-resume-support')).toBeFocused();
    await expect(text).toBeInViewport();
    if (variant === 'highlight')
      await expect(text.locator('..')).toHaveCSS('outline-style', 'solid');
    expect(await page.evaluate(() => scrollY)).toBe(before);
    const firstLine = (await text.boundingBox())!.y;
    expect(firstLine).toBeCloseTo(excerptTop, 0);
    expect(firstLine).toBeGreaterThanOrEqual(0);
    expect(firstLine).toBeLessThan(viewport.height);
    await page.keyboard.press('Tab');
    await expect(map).toBeFocused();
    await text.locator('..').getByRole('link', { name: '1', exact: true }).click();
    await expect(prompt).toBeHidden();
    await expect(page.locator('.rich-text .footnotes').getByText(footnote[locale])).toBeVisible();
    await page.goBack();
    await page.goBack();
    await expect(prompt).toBeVisible();
    await subscribe.click();
    await expect(page.getByRole('heading', { name: signup[locale], level: 1 })).toBeVisible();
  }

  await page.setViewportSize(compact);
  const slug = `subscriber-interview-${key}`;
  const path = `${base}/articles/${slug}`;
  const response = await page.goto(`${path}#cta-resume-support`);
  expect(response?.status()).toBe(200);
  const html = await response!.text();
  expect(html).toContain(publicOpening[locale]);
  expect(html).not.toContain(privateLine);
  const gate = page.locator('.reader-gate');
  await expect(gate).toBeVisible();
  // The last readable lines are whole for who gets there; the band darkens them after that
  // (`../paywall/message.ts`).
  await expect(page.getByText(publicOpening[locale], { exact: true })).toHaveCSS(
    'mask-image',
    'none'
  );
  if (isA11y()) {
    await setTextSize(page, '200%');
    await page.screenshot({
      fullPage: true,
      path: test.info().outputPath(`subscriber-interview-${locale}-320-200.png`),
    });
  }
  await expect(gate.locator('.button')).toHaveAttribute('href', `/probe${signupPath}`);
  await expect(page.getByRole('link', { name: resume, exact: true })).toHaveCount(0);
  const json = await page.request.get(
    `${requireApi()}/v1/sites/probe/content/article/${slug}?locale=${locale}`
  );
  const markdown = await page.request.get(`${path}?format=md`);
  for (const representation of [json, markdown]) {
    expect(representation.ok()).toBe(true);
    expect(await representation.text()).not.toContain(privateLine);
  }
}
