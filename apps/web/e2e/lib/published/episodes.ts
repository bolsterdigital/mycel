// The previous and next episode under a Video/audio article (MY-306 step 1 PR 3) on a tenant of
// its own, so parallel suites cannot publish into the programme: the older episode at the start,
// the newer at the end and the link to all episodes, in nl and en, with and without JavaScript
// (the project), axe-clean and without sideways scrolling at 320 px and 200% text. "Read more"
// under it does not repeat the pair, and a newly published episode is a new link and a new
// validator on the one before it. Which articles qualify one by one is the core suite
// (episodes.test.ts in memory, read-more.test.ts in Postgres); the play mark is the card's.
// Rejected: the shared probe tenant, where every suite that publishes an article could become a
// neighbour of another's episode.
import { randomBytes } from 'node:crypto';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { systemPrincipal, useCases, type Principal } from '@mycel/core';
import { testTenant } from '@mycel/db/testing';
import { expectNoAxeViolations } from '../axe';
import { asOwner, withInvoker } from '../invoker';
import { NARROW, layoutGate, setTextSize } from '../layout';
import { isA11y } from '../project';
import { shareCardOf } from './share-cards';

/** Episode "drie" carries one long word, as Dutch titles do, so the 320 px and 200% text gate
 *  sees a title that cannot wrap between words (the Tegenmacht proof of MY-306 found one). */
const title = (locale: 'nl' | 'en', slug: string) =>
  `${locale === 'nl' ? 'Aflevering' : 'Episode'} ${slug}` +
  (slug === 'drie'
    ? locale === 'nl'
      ? ' verantwoordelijkheidsgevoel'
      : ' counterrevolutionaries'
    : '');

async function episode(principal: Principal, slug: string, sectionId?: string) {
  await withInvoker(async (invoker) => {
    const { item, revision } = await invoker.run(useCases.createItem, principal, {
      slug,
      document: {
        type: 'article',
        defaultLocale: 'nl',
        locales: ['nl', 'en'],
        title: { nl: title('nl', slug), en: title('en', slug) },
        lead: { nl: `Over ${slug}.`, en: `About ${slug}.` },
        presentation: { profile: 'media' },
        blocks: [],
        ...(sectionId ? { sectionId } : {}),
      } as never,
    });
    for (const locale of ['nl', 'en'])
      await invoker.run(useCases.publishItem, principal, {
        itemId: item.id,
        revisionId: revision.id,
        locale,
      });
  });
}

async function seed() {
  const slug = `afleveringen-${randomBytes(4).toString('hex')}`;
  const { id } = await asOwner((owner) =>
    testTenant(owner, slug, {
      name: 'Afleveringen',
      locales: ['nl', 'en'],
      platformDomain: process.env['PLATFORM_DOMAIN']!,
    })
  );
  const principal = systemPrincipal(id, 'e2e');
  const show = await withInvoker((invoker) =>
    invoker.run(useCases.createSection, principal, {
      slug: 'revolte',
      title: { nl: 'De Revolte', en: 'The Revolt' },
    })
  );
  // Published one after the other: three in the programme, one outside it.
  await episode(principal, 'een', show.id);
  await episode(principal, 'los');
  await episode(principal, 'twee', show.id);
  await episode(principal, 'drie', show.id);
  return { slug, principal, sectionId: show.id };
}

export async function exerciseEpisodes(page: Page, request: APIRequestContext) {
  const { slug, principal, sectionId } = await seed();
  const path = (locale: 'nl' | 'en', episode: string) =>
    `/${slug}/${locale === 'nl' ? '' : 'en/'}articles/${episode}`;

  for (const [locale, nav, before, after, all, archive] of [
    [
      'nl',
      'Afleveringen',
      'Vorige aflevering',
      'Volgende aflevering',
      'Alle afleveringen van De Revolte',
      `/${slug}/sections/revolte`,
    ],
    [
      'en',
      'Episodes',
      'Previous episode',
      'Next episode',
      'All episodes of The Revolt',
      `/${slug}/en/sections/revolte`,
    ],
  ] as const) {
    await page.goto(path(locale, 'twee'));
    const episodes = page.getByRole('navigation', { name: nav });
    await expect(episodes.locator('.episode-nav-previous')).toHaveText(
      new RegExp(`^\\s*${before}\\s+${title(locale, 'een')}\\s*$`)
    );
    await expect(episodes.locator('.episode-nav-next')).toHaveText(
      new RegExp(`^\\s*${after}\\s+${title(locale, 'drie')}\\s*$`)
    );
    await expect(episodes.getByRole('link', { name: title(locale, 'een') })).toHaveAttribute(
      'href',
      path(locale, 'een')
    );
    // "Read more" under it shows what is left: the article outside the programme.
    await expect(
      page
        .getByRole('region', { name: locale === 'nl' ? 'Lees verder' : 'Read more' })
        .getByRole('heading', { level: 3 })
    ).toHaveText([title(locale, 'los')]);
    if (isA11y()) {
      await expectNoAxeViolations(page, { label: `episode navigation ${locale}` });
      await page.setViewportSize(NARROW);
      await setTextSize(page, '200%');
      await layoutGate(
        page,
        `episode navigation ${locale} at 320 px and 200% text`,
        '.episode-nav'
      );
      await page.locator('.episode-nav').screenshot({
        path: test.info().outputPath(`episodes-${locale}-320-200.png`),
      });
      await setTextSize(page, '');
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.locator('.episode-nav').screenshot({
        path: test.info().outputPath(`episodes-${locale}-1280.png`),
      });
    }
    // The first episode has no older side; its section link leads to the archive.
    await page.goto(path(locale, 'een'));
    await expect(episodes.locator('.episode-nav-previous')).toHaveCount(0);
    await expect(episodes.locator('.episode-nav-next')).toContainText(title(locale, 'twee'));
    await episodes.getByRole('link', { name: all }).click();
    await expect(page).toHaveURL(new RegExp(`${archive}$`));
  }

  // A new episode: the newest one now names it, and its old validator no longer holds.
  await shareCardOf(request, path('nl', 'drie'));
  const before = await request.get(path('nl', 'drie'));
  const etag = before.headers()['etag']!;
  expect(
    (await request.get(path('nl', 'drie'), { headers: { 'if-none-match': etag } })).status()
  ).toBe(304);
  expect(await before.text()).not.toContain('episode-nav-next');
  await episode(principal, 'vier', sectionId);
  const after = await request.get(path('nl', 'drie'), { headers: { 'if-none-match': etag } });
  expect(after.status()).toBe(200);
  expect(after.headers()['etag']).not.toBe(etag);
  expect(await after.text()).toContain('Aflevering vier');
}
