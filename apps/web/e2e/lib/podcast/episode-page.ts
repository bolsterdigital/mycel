// An episode's own page (ADR 046 rules 5 and 7), in both projects: the show above the title as one
// link to the podcast's page, the player on the first screen of a laptop and of a phone, where to
// subscribe under it, and the other episode of the same podcast below. The episode's own MP3 plays
// after a press: in the page with JavaScript, on a small player page without. The address the
// press grants answers a range, is kept by nobody, and closes when the article is withdrawn. Who
// gets a grant and what closes one is core's `podcast/play.test.ts`.
import { expect, test, type Page } from '@playwright/test';
import { blobStoreFor, loadConfig } from '@mycel/api/compose';
import { bytesToBase64, systemPrincipal, useCases } from '@mycel/core';
import { silentMp3 } from '@mycel/core/testing';
import { expectNoAxeViolations } from '../axe';
import { tenantId, withInvoker } from '../invoker';
import { NARROW, layoutGate, setTextSize } from '../layout';
import { isA11y } from '../project';
import { exerciseEmbed } from './embed';

/** The first screens the player has to stand on: a small laptop and a phone. */
const SCREENS = [
  { width: 1280, height: 720 },
  { width: 390, height: 844 },
];

/** A published episode of the podcast `slug` with an MP3 of its own, of 23 seconds. */
export async function seedOwnEpisode(slug: string) {
  const system = systemPrincipal(await tenantId(), 'e2e');
  const sound = silentMp3(900);
  return withInvoker(
    async (invoker, uow) => {
      const podcastId = (await uow.run(system, (ctx) => ctx.podcasts.findBySlug(slug)))!.id;
      const { id: audioId } = await invoker.run(useCases.createEpisodeAudio, system, {
        filename: 'alleen-geluid.mp3',
        bytes: sound.length,
      });
      await invoker.run(useCases.uploadEpisodeAudio, system, {
        id: audioId,
        index: 0,
        bytes: bytesToBase64(sound),
      });
      const { item, revision } = await invoker.run(useCases.createItem, system, {
        slug: `${slug}-twee`,
        document: {
          type: 'article',
          defaultLocale: 'nl',
          locales: ['nl', 'en'],
          title: { nl: 'Alleen geluid', en: 'Sound only' },
          lead: { nl: 'Een aflevering zonder beeld.', en: 'An episode without pictures.' },
          podcast: { kind: 'episode', podcastId, season: 2, number: 4, audioId },
          blocks: [],
        } as never,
      });
      for (const locale of ['nl', 'en'])
        await invoker.run(useCases.publishItem, system, {
          itemId: item.id,
          revisionId: revision.id,
          locale,
        });
      return { itemId: item.id, bytes: sound.length };
    },
    { media: { blobs: blobStoreFor(loadConfig()), images: undefined as never } }
  );
}

/** The structured data of the page that is open. */
export const schema = async (page: Page) =>
  JSON.parse(await page.locator('script[type="application/ld+json"]').innerHTML());

async function onFirstScreen(page: Page, selector: string, label: string) {
  for (const screen of SCREENS) {
    await page.setViewportSize(screen);
    await page.evaluate(() => window.scrollTo(0, 0));
    const box = (await page.locator(selector).first().boundingBox())!;
    expect(box.y, `${label} at ${screen.width}`).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height, `${label} at ${screen.width}`).toBeLessThanOrEqual(screen.height);
    await page.screenshot({
      path: test.info().outputPath(`${label}-${screen.width}x${screen.height}.png`),
    });
  }
  await page.setViewportSize({ width: 1280, height: 900 });
}

/**
 * `slug` is a podcast that is on, with the episode `<slug>-een` (a video) published before the
 * one of `seedOwnEpisode`; `title` is the podcast's.
 */
export async function exerciseEpisodePage(
  page: Page,
  { slug, title, itemId, bytes }: { slug: string; title: string; itemId: string; bytes: number }
) {
  const own = `/probe/articles/${slug}-twee`;
  await page.goto(own);
  const shown = page.locator('.episode-show');
  await expect(shown.getByRole('link', { name: title })).toHaveAttribute(
    'href',
    `/probe/podcasts/${slug}`
  );
  await expect(shown).toContainText('Seizoen 2, aflevering 4');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Alleen geluid');
  await expect(
    page.getByRole('navigation', { name: 'Abonneren' }).getByRole('link', { name: 'Podcastfeed' })
  ).toHaveAttribute('href', `/probe/podcasts/${slug}/feed.xml`);
  const episodes = page.getByRole('navigation', { name: 'Afleveringen' });
  await expect(episodes.getByRole('link', { name: 'Vis & otter' })).toBeVisible();
  await expect(
    episodes.getByRole('link', { name: `Alle afleveringen van ${title}` })
  ).toHaveAttribute('href', `/probe/podcasts/${slug}`);
  // No address of the file where a visitor listens: only the play action. The head names the
  // feed's address, for search and share previews.
  expect(await page.content()).not.toContain('play?file=');
  expect(await page.locator('body').innerHTML()).not.toContain('episode.mp3');
  const data = await schema(page);
  expect(data).toMatchObject({
    '@type': 'NewsArticle',
    mainEntity: {
      '@type': 'PodcastEpisode',
      name: 'Alleen geluid',
      episodeNumber: 4,
      partOfSeason: { seasonNumber: 2 },
      partOfSeries: { '@type': 'PodcastSeries', name: title },
      associatedMedia: { '@type': 'AudioObject', contentSize: String(bytes), duration: 'PT0M24S' },
    },
  });
  const shared: string = data.mainEntity.associatedMedia.contentUrl;
  expect(new URL(shared).pathname).toMatch(new RegExp(`/_podcast/${itemId}/nl/episode\\.mp3$`));
  await expect(page.locator('meta[property="og:audio"]')).toHaveAttribute('content', shared);
  await expect(page.locator('meta[property="og:audio:type"]')).toHaveAttribute(
    'content',
    'audio/mpeg'
  );

  const press = page.getByRole('button', { name: 'Luister 1 min' });
  await expect(press).toBeVisible();
  await onFirstScreen(page, '.episode-player-button', 'episode-own');
  if (isA11y()) {
    await page.setViewportSize(NARROW);
    await setTextSize(page, '200%');
    await layoutGate(page, 'episode-own-320-200', 'main');
    await expectNoAxeViolations(page, { label: 'episode-own-320-200' });
    await page.screenshot({
      path: test.info().outputPath('episode-own-320-200.png'),
      fullPage: true,
    });
    await setTextSize(page, '');
    await page.setViewportSize({ width: 1280, height: 900 });
  }

  await press.click();
  const player = page.locator(isA11y() ? '.episode-player audio' : 'main audio');
  await expect(player).toBeVisible();
  if (isA11y()) {
    await expect(page).toHaveURL(new RegExp(`${own}$`));
    await expect(player).toHaveAttribute('aria-label', 'Alleen geluid');
    await expect
      .poll(() => player.evaluate((a: HTMLAudioElement) => a.duration))
      .toBeGreaterThan(20);
    await expectNoAxeViolations(page, { label: 'episode-own-playing' });
  } else {
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Alleen geluid');
    await expect(page.getByRole('link', { name: 'Terug naar de aflevering' })).toHaveAttribute(
      'href',
      own
    );
  }
  const src = await player.evaluate((a: HTMLAudioElement) => a.src);
  expect(src).toContain(`/_podcast/${itemId}/nl/play?file=`);
  const part = await page.request.get(src, { headers: { range: 'bytes=10-19' } });
  expect([part.status(), part.headers()['content-range']]).toEqual([206, `bytes 10-19/${bytes}`]);
  expect(part.headers()['cache-control']).toBe('private, no-store');

  // The video episode: the same show around it, its player on the first screen, and the way on.
  await page.goto(`/probe/articles/${slug}-een`);
  await expect(page.locator('.episode-show')).toContainText('Aflevering 3');
  await expect(
    page
      .getByRole('navigation', { name: 'Afleveringen' })
      .getByRole('link', { name: 'Alleen geluid' })
  ).toBeVisible();
  await onFirstScreen(page, '.managed-video-play', 'episode-video');
  const show = `/probe/podcasts/${slug}`;
  const embedWithdrawn = await exerciseEmbed(page, { article: own, show, title, itemId });

  return {
    /** The granted address closes with the article; the article of the other episode stays. */
    async withdrawn() {
      const system = systemPrincipal(await tenantId(), 'e2e');
      await withInvoker((invoker) =>
        invoker.run(useCases.unpublishItem, system, { itemId, locale: 'nl' })
      );
      for (const method of ['GET', 'HEAD']) {
        const refused = await page.request.fetch(src, { method, headers: { range: 'bytes=0-9' } });
        expect([refused.status(), refused.headers()['cache-control']]).toEqual([
          404,
          'private, no-store',
        ]);
      }
      await embedWithdrawn();
    },
  };
}
