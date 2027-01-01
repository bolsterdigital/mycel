// The live tally of the announcement bar (ADR 045 rule 13) in a browser, on the petition bar of
// `bar.ts`: 1,299,999 signatures, all from before. Its address answers a visitor from the fifteen
// seconds of the web process; its script rolls to the real count, shows the latest signature again
// to someone who arrives, says it in one line without changing the height of the bar, stands still
// when paused, also on the next page, and with reduced motion only shows the figure.
// Which count and which line it may show when is `src/lib/public/live-tally.test.ts`.
// Rejected: real signatures (each takes a form, a mail and the worker, and a minute of waiting);
// the answers are given here and the clock of the page is ours.
import { expect, type Page, type Route } from '@playwright/test';
import { NARROW, layoutGate, setTextSize } from '../layout';
import { isA11y } from '../project';

const COUNT = 1_299_999;
const LINE = 'Iemand tekende net';

/** The figure on the wheels, as someone sees it once they stand still. */
const wheels = (visitor: Page) =>
  visitor
    .locator('.sa-wheel')
    .evaluateAll((all) =>
      Number(all.map((w) => Number((w as HTMLElement).dataset.d ?? w.textContent) % 10).join(''))
    );
const height = (visitor: Page) =>
  visitor.locator('.site-announcement').evaluate((bar) => bar.getBoundingClientRect().height);

async function address(visitor: Page, page: string) {
  await visitor.goto(page);
  const live = (await visitor.locator('.site-announcement').getAttribute('data-live'))!;
  const answer = await visitor.request.get(live);
  expect(answer.status()).toBe(200);
  expect(answer.headers()['cache-control']).toBe('public, max-age=15');
  expect(Number(answer.headers()['age'])).toBeLessThanOrEqual(15);
  expect(await answer.json()).toEqual({
    live: { participants: COUNT, raised: null, target: null, recent: [] },
    next: 45,
  });
  const etag = answer.headers()['etag']!;
  const again = await visitor.request.get(live, { headers: { 'if-none-match': etag } });
  expect(again.status()).toBe(304);
  const other = live.replace(/[^/]+$/, '01900000-0000-7000-8000-00000000dead');
  expect(await (await visitor.request.get(other)).json()).toEqual({ live: null, next: 45 });
  expect((await visitor.request.get(`${live}x`)).status()).toBe(404);
}

export async function exerciseLiveTally(visitor: Page, page: string) {
  await address(visitor, page);
  const button = visitor.locator('.sa-pause');
  if (!isA11y()) {
    // Without a script the rounded count stands there, and no button for what does not move.
    expect(await wheels(visitor)).toBe(1_200_000);
    await expect(visitor.locator('.sa-more')).toBeVisible();
    return expect(button).toBeHidden();
  }

  const wide = visitor.viewportSize()!;
  let signed = 1;
  const answer = (route: Route) =>
    route.fulfill({
      json: {
        live: {
          participants: COUNT + signed,
          raised: null,
          target: null,
          recent: [{ age: 300, amount: null }],
        },
        next: 45,
      },
    });
  await visitor.route('**/_announcement/*', answer);
  await visitor.clock.install();
  // Away from the bar: it stands still under a pointer.
  await visitor.mouse.move(5, 500);
  const news = visitor.locator('.sa-news');
  for (const [size, text] of [
    [wide, '100%'],
    [{ width: 390, height: 844 }, '100%'],
    [NARROW, '100%'],
    [NARROW, '200%'],
  ] as const) {
    const label = `${size.width} px, ${text}`;
    await visitor.setViewportSize(size);
    await visitor.goto(page);
    await setTextSize(visitor, text);
    await expect(button, label).toBeVisible();
    // The signature of five minutes ago waits its turn: eight seconds.
    await expect.poll(() => wheels(visitor), { message: label }).toBe(COUNT);
    const before = await height(visitor);
    await visitor.clock.runFor(9_000);
    await expect.poll(() => wheels(visitor), { message: label }).toBe(COUNT + 1);
    expect(await height(visitor), `${label}: with a line`).toBe(before);
    if (size === wide) await expect(news).toHaveText(LINE);
    await layoutGate(visitor, `the live tally at ${label}`, '.site-announcement');
    await visitor.clock.runFor(8_000);
    await expect(news, label).toHaveText('');
    expect(await height(visitor), `${label}: after it`).toBe(before);
    await setTextSize(visitor, '');
  }
  await visitor.setViewportSize(wide);

  // Paused, here and on the next page, where the rounded count of the page stays.
  await visitor.goto(page);
  await expect.poll(() => wheels(visitor)).toBe(COUNT);
  await visitor.getByRole('button', { name: 'Zet stil', exact: true }).click();
  await visitor.clock.runFor(60_000);
  expect(await wheels(visitor)).toBe(COUNT);
  await visitor.goto(page);
  const resume = visitor.getByRole('button', { name: 'Ga verder', exact: true });
  await expect(resume).toBeVisible();
  await visitor.clock.runFor(60_000);
  expect(await wheels(visitor)).toBe(1_200_000);
  await resume.click();
  await expect.poll(() => wheels(visitor)).toBe(COUNT);

  // Less motion: the figure at once, nothing said, nothing shown again.
  await visitor.emulateMedia({ reducedMotion: 'reduce' });
  await visitor.goto(page);
  await expect.poll(() => wheels(visitor)).toBe(COUNT + 1);
  signed = 2;
  await visitor.clock.runFor(60_000);
  await expect.poll(() => wheels(visitor)).toBe(COUNT + 2);
  await expect(news).toHaveText('');
  await visitor.emulateMedia({ reducedMotion: null });
  await visitor.unroute('**/_announcement/*', answer);
  await visitor.clock.resume();
}
