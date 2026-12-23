// Share images over HTTP, as a link preview and a feed reader see them: a published
// article gets a generated card from the worker, named in the head with its size, type and alt
// and served as an immutable PNG; each locale has its own; a guessed or withdrawn card is a 404;
// an own share image is used exactly, with its own alt; an article that opens with a chart shows
// that chart, with the chart in words as its alt; and every content page links the site's
// feeds in its language. The core suite (`share-card.test.ts`) proves pruning, the theme walk and
// tenant isolation; this proves the routes and the real renderer behind the worker.
import { expect, type APIRequestContext, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { BLOCK_DEFINITIONS, systemPrincipal, useCases } from '@mycel/core';
import { callApi } from '../api';
import { expectNoAxeViolations } from '../axe';
import { tenantId, withInvoker } from '../invoker';

const article = (title: string, over: Record<string, unknown> = {}) => ({
  type: 'article' as const,
  defaultLocale: 'nl',
  locales: ['nl', 'en'],
  title: { nl: title, en: `${title} (en)` },
  blocks: [],
  ...over,
});

const CARD = /\/_share\/[0-9a-f-]{36}\/[a-z-]+\/[0-9a-f]{24}\.png$/i;

/**
 * The generated card a page's head names, once the worker has drawn it. The job runs after a
 * publication and after a change to the theme, the logo or the default image, and until then the
 * head shows the inherited image; the head is in the page's ETag, so a test that compares heads
 * or validators of a fresh publication waits here first. Rejected: asserting the inherited image
 * right after the change, which is a race with the worker.
 */
export async function shareCardOf(request: APIRequestContext, path: string): Promise<string> {
  let image = '';
  await expect
    .poll(
      async () => {
        const html = await (await request.get(path)).text();
        image = /<meta property="og:image" content="([^"]*)"/.exec(html)?.[1] ?? '';
        return image;
      },
      { timeout: 20_000, message: `share card of ${path}` }
    )
    .toMatch(CARD);
  return image;
}

export async function exerciseShareCards(page: Page) {
  const id = randomUUID().slice(0, 8);
  const principal = systemPrincipal(await tenantId(), 'e2e');
  const carded = `deelkaart-${id}`;
  const own = `eigen-beeld-${id}`;
  const charted = `grafiekkaart-${id}`;
  const chart = BLOCK_DEFINITIONS.chart.examples.find((e) => e.name === 'chart-line')!;
  // Through the API: the e2e invoker has no image processor.
  const image = await callApi(page.request, 'media.upload', {
    ...useCases.uploadMedia.examples[0]!.input,
    filename: `deel-${id}.png`,
  });
  const ids = await withInvoker(async (invoker) => {
    const out: Record<string, string> = {};
    for (const [slug, doc] of [
      [carded, article(`Kaart ${id}`)],
      [
        own,
        article(`Eigen ${id}`, {
          seo: { imageId: image.id, imageAlt: { nl: `Beschrijving ${id}`, en: `Described ${id}` } },
        }),
      ],
      [
        charted,
        article(`Grafiek ${id}`, { blocks: [{ type: 'chart', version: 1, props: chart.props }] }),
      ],
    ] as const) {
      const { item, revision } = await invoker.run(useCases.createItem, principal, {
        slug,
        document: doc as never,
      });
      for (const locale of ['nl', 'en'])
        await invoker.run(useCases.publishItem, principal, {
          itemId: item.id,
          revisionId: revision.id,
          locale,
        });
      out[slug] = item.id;
    }
    return out;
  });

  // A plain request, as a crawler fetches: the browser would answer a public page from its cache.
  const head = async (path: string) => {
    const html = await (await page.request.get(path)).text();
    const meta = (key: string) =>
      new RegExp(`<meta (?:property|name)="${key}" content="([^"]*)"`).exec(html)?.[1] ?? null;
    return {
      image: meta('og:image')?.replaceAll('&amp;', '&') ?? null,
      width: meta('og:image:width'),
      height: meta('og:image:height'),
      type: meta('og:image:type'),
      alt: meta('og:image:alt'),
      twitter: meta('twitter:card'),
    };
  };

  // (a) The worker draws the card after publication; until then the head shows no card.
  const card = (path: string) => shareCardOf(page.request, path);
  await card(`/probe/articles/${carded}`);
  const nl = await head(`/probe/articles/${carded}`);
  expect(nl).toMatchObject({
    width: '1200',
    height: '630',
    type: 'image/png',
    alt: `Kaart ${id}`,
    twitter: 'summary_large_image',
  });
  await card(`/probe/en/articles/${carded}`);
  const en = await head(`/probe/en/articles/${carded}`);
  expect(en.image).not.toBe(nl.image);
  expect(en.alt).toBe(`Kaart ${id} (en)`);

  // (b) The card itself: an immutable PNG; any other fingerprint is a 404.
  // The absolute URL: the card lives on the site's primary hostname, as the head names it.
  const path = nl.image!;
  const res = await page.request.get(path);
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toBe('image/png');
  expect(res.headers()['x-content-type-options']).toBe('nosniff');
  expect(res.headers()['cache-control']).toBe('public, max-age=31536000, immutable');
  expect([...(await res.body()).subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
  const guessed = path.replace(/[0-9a-f]{24}\.png$/, `${'0'.repeat(24)}.png`);
  expect((await page.request.get(guessed)).status()).toBe(404);

  // (c) Unpublished, the card is gone from its address too.
  await withInvoker((invoker) =>
    invoker.run(useCases.unpublishItem, principal, { itemId: ids[carded]!, locale: 'nl' })
  );
  const gone = await page.request.get(path);
  expect(gone.status()).toBe(404);
  expect(gone.headers()['cache-control']).toBe('no-store');

  // (d) An own share image is used exactly, with its own alt per locale, and gets no card.
  const exact = await head(`/probe/articles/${own}`);
  expect(exact.image).toContain(`/media/${image.id}/`);
  expect(exact.image).not.toContain('/_share/');
  expect(exact.alt).toBe(`Beschrijving ${id}`);
  expect((await head(`/probe/en/articles/${own}`)).alt).toBe(`Described ${id}`);

  // (e) An article that opens with a chart shows that chart, in its own language.
  for (const [path, title, source] of [
    [`/probe/articles/${charted}`, 'Aandeel optredens per jaar', 'Bron: '],
    [`/probe/en/articles/${charted}`, 'Share of appearances per year', 'Source: '],
  ] as const) {
    await card(path);
    const shown = await head(path);
    expect(shown).toMatchObject({ width: '1200', height: '630', type: 'image/png' });
    expect(shown.alt).toMatch(new RegExp(`^${title}\\. .+\\. ${source}`));
    const png = await (await page.request.get(shown.image!)).body();
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
    await page.goto(path);
    await expect(page.locator('main .block.chart')).toBeVisible();
    await expectNoAxeViolations(page, { label: `${charted} ${path}` });
  }

  // (f) Every content page links the site's feeds in its own language.
  const feeds = async (path: string) => {
    await page.goto(path);
    return page
      .locator('link[rel="alternate"][type^="application/"]')
      .evaluateAll((links) => links.map((l) => l.getAttribute('href')));
  };
  expect(await feeds(`/probe/articles/${own}`)).toEqual(['/probe/feed.xml', '/probe/feed.atom']);
  expect(await feeds(`/probe/en/articles/${own}`)).toEqual([
    '/probe/en/feed.xml',
    '/probe/en/feed.atom',
  ]);
  const person = await feeds('/probe/people/e2e-auteur');
  expect(person).toEqual([
    '/probe/feed.xml',
    '/probe/feed.atom',
    '/probe/people/e2e-auteur/feed.xml',
    '/probe/people/e2e-auteur/feed.atom',
  ]);
}
