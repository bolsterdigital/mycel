// A section as a podcast (ADR 040), in both projects, so the whole path also runs without
// JavaScript: the admin switches it on, is refused without a category and with an http support
// link, and reads what is still missing; a visitor finds the feed in the head and in the
// subscription row; the browser's own XML parser reads it; the files it names answer whole, by
// range and as 304, and after switching off the same addresses with the same validators are 404s.
// The recording is the shared fixture with an audio row and a file written here as the worker
// writes them, because this suite runs no codec. Its own section per run. Which articles are
// episodes is core's `podcast.test.ts`.
import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { blobStoreFor, type RuntimeConfig } from '@mycel/api/compose';
import { AUDIO_PROFILE, EXAMPLE_IDS, systemPrincipal, useCases, videoAudioKey } from '@mycel/core';
import { expectNoAxeViolations } from '../axe';
import { tenantId, withInvoker } from '../invoker';
import { NARROW, layoutGate, setTextSize } from '../layout';
import { login } from '../login';
import { isA11y } from '../project';

const MP3 = new URL(
  '../../../../../packages/import-wordpress/fixtures/uploads/2025/03/gesprek.mp3',
  import.meta.url
);

async function seed(slug: string) {
  const tenant = await tenantId();
  const system = systemPrincipal(tenant, 'e2e');
  const videoId = EXAMPLE_IDS.video;
  const bytes = new Uint8Array(await readFile(MP3));
  const blobs = blobStoreFor(process.env as unknown as RuntimeConfig);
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
    const section = await invoker.run(useCases.createSection, system, {
      slug,
      title: { nl: 'Langs de oever', en: 'Along the bank' },
      description: { nl: 'Gesprekken aan het water.' },
    });
    const { item, revision } = await invoker.run(useCases.createItem, system, {
      slug: `${slug}-een`,
      document: {
        type: 'article',
        defaultLocale: 'nl',
        locales: ['nl', 'en'],
        title: { nl: 'Vis & otter', en: 'Fish & otter' },
        lead: { nl: 'Een gesprek.', en: 'A conversation.' },
        presentation: { profile: 'media' },
        sectionId: section.id,
        blocks: [{ id: 'film', type: 'video', version: 1, props: { videoId } }],
      } as never,
    });
    for (const locale of ['nl', 'en'])
      await invoker.run(useCases.publishItem, system, {
        itemId: item.id,
        revisionId: revision.id,
        locale,
      });
    return { sectionId: section.id, itemId: item.id, size: bytes.length };
  });
}

/** At 320 px and 200 % text: the layout gate and axe, with a screenshot for the PR. */
async function narrowGate(page: Page, label: string) {
  await page.setViewportSize(NARROW);
  await setTextSize(page, '200%');
  await layoutGate(page, label, 'main');
  await expectNoAxeViolations(page, { label });
  await page.screenshot({ path: test.info().outputPath(`${label}.png`), fullPage: true });
  await setTextSize(page, '');
  await page.setViewportSize({ width: 1280, height: 900 });
}

export async function exercisePodcast(page: Page) {
  test.setTimeout(120_000);
  const slug = `podcast-${randomUUID().slice(0, 8)}`;
  const { sectionId, itemId, size } = await seed(slug);
  const path = `/probe/sections/${slug}`;
  const feedPath = `${path}/podcast.xml`;
  expect((await page.request.get(feedPath)).status()).toBe(404);
  // Not in the browser: it may keep a public page for a minute, and the feed appears in this one.
  expect(await (await page.request.get(path)).text()).not.toContain('podcast.xml');

  await login(page, `/admin/probe/sections/${sectionId}`);
  const panel = page.locator('#podcast');
  const on = panel.getByLabel('Deze rubriek als podcast publiceren');
  const save = panel.getByRole('button', { name: 'Podcast opslaan' });
  await expect(panel).toContainText('kunnen die bewaren, ook nadat je dit uitzet');
  await on.check();
  await panel.getByLabel('Steunlink (optioneel)').fill('http://example.org/steun');
  await panel.getByLabel('Tekst van de steunlink').fill('Steun ons');
  await save.click();
  await expect(panel.getByRole('alert')).toContainText('https://');
  await expect(on).toBeChecked();
  await panel.getByLabel('Steunlink (optioneel)').fill('https://example.org/steun');
  await save.click();
  await expect(panel.getByRole('alert')).toContainText('Kies een categorie');
  await panel.getByLabel('Categorie').selectOption({ label: 'Maatschappij en cultuur' });
  await save.click();
  await expect(panel.getByRole('status')).toHaveText('Podcast opgeslagen.');
  await expect(on).toBeChecked();
  await expect(panel.getByLabel('Categorie')).toHaveValue('Society & Culture');
  await expect(panel).toContainText('1 aflevering in de feed');
  await expect(panel).toContainText('Kies een omslag voor deze rubriek');
  await expect(panel).toContainText('Schrijf een beschrijving van deze rubriek in: English.');
  await expect(panel.locator('code')).toHaveText([
    new RegExp(`/sections/${slug}/podcast.xml$`),
    new RegExp(`/en/sections/${slug}/podcast.xml$`),
  ]);
  if (isA11y()) await narrowGate(page, 'podcast-admin-320-200');

  for (const [prefix, name, label] of [
    ['', 'Abonneren', 'Podcastfeed'],
    ['/en', 'Subscribe', 'Podcast feed'],
  ] as const) {
    await page.goto(`/probe${prefix}/sections/${slug}`);
    const link = page.getByRole('navigation', { name }).getByRole('link', { name: label });
    await expect(link).toHaveAttribute('href', `/probe${prefix}/sections/${slug}/podcast.xml`);
    await expect(
      page.locator('link[type="application/rss+xml"][href$="/podcast.xml"]')
    ).toHaveCount(1);
    if (isA11y()) await narrowGate(page, `podcast-section${prefix.replace('/', '-')}-320-200`);
  }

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

  // The feed names the site's own hostname; the suite reaches the same route under /probe.
  const kept: { url: string; etag: string }[] = [
    { url: feedPath, etag: answer.headers()['etag']! },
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
  await page.goto(`/admin/probe/sections/${sectionId}`);
  await on.uncheck();
  await save.click();
  await expect(panel).toContainText('Uit.');
  expect(await ask()).toEqual([404]);
  expect(await (await page.request.get(path)).text()).not.toContain('podcast.xml');
}
