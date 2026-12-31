// An episode on another site (ADR 046, second amendment), in both projects: the head of its article
// names the small player, a page of another origin frames it and the sound plays there, and the
// same page cannot frame the article or the podcast's page. After a withdrawal the frame holds one
// sentence. What the player may contain is `embed.test.ts`.
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test, type Page } from '@playwright/test';
import { expectNoAxeViolations } from '../axe';
import { layoutGate, setTextSize } from '../layout';
import { isA11y } from '../project';

/**
 * Opens a page of another origin with `address` in a frame. A server of its own, because Chromium
 * keeps a page that Playwright answers for a made-up public host away from this machine.
 */
async function framed(page: Page, address: string) {
  const server = createServer((_, response) => {
    response.setHeader('content-type', 'text/html');
    response.end(`<!doctype html><html lang="nl"><title>Elders</title><main><h1>Elders</h1>
      <iframe title="Speler" src="${address}" width="640" height="360"></iframe></main></html>`);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    await page.goto(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`);
  } finally {
    server.close();
    server.closeAllConnections();
  }
  return page.frameLocator('iframe');
}

export async function exerciseEmbed(
  page: Page,
  { article, show, title, itemId }: { article: string; show: string; title: string; itemId: string }
) {
  await page.goto(article);
  const origin = new URL(page.url()).origin;
  const named = await page.locator('meta[property="og:video"]').getAttribute('content');
  expect(new URL(named!).pathname).toMatch(new RegExp(`/_podcast/${itemId}/nl/embed$`));
  await expect(page.locator('meta[property="og:video:type"]')).toHaveAttribute(
    'content',
    'text/html'
  );
  // X's card is a player exactly when the page has a share image to go with it.
  const image = await page.locator('meta[property="og:image"]').count();
  await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute(
    'content',
    image ? 'player' : 'summary'
  );
  await expect(page.locator('meta[name="twitter:player"]')).toHaveCount(image ? 1 : 0);

  const address = `${origin}/probe/_podcast/${itemId}/nl/embed`;
  const player = await framed(page, address);
  const link = player.getByRole('link', { name: 'Alleen geluid' });
  await expect(link).toHaveAttribute('href', article);
  await expect(player.getByText(title)).toBeVisible();
  const audio = player.locator('audio');
  await expect(audio).toBeVisible();
  if (isA11y()) {
    await audio.evaluate((a: HTMLAudioElement) => {
      a.muted = true;
      return a.play();
    });
    await expect
      .poll(() => audio.evaluate((a: HTMLAudioElement) => a.currentTime))
      .toBeGreaterThan(0);
  }
  await page.screenshot({ path: test.info().outputPath('episode-embed-640x360.png') });

  // Nothing else of the site goes into that frame.
  for (const closed of [article, show]) {
    await framed(page, `${origin}${closed}`);
    await expect
      .poll(() =>
        page
          .frames()
          .find((frame) => frame !== page.mainFrame())
          ?.url()
      )
      .toBe('chrome-error://chromewebdata/');
  }

  await page.goto(address);
  if (isA11y()) {
    await expectNoAxeViolations(page, { label: 'episode-embed' });
    await page.emulateMedia({ colorScheme: 'dark' });
    await expectNoAxeViolations(page, { label: 'episode-embed-dark' });
    await page.screenshot({ path: test.info().outputPath('episode-embed-dark.png') });
    await page.emulateMedia({ colorScheme: null });
    await page.setViewportSize({ width: 320, height: 360 });
    await setTextSize(page, '200%');
    await layoutGate(page, 'episode-embed-320-200', 'main');
    await expectNoAxeViolations(page, { label: 'episode-embed-320-200' });
    await page.screenshot({
      path: test.info().outputPath('episode-embed-320-200.png'),
      fullPage: true,
    });
    await setTextSize(page, '');
    await page.setViewportSize({ width: 1280, height: 900 });
  }

  return async function withdrawn() {
    const gone = await framed(page, address);
    await expect(gone.getByText('Deze aflevering is nu niet af te spelen.')).toBeVisible();
    await expect(gone.locator('audio, a, h1')).toHaveCount(0);
  };
}
