// The previous and next episode under an episode (ADR 046 rule 5) on a tenant of its own, so
// parallel suites cannot publish into the podcast: the older episode at the start, the newer at
// the end and the link to all episodes on the podcast's page, in nl and en, with and without
// JavaScript (the project), axe-clean and without sideways scrolling at 320 px and 200% text.
// "Read more" under it does not repeat the pair, and a newly published episode is a new link and a
// new validator on the one before it. Which articles qualify one by one is the core suite
// (episodes.test.ts in memory, read-more.test.ts in Postgres); the play mark is the card's. The
// episodes share one uploaded file, written as a row: nothing here plays it.
// Rejected: the shared probe tenant, where every suite that publishes an episode could become a
// neighbour of another's.
import { randomBytes, randomUUID } from 'node:crypto';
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

async function episode(principal: Principal, slug: string, podcast?: object) {
  await withInvoker(async (invoker) => {
    const { item, revision } = await invoker.run(useCases.createItem, principal, {
      slug,
      document: {
        type: 'article',
        defaultLocale: 'nl',
        locales: ['nl', 'en'],
        title: { nl: title('nl', slug), en: title('en', slug) },
        lead: { nl: `Over ${slug}.`, en: `About ${slug}.` },
        blocks: [],
        ...(podcast ? { podcast } : { presentation: { profile: 'media' } }),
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
  const audioId = randomUUID();
  const show = await withInvoker(async (invoker, uow) => {
    const made = await invoker.run(useCases.createPodcast, principal, {
      slug: 'revolte',
      title: { nl: 'De Revolte', en: 'The Revolt' },
      category: 'News',
    });
    await invoker.run(useCases.publishPodcast, principal, {
      podcastId: made.id,
      baseUpdatedAt: made.updatedAt,
    });
    await uow.run(principal, (ctx) =>
      ctx.episodeAudio.insert({
        id: audioId,
        filename: 'aflevering.mp3',
        bytes: 417,
        partBytes: 417,
        parts: ['0'.repeat(64)],
        scan: null,
        durationMs: 26,
        createdAt: new Date(),
        updatedAt: new Date(),
      })
    );
    return made;
  });
  const podcast = { kind: 'episode', podcastId: show.id, audioId };
  // Published one after the other: three in the podcast, one recording outside it.
  await episode(principal, 'een', podcast);
  await episode(principal, 'los');
  await episode(principal, 'twee', podcast);
  await episode(principal, 'drie', podcast);
  return { slug, principal, podcast };
}

export async function exerciseEpisodes(page: Page, request: APIRequestContext) {
  const { slug, principal, podcast } = await seed();
  const path = (locale: 'nl' | 'en', episode: string) =>
    `/${slug}/${locale === 'nl' ? '' : 'en/'}articles/${episode}`;

  for (const [locale, nav, before, after, all, archive] of [
    [
      'nl',
      'Afleveringen',
      'Vorige aflevering',
      'Volgende aflevering',
      'Alle afleveringen van De Revolte',
      `/${slug}/podcasts/revolte`,
    ],
    [
      'en',
      'Episodes',
      'Previous episode',
      'Next episode',
      'All episodes of The Revolt',
      `/${slug}/en/podcasts/revolte`,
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
    // "Read more" under it shows what is left: the article outside the podcast.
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
    // The first episode has no older side; the link to all episodes leads to the podcast's page.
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
  await episode(principal, 'vier', podcast);
  const after = await request.get(path('nl', 'drie'), { headers: { 'if-none-match': etag } });
  expect(after.status()).toBe(200);
  expect(after.headers()['etag']).not.toBe(etag);
  expect(await after.text()).toContain('Aflevering vier');
}
