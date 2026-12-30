// The examples a new site starts with, as a visitor meets them: every page is in reach of the home
// page and no link leads nowhere, every page passes axe in both schemes and keeps its headings in
// order, and nothing is cut off or scrolls sideways at 320 px with text at 200%. Once for a site
// that asked for everything and once for the smallest one, which names no topic and whose home page
// has no petition and no news to show. Which words and parts belong to which question is core's
// `starter/pack.test.ts`; that a worker places it, with the photos of the image, is
// `scripts/compose-proof.sh`.
// In one project: the blocks on these pages are proven without JavaScript where they are defined.
// Rejected: asking the worker of this run (it scales four photos for a minute or two, on the
// processor the other tests are timed on), so the pack is placed here, with small photos; and a
// walk per topic. The pages are the same, and a topic cannot fail here alone: a palette the theme
// accepts keeps every colour derived from it readable, and a word of 48 letters wraps.

import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { blobStoreFor, loadConfig } from '@mycel/api/compose';
import { STARTER_SENDER, StarterInput, appDelivery, systemPrincipal, useCases } from '@mycel/core';
import { campaignPack, placeSite } from '@mycel/core/testing';
import { testTenant } from '@mycel/db/testing';
import { createSharpProcessor } from '@mycel/media-sharp';
import { expectNoAxeViolations, headingOrderProblems } from '../axe';
import { asOwner, withInvoker } from '../invoker';
import { NARROW, layoutGate, setTextSize } from '../layout';
import { flowLanguage, onlyA11y } from '../project';

const PHOTOS = new URL('../../../../../packages/api/starter/', import.meta.url);
/** As long as an organisation's name gets on a real site. */
const NAME = 'Bewonerscomité Wilgenpark en omgeving';

/** A new site with the examples it asked for, as the worker leaves it. */
export async function newSite(name: string, asked: Partial<StarterInput>) {
  const slug = `${name}-${Date.now().toString(36)}`;
  const platformDomain = process.env['PLATFORM_DOMAIN']!;
  const site = await asOwner((owner) => testTenant(owner, slug, { name: NAME, platformDomain }));
  const input = StarterInput.parse({ name: NAME, locale: 'nl', ...asked });
  const photos = new URL(`${input.topic.replaceAll('_', '-')}/`, PHOTOS);
  const images = createSharpProcessor();
  const load = async ({ key }: { key: string }) => {
    const photo = new Uint8Array(await readFile(new URL(`${key}.avif`, photos)));
    const opened = await images.open(photo, { format: 'avif', maxEdge: 480 });
    return (await opened.render({ width: 480, format: 'avif', stripMetadata: true })).bytes;
  };
  const sender = systemPrincipal(site.id, STARTER_SENDER);
  await withInvoker(
    async (invoker, uow) => {
      await uow.run(sender, (ctx) => ctx.starter.request(input, new Date()));
      await placeSite(invoker, sender, campaignPack(input, new Date()), { load });
      await uow.run(sender, (ctx) => ctx.starter.settle('placed', new Date()));
    },
    { media: { blobs: blobStoreFor(loadConfig()), images, delivery: appDelivery } }
  );
  return { id: site.id, slug, origin: `http://${slug}.localhost:4173` };
}

/** The same site as a trial gets it: closed, with one administrator, who reads the flow's language. */
export async function newTeamSite(name: string, asked: Partial<StarterInput>) {
  const site = await newSite(name, asked);
  const system = systemPrincipal(site.id, 'e2e');
  const email = `${site.slug}@probe.test`;
  await withInvoker(async (invoker) => {
    await invoker.run(useCases.inviteMember, system, { email, capabilities: ['tenant:admin'] });
    await invoker.run(useCases.updateSiteVisibility, system, { visibility: 'closed' });
  });
  await asOwner((owner) =>
    owner
      .updateTable('operators')
      .set({ ui_locale: flowLanguage() })
      .where('email', '=', email)
      .execute()
  );
  return { ...site, system, email };
}

/** Holds every page a visitor can get to from the home page to the gate; returns their paths. */
export async function walk(page: Page, origin: string): Promise<string[]> {
  const wide = page.viewportSize()!;
  const paths = ['/'];
  // Grows while it runs: a page adds the links nobody saw before it.
  for (const path of paths) {
    const answer = await page.goto(origin + path);
    expect(answer!.status(), path).toBe(200);
    await expect(page.getByRole('heading', { level: 1 }), path).toHaveCount(1);
    await expectNoAxeViolations(page, { label: path, dark: true });
    expect(await headingOrderProblems(page), path).toEqual([]);
    await layoutGate(page, path);
    const links = await page.locator('a[href]').evaluateAll((all) =>
      all
        .map((a) => new URL((a as HTMLAnchorElement).href))
        .filter((url) => url.origin === location.origin && !url.pathname.startsWith('/_'))
        .map((url) => url.pathname)
    );
    paths.push(...new Set(links.filter((link) => !paths.includes(link))));
    await page.setViewportSize(NARROW);
    await setTextSize(page, '200%');
    await layoutGate(page, `${path} at 320px / 200%`);
    await page.setViewportSize(wide);
  }
  return paths.sort();
}

export async function exerciseNewSite(page: Page) {
  onlyA11y('axe and layout; the blocks are proven without JavaScript where they are defined');
  test.setTimeout(120_000); // two sites, ten pages, each analysed twice and measured at two sizes
  const { origin: site } = await newSite('start', { topic: 'nature_climate' });
  expect(await walk(page, site)).toEqual([
    '/',
    '/articles/nieuwsbericht-1',
    '/articles/nieuwsbericht-2',
    '/articles/zo-maak-je-deze-site-van-jullie',
    '/nieuws',
    '/over-ons',
    '/petitie',
    '/search',
  ]);
  await page.goto(site);
  const header = page.getByRole('banner');
  for (const name of ['Nieuws', 'Over ons', 'Teken de petitie'])
    await expect(header.getByRole('link', { name })).toBeVisible();

  const { origin: small } = await newSite('klein', { goals: ['newsletter'] });
  expect(await walk(page, small)).toEqual([
    '/',
    '/articles/zo-maak-je-deze-site-van-jullie',
    '/over-ons',
    '/search',
  ]);
}
