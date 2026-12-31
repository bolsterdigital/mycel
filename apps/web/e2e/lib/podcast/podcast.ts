// A podcast (ADR 046), in both projects, so the whole path also runs without JavaScript: an editor
// makes one, is refused an http support link and switching on without a category, reads what is
// still missing, joins an article to it and reads that an episode needs a recording, and gives it an MP3 of its own; a visitor finds
// the list, the podcast's page and the feed; the browser's own XML parser reads it; the files it
// names answer whole, by range and as 304, and after switching off the same addresses with the same
// validators are 404s while the article stays. The recording is the shared fixture with an audio row
// and a file written here as the worker writes them, because this suite runs no codec. Its own
// podcast per run. Which articles are episodes is core's `podcast.test.ts`.
import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { blobStoreFor, loadConfig } from '@mycel/api/compose';
import { AUDIO_PROFILE, EXAMPLE_IDS, systemPrincipal, useCases, videoAudioKey } from '@mycel/core';
import { silentMp3 } from '@mycel/core/testing';
import { expectNoAxeViolations } from '../axe';
import { tenantId, withInvoker } from '../invoker';
import { NARROW, layoutGate, setTextSize } from '../layout';
import { login } from '../login';
import { isA11y } from '../project';
import { exerciseEpisodePage, schema, seedOwnEpisode } from './episode-page';
import { exercisePersonalFeed } from './personal-feed';

const MP3 = new URL(
  '../../../../../packages/import-wordpress/fixtures/uploads/2025/03/gesprek.mp3',
  import.meta.url
);

async function seed(slug: string) {
  const tenant = await tenantId();
  const system = systemPrincipal(tenant, 'e2e');
  const videoId = EXAMPLE_IDS.video;
  const bytes = new Uint8Array(await readFile(MP3));
  const blobs = blobStoreFor(loadConfig());
  return withInvoker(async (invoker, uow) => {
    await uow.run(system, async (ctx) => {
      const video = (await ctx.videos.get(videoId))!;
      const fileId = randomUUID();
      await blobs.put(videoAudioKey(tenant, videoId, fileId), bytes, {
        contentType: 'audio/mpeg',
      });
      await ctx.videoAudio.save({
        videoId,
        sourceVersion: video.sourceVersion,
        profile: AUDIO_PROFILE.id,
        state: 'ready',
        fileId,
        bytes: bytes.length,
        sha256: createHash('sha256').update(bytes).digest('hex'),
        durationMs: 5_000,
        updatedAt: new Date(),
      });
    });
    const { item } = await invoker.run(useCases.createItem, system, {
      slug: `${slug}-een`,
      document: {
        type: 'article',
        defaultLocale: 'nl',
        locales: ['nl', 'en'],
        title: { nl: 'Vis & otter', en: 'Fish & otter' },
        lead: { nl: 'Een gesprek.', en: 'A conversation.' },
        blocks: [{ id: 'film', type: 'video', version: 1, props: { videoId } }],
      } as never,
    });
    return { itemId: item.id, size: bytes.length };
  });
}

/** Publish what the editor saved, in both languages. */
async function publish(itemId: string) {
  const system = systemPrincipal(await tenantId(), 'e2e');
  await withInvoker(async (invoker) => {
    const { revision } = await invoker.run(useCases.getItem, system, { itemId });
    for (const locale of ['nl', 'en'])
      await invoker.run(useCases.publishItem, system, { itemId, revisionId: revision.id, locale });
  });
}

/** At 320 px and 200 % text: the layout gate and axe, with a screenshot for the PR. */
async function narrowGate(page: Page, label: string, part?: Locator) {
  await page.setViewportSize(NARROW);
  await setTextSize(page, '200%');
  await layoutGate(page, label, 'main');
  await expectNoAxeViolations(page, { label });
  // Tall, so the item bar at the bottom of the window covers nothing of a part.
  if (part) await page.setViewportSize({ ...NARROW, height: 2400 });
  const path = test.info().outputPath(`${label}.png`);
  await (part ? part.screenshot({ path }) : page.screenshot({ path, fullPage: true }));
  await setTextSize(page, '');
  await page.setViewportSize({ width: 1280, height: 900 });
}

/**
 * The episode's own MP3, in the article's form. With JavaScript it uploads in two parts, also over a
 * lost answer, and holds a save until it is there; without, the form says what is missing and still
 * takes the file out. The last word is the feed's: the file it names has the uploaded size.
 */
async function exerciseOwnFile(page: Page, target: { itemId: string; feedPath: string }) {
  const { itemId, feedPath } = target;
  const form = `/admin/probe/content/${itemId}?tab=details`;
  const field = page.locator('#podcastAudioFile');
  const open = async () => {
    await page.goto(form);
    const place = page.locator('.episode-audio');
    for (const fold of await page.locator('details:not([open])', { has: place }).all())
      await fold.locator('summary').first().click();
    await expect(place).toBeVisible();
    return place;
  };
  const save = () => page.getByRole('button', { name: 'Opslaan', exact: true }).first().click();
  const length = async () =>
    /<enclosure[^>]* length="(\d+)"/.exec(await (await page.request.get(feedPath)).text())?.[1];

  const place = await open();
  const before = await length();
  if (!isA11y()) {
    await expect(place).toContainText('is JavaScript nodig');
    await expect(field).toHaveCount(0);
    return;
  }
  await field.setInputFiles({
    name: 'foto.mp3',
    mimeType: 'audio/mpeg',
    buffer: Buffer.from('dit is geen geluid'),
  });
  await expect(place).toContainText('geen bruikbare mp3');
  await narrowGate(page, 'episode-audio-refused-320-200', place);

  const sound = Buffer.from(silentMp3(20_500));
  const route = '**/admin/probe/podcasts/audio';
  let requests = 0;
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(route, async (request) => {
    requests++;
    if (requests === 2) return request.abort('connectionreset');
    if (requests === 3) await held;
    return request.continue();
  });
  await field.setInputFiles({ name: 'aflevering-drie.mp3', mimeType: 'audio/mpeg', buffer: sound });
  const stop = place.getByRole('button', { name: 'Stop uploaden' });
  await expect(stop).toBeVisible();
  await expect.poll(() => requests).toBe(3);
  await narrowGate(page, 'episode-audio-busy-320-200', place);
  await save();
  expect(await field.evaluate((input: HTMLInputElement) => input.validationMessage)).toContain(
    'Wacht tot de mp3'
  );
  expect(page.url()).toContain(form);
  release();
  await expect(place.getByRole('status')).toContainText('Sla het artikel op');
  await expect(stop).toHaveCount(0);
  await expect(page.locator('#item-edit')).toHaveAttribute('data-has-unsaved', '');
  await page.unroute(route);
  await save();
  await open();
  await expect(place).toContainText('aflevering-drie.mp3');
  // 20 500 frames of 1152 samples at 44.1 kHz.
  await expect(place).toContainText('8:56');
  const player = place.locator('audio');
  const heard = await page.request.get((await player.getAttribute('src'))!, {
    headers: { range: 'bytes=8388600-8388615' },
  });
  expect([heard.status(), (await heard.body()).length]).toEqual([206, 16]);
  await narrowGate(page, 'episode-audio-320-200', place);

  expect(await length()).toBe(before);
  await publish(itemId);
  expect(await length()).toBe(String(sound.length));

  await open();
  await page.locator('#podcastAudioRemove').check();
  await save();
  await open();
  await expect(player).toHaveCount(0);
  await publish(itemId);
  expect(await length()).toBe(before);
}

export async function exercisePodcast(page: Page) {
  test.setTimeout(180_000);
  page.setDefaultTimeout(8_000);
  const slug = `podcast-${randomUUID().slice(0, 8)}`;
  const { itemId, size } = await seed(slug);
  const path = `/probe/podcasts/${slug}`;
  const feedPath = `${path}/feed.xml`;
  const title = `Langs de oever ${slug}`;

  await login(page, '/admin/probe/podcasts');
  await page.locator('main').getByRole('link', { name: 'Nieuwe podcast' }).click();
  const save = page.getByRole('button', { name: 'Podcast opslaan' });
  const unfold = async (label: string) => {
    const fold = page.locator('details', { has: page.locator('summary', { hasText: label }) });
    if (!(await fold.evaluate((node: HTMLDetailsElement) => node.open)))
      await fold.locator('summary').click();
  };
  await page.locator('#podcast-title').fill(title);
  await page.locator('#podcast-description').fill('Gesprekken aan het water.');
  await page.locator('#podcast-support-url').fill('http://example.org/steun');
  await page.locator('#podcast-support-label').fill('Steun ons');
  await unfold('Adres');
  await page.locator('#podcast-slug').fill(slug);
  if (isA11y()) await narrowGate(page, 'podcast-new-320-200');
  await save.click();
  await expect(page.getByRole('alert')).toContainText('https://');
  await expect(page.locator('#podcast-slug')).toHaveValue(slug);
  await page.locator('#podcast-support-url').fill('https://example.org/steun');
  await save.click();
  await expect(page.locator('.ui-notice.success')).toHaveText(/Podcast opgeslagen/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
  const podcastUrl = new URL(page.url()).pathname;

  const panel = page.locator('#publication');
  await expect(panel).toContainText('kunnen die bewaren, ook nadat je de podcast uitzet');
  await panel.getByRole('button', { name: 'Podcast aanzetten' }).click();
  await expect(page.locator('#publication').getByRole('alert')).toContainText('categorie');
  await page.locator('#podcast-category').selectOption({ label: 'Maatschappij en cultuur' });
  await save.click();
  expect((await page.request.get(path)).status()).toBe(404);
  expect((await page.request.get(feedPath)).status()).toBe(404);
  await panel.getByRole('button', { name: 'Podcast aanzetten' }).click();
  await expect(panel).toContainText('De podcast staat aan.');
  await expect(page.locator('#podcast-category')).toHaveValue('Society & Culture');
  await expect(panel).toContainText('Kies een omslag');
  await expect(panel).toContainText('Schrijf een beschrijving in: Engels.');
  await expect(panel.locator('code')).toHaveText([
    new RegExp(`/podcasts/${slug}/feed.xml$`),
    new RegExp(`/en/podcasts/${slug}/feed.xml$`),
  ]);
  if (isA11y()) await narrowGate(page, 'podcast-admin-320-200');

  // The article joins as an episode; the season and number show only for one.
  await page.goto(`/admin/probe/content/${itemId}?tab=details`);
  const choice = page.locator('#podcastId');
  const reveal = async () => {
    // The field may stand in a closed fold of the edit screen.
    for (const fold of await page.locator('details:not([open])', { has: choice }).all())
      await fold.locator('summary').first().click();
  };
  await reveal();
  await expect(page.locator('#podcastKind')).toBeHidden();
  await choice.selectOption({ label: title });
  await expect(page.locator('#podcastNumber')).toBeVisible();
  await page.locator('#podcastKind').selectOption('news');
  await expect(page.locator('#podcastNumber')).toBeHidden();
  await page.locator('#podcastKind').selectOption('episode');
  await page.locator('#podcastNumber').fill('3');
  await page.getByRole('button', { name: 'Opslaan', exact: true }).first().click();
  await expect(page.locator('.ui-notice.error')).toHaveCount(0);
  await reveal();
  await expect(choice.locator('option:checked')).toHaveText(title);
  await expect(page.locator('#podcastNumber')).toHaveValue('3');
  await publish(itemId);

  for (const [prefix, name, label, episode] of [
    ['', 'Abonneren', 'Podcastfeed', 'Vis & otter'],
    ['/en', 'Subscribe', 'Podcast feed', 'Fish & otter'],
  ] as const) {
    await page.goto(`/probe${prefix}/podcasts`);
    await page.locator('main').getByRole('link', { name: title }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
    const link = page.getByRole('navigation', { name }).getByRole('link', { name: label });
    await expect(link).toHaveAttribute('href', `/probe${prefix}/podcasts/${slug}/feed.xml`);
    await expect(page.locator('link[type="application/rss+xml"][href$="/feed.xml"]')).toHaveCount(
      1
    );
    await expect(
      page.locator('.archive-articles').getByRole('link', { name: episode })
    ).toBeVisible();
    if (isA11y()) await narrowGate(page, `podcast-page${prefix.replace('/', '-')}-320-200`);
  }

  // A podcast with a cover: modest, square and beside the title.
  await page.goto('/probe/podcasts/e2e-podcast');
  const cover = (await page.locator('.podcast-cover img').boundingBox())!;
  const heading = (await page.getByRole('heading', { level: 1 }).boundingBox())!;
  expect(cover.width).toBeLessThanOrEqual(256);
  expect(Math.abs(cover.width - cover.height)).toBeLessThan(1);
  expect(heading.x).toBeGreaterThan(cover.x + cover.width);
  const image = await page.locator('meta[property="og:image"]').getAttribute('content');
  expect(image).toMatch(/^https?:\/\/.+\.webp$/);
  const show = await schema(page);
  expect(show).toMatchObject({ '@type': 'PodcastSeries', image });
  expect(new URL(show.webFeed).pathname).toMatch(/\/podcasts\/e2e-podcast\/feed\.xml$/);

  const answer = await page.request.get(feedPath);
  expect(answer.headers()['content-type']).toBe('application/rss+xml; charset=utf-8');
  expect(answer.headers()['cache-control']).toBe('public, no-cache');
  const xml = await answer.text();
  await page.goto('about:blank');
  const read = await page.evaluate((text) => {
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    const itunes = 'http://www.itunes.com/dtds/podcast-1.0.dtd';
    const podcast = 'https://podcastindex.org/namespace/1.0';
    const item = doc.querySelector('item')!;
    const url = (name: string) =>
      item.getElementsByTagNameNS(podcast, name)[0]?.getAttribute('url') ?? '';
    return {
      error: doc.querySelector('parsererror')?.textContent ?? null,
      items: doc.querySelectorAll('item').length,
      category: doc.getElementsByTagNameNS(itunes, 'category')[0]?.getAttribute('text'),
      funding: doc.getElementsByTagNameNS(podcast, 'funding')[0]?.textContent,
      title: item.querySelector('title')?.textContent,
      guid: item.querySelector('guid')?.textContent,
      length: item.querySelector('enclosure')?.getAttribute('length'),
      type: item.querySelector('enclosure')?.getAttribute('type'),
      files: [
        item.querySelector('enclosure')?.getAttribute('url') ?? '',
        url('transcript'),
        url('chapters'),
      ],
    };
  }, xml);
  expect(read).toMatchObject({
    error: null,
    items: 1,
    category: 'Society & Culture',
    funding: 'Steun ons',
    title: 'Vis & otter',
    guid: `mycel:${itemId}:nl`,
    length: String(size),
    type: 'audio/mpeg',
  });

  await exerciseOwnFile(page, { itemId, feedPath });
  const episode = await exerciseEpisodePage(page, { slug, title, ...(await seedOwnEpisode(slug)) });
  await episode.withdrawn();
  await exercisePersonalFeed(page, { slug, title, narrowGate });

  // The feed names the site's own hostname; the suite reaches the same route under /probe.
  const kept: { url: string; etag: string }[] = [
    { url: feedPath, etag: (await page.request.get(feedPath)).headers()['etag']! },
  ];
  for (const file of read.files) {
    const url = `/probe${new URL(file).pathname.replace(/^\/probe(?=\/)/, '')}`;
    const r = await page.request.get(url);
    expect(r.status(), url).toBe(200);
    kept.push({ url, etag: r.headers()['etag']! });
  }
  const audio = kept[1]!.url;
  const part = await page.request.get(audio, { headers: { range: 'bytes=10-19' } });
  expect([part.status(), part.headers()['content-range']]).toEqual([206, `bytes 10-19/${size}`]);
  const head = await page.request.head(audio);
  expect([head.status(), head.headers()['content-length']]).toEqual([200, String(size)]);

  const ask = async () => {
    const seen = [];
    for (const { url, etag } of kept)
      for (const method of ['GET', 'HEAD'])
        seen.push(
          (
            await page.request.fetch(url, {
              method,
              headers: { 'if-none-match': etag, range: 'bytes=0-9' },
            })
          ).status()
        );
    return [...new Set(seen)];
  };
  expect(await ask()).toEqual([304]);
  await page.goto(podcastUrl);
  await expect(page.locator('#podcast-slug')).toHaveAttribute('readonly', '');
  await expect(panel).toContainText('1 aflevering in de feed');
  await panel.locator('summary', { hasText: 'Podcast verwijderen' }).click();
  await panel.getByRole('button', { name: 'Ja, verwijder' }).click();
  await expect(panel.getByRole('alert')).toContainText('Er horen nog artikelen bij');
  await panel.locator('summary', { hasText: 'Podcast uitzetten' }).click();
  await panel.getByRole('button', { name: 'Ja, zet uit' }).click();
  await expect(panel).toContainText('De podcast staat uit');
  expect(await ask()).toEqual([404]);
  expect((await page.request.get(path)).status()).toBe(404);
  const article = await page.request.get(`/probe/articles/${slug}-een`);
  expect(article.status()).toBe(200);
  expect(await article.text()).not.toMatch(/PodcastEpisode|og:audio/);
}
