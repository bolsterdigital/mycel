// Watching or listening to a recording on top (ADR 040, amendment), in both projects. With a
// script the choice under the picture switches in place and goes on within a second of the same
// moment, both ways; while the reader listens the browser asks the video's CDN nothing, and the
// chapters, the transcript and `?t=` follow the sound. Without one each choice opens its player
// page. The granted address answers a range, is kept by nobody and says nothing in the page.
// Then the same recording for members (ADR 039, amendment 2026-12-31): a visitor finds no player,
// a signed-in reader plays it, and the address of its sound is a 404 without their session. Who
// gets a grant and what closes one is core's `media/video-listen.test.ts`.
import { EXAMPLE_IDS, systemPrincipal, useCases } from '@mycel/core';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { signInReader } from '../access/reader-signin';
import { expectNoAxeViolations } from '../axe';
import { tenantId, withInvoker } from '../invoker';
import { layoutGate, NARROW, setTextSize } from '../layout';
import { isA11y } from '../project';

const at = (media: Locator) => media.evaluate((el: HTMLMediaElement) => el.currentTime);
const playing = (media: Locator) =>
  expect
    .poll(() => media.evaluate((el: HTMLMediaElement) => !el.paused && el.readyState > 1))
    .toBe(true);
const seek = (media: Locator, seconds: number) =>
  media.evaluate((el: HTMLMediaElement, to) => void (el.currentTime = to), seconds);

/** The address of the sound: a range of it, kept by nobody. */
async function expectGranted(page: Page, src: string, size: number) {
  expect(src).toContain('kind=audio');
  const part = await page.request.get(src, { headers: { range: 'bytes=10-19' } });
  expect([part.status(), part.headers()['content-range']]).toEqual([206, `bytes 10-19/${size}`]);
  expect(part.headers()['content-type']).toBe('audio/mpeg');
  expect(part.headers()['cache-control']).toBe('private, no-store');
}

export async function exerciseWatchOrListen(
  page: Page,
  {
    path,
    asked,
    size,
  }: {
    /** The article, in Dutch. */
    path: string;
    /** What the video's CDN was asked, as it goes. */
    asked: string[];
    /** The bytes of the recording's sound. */
    size: number;
  }
) {
  const stage = page.locator('.media-stage');
  const choice = stage.getByRole('group', { name: 'Kijken of luisteren' });
  const watch = choice.getByRole('button', { name: 'Kijken' });
  const listen = choice.getByRole('button', { name: 'Luisteren' });
  const audio = page.locator('audio');

  // The longest labels at the narrowest width: whole words in whole buttons.
  await page.setViewportSize(NARROW);
  await page.goto(`${path}?t=2`);
  expect(await page.content()).not.toContain('kind=audio');
  await setTextSize(page, '200%');
  await layoutGate(page, 'watch or listen at 320 and 200%', '.media-modes');
  for (const button of [watch, listen]) {
    const box = (await button.boundingBox())!;
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
    expect(await button.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  }
  if (isA11y()) await expectNoAxeViolations(page, { label: 'watch or listen at 320 and 200%' });
  await stage.screenshot({ path: test.info().outputPath('watch-or-listen-320-200.png') });
  await setTextSize(page, '');
  await page.setViewportSize({ width: 1280, height: 900 });

  if (!isA11y()) {
    // Without a script each choice opens its player page, at the moment the page was asked for.
    await listen.click();
    await expect(audio).toHaveAttribute('src', /kind=audio.*#t=2$/);
    await expect(page.locator('video')).toHaveCount(0);
    const src = new URL((await audio.getAttribute('src'))!, page.url());
    await expectGranted(page, src.href.replace(/#.*/, ''), size);
    await page.getByRole('link', { name: 'Terug naar de pagina' }).click();
    await watch.click();
    await expect(page.locator('video')).toHaveAttribute('src', /\.mp4$/);
    await expect(audio).toHaveCount(0);
    return;
  }

  // Listening first, from `?t=`, without the video ever being asked for.
  asked.length = 0;
  await listen.press('Enter');
  await playing(audio);
  await expect(listen).toHaveAttribute('aria-pressed', 'true');
  await expect(watch).toHaveAttribute('aria-pressed', 'false');
  await expect(listen).toBeFocused();
  expect(await at(audio)).toBeGreaterThanOrEqual(2);
  expect(asked).toEqual([]);
  await expectGranted(page, await audio.evaluate((el: HTMLAudioElement) => el.src), size);
  // Captions need a picture; sharing, the transcript and the chapters follow the sound.
  await expect(stage.locator('.caption-modes')).toBeHidden();
  await audio.evaluate((el: HTMLAudioElement) => el.pause());
  const chapters = stage.getByRole('region', { name: 'Hoofdstukken' });
  await chapters.getByRole('button', { name: /In het water/ }).click();
  await playing(audio);
  expect(await at(audio)).toBeGreaterThanOrEqual(3);
  await expect(chapters.getByRole('button', { name: /In het water/ })).toHaveAttribute(
    'aria-current',
    'true'
  );
  await stage.locator('.read-along-lines > li').nth(1).getByRole('button').click();
  await expect.poll(() => at(audio)).toBeLessThan(3);
  await expect(stage.locator('.read-along-lines > li').nth(1)).toHaveAttribute(
    'aria-current',
    'true'
  );
  expect(asked).toEqual([]);
  await expectNoAxeViolations(page, { label: 'listening', dark: true });
  await stage.screenshot({ path: test.info().outputPath('listening-1280.png') });

  // To the picture: the same moment, and one player.
  await audio.evaluate((el: HTMLAudioElement) => el.pause());
  await seek(audio, 1.5);
  await watch.click();
  const video = stage.locator('video');
  await playing(video);
  await expect(audio).toHaveCount(0);
  await expect(watch).toHaveAttribute('aria-pressed', 'true');
  await expect(stage.locator('.caption-modes')).toBeVisible();
  const watched = await at(video);
  expect(watched).toBeGreaterThanOrEqual(1.4);
  expect(watched).toBeLessThan(2.5);
  expect(asked.some((file) => file.endsWith('.mp4'))).toBe(true);

  // And back to the sound: the picture is away and its CDN hears nothing more.
  await video.evaluate((el: HTMLVideoElement) => el.pause());
  await seek(video, 2.5);
  await expect.poll(() => at(video)).toBeCloseTo(2.5, 1);
  await listen.click();
  asked.length = 0;
  await playing(audio);
  await expect(video).toBeHidden();
  const heard = await at(audio);
  expect(heard).toBeGreaterThanOrEqual(2.4);
  expect(heard).toBeLessThan(3.5);
  expect(await video.evaluate((el: HTMLVideoElement) => el.hasAttribute('src'))).toBe(false);
  await expect
    .poll(() => audio.evaluate((el: HTMLAudioElement) => el.ended), { timeout: 10_000 })
    .toBe(true);
  expect(asked).toEqual([]);

  // The element that comes back is the one the reader left, at the moment the sound reached.
  await seek(audio, 3);
  await watch.click();
  await playing(video);
  expect(await at(video)).toBeGreaterThanOrEqual(2.9);
  expect(await at(video)).toBeLessThan(4);
  await video.evaluate((el: HTMLVideoElement) => el.pause());
}

/** The same recording in an article for members, whose teaser shows the video's block. */
export async function membersRecording(page: Page, name: string) {
  const system = systemPrincipal(await tenantId(), 'e2e');
  const slug = `${name}-leden`;
  await withInvoker(async (invoker) => {
    const { item, revision } = await invoker.run(useCases.createItem, system, {
      slug,
      document: {
        type: 'article',
        defaultLocale: 'nl',
        locales: ['nl'],
        title: { nl: 'Voor leden langs de rivier' },
        lead: { nl: 'Een gesprek voor steuners.' },
        presentation: { profile: 'media' },
        access: { level: 'members', teaser: { blocks: 1 } },
        blocks: [{ id: 'film', type: 'video', version: 1, props: { videoId: EXAMPLE_IDS.video } }],
      },
    });
    await invoker.run(useCases.publishItem, system, {
      itemId: item.id,
      revisionId: revision.id,
      locale: 'nl',
    });
  });
  const play = page.locator('form[data-managed-video]');
  await page.goto(`/probe/articles/${slug}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Voor leden langs de rivier');
  await expect(play).toHaveCount(0);
  await expect(page.getByRole('group', { name: 'Kijken of luisteren' })).toHaveCount(0);
  expect(await page.content()).not.toMatch(/otter zwemt|In het water/);
  const endpoint = `/_video/nl/article/${slug}/film`;
  const refused = await page.request.post(`/probe${endpoint}`, {
    form: { renew: '1' },
    // The visitor's own page posts it, so the origin check is not what refuses.
    headers: { origin: new URL(page.url()).origin },
  });
  expect(refused.status()).toBe(404);

  const site = await signInReader(page, `${name}-${isA11y() ? 'a11y' : 'nojs'}@example.org`);
  await page.goto(`${site}/articles/${slug}`);
  await expect(play).toHaveCount(1);
  await page.getByRole('button', { name: 'Luisteren' }).click();
  const audio = page.locator('audio');
  // The browser's own request carries the session: the sound has a length only once it arrived.
  await expect.poll(() => audio.evaluate((a: HTMLAudioElement) => a.duration)).toBeGreaterThan(4);
  const { pathname, search } = new URL(await audio.evaluate((a: HTMLAudioElement) => a.src));
  for (const method of ['GET', 'HEAD']) {
    const copied = await page.request.fetch(`/probe${pathname}${search}`, { method });
    expect([copied.status(), copied.headers()['cache-control']]).toEqual([
      404,
      'private, no-store',
    ]);
  }
  await page.goto(`${site}/articles/${slug}`);
  await page.getByRole('button', { name: 'Kijken' }).click();
  await expect(page.locator('video')).toHaveCount(1);
  if (isA11y()) await playing(page.locator('video'));
  await page.context().clearCookies({ name: 'mycel_reader' });
}
