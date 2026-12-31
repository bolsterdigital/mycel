// A supporter's own feed (ADR 048) from signing in to ending it, in both projects. A visitor is
// pointed to it from the podcast's page and from the gate of an episode for members, and finds no
// file there. The reader signs in, makes an address on their own page, and a podcast app asks for
// it through the running server: no cookie, only the address. The feed names the episode that the
// public feed leaves out and its file answers by range. Renewing asks first and closes the old
// address; a second post of the same question renews nothing. Ending asks first, and then the feed,
// a HEAD and a range on the kept addresses are 404s nobody stores. The address stands in the answer
// to the reader's form and in no page they open with a GET. On the article the same reader plays the
// episode in their session, and the address the press grants is a 404 without it. Who may hear what is core's
// `podcast/personal.test.ts`.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { blobStoreFor, loadConfig } from '@mycel/api/compose';
import { bytesToBase64, systemPrincipal, useCases } from '@mycel/core';
import { silentMp3 } from '@mycel/core/testing';
import { expectNoAxeViolations } from '../axe';
import { tenantId, withInvoker } from '../invoker';
import { isA11y } from '../project';
import { signInReader } from '../access/reader-signin';

const ADDRESS = 'Jouw adres voor deze podcast';

/** An episode for members of the podcast `slug`, with a file of its own; its article's slug. */
async function seedMembersEpisode(slug: string, sound: Uint8Array): Promise<string> {
  const system = systemPrincipal(await tenantId(), 'e2e');
  const media = { blobs: blobStoreFor(loadConfig()), images: undefined as never };
  return withInvoker(
    async (invoker, uow) => {
      const podcastId = (await uow.run(system, (ctx) => ctx.podcasts.findBySlug(slug)))!.id;
      const { id: audioId } = await invoker.run(useCases.createEpisodeAudio, system, {
        filename: 'leden.mp3',
        bytes: sound.length,
      });
      await invoker.run(useCases.uploadEpisodeAudio, system, {
        id: audioId,
        index: 0,
        bytes: bytesToBase64(sound),
      });
      const { item, revision } = await invoker.run(useCases.createItem, system, {
        slug: `${slug}-leden`,
        document: {
          type: 'article',
          defaultLocale: 'nl',
          locales: ['nl'],
          title: { nl: 'Alleen voor leden' },
          lead: { nl: 'Een aflevering voor steuners.' },
          access: { level: 'members', teaser: 'lead' },
          podcast: { kind: 'episode', podcastId, audioId },
          blocks: [],
        } as never,
      });
      await invoker.run(useCases.publishItem, system, {
        itemId: item.id,
        revisionId: revision.id,
        locale: 'nl',
      });
      return item.slug;
    },
    { media }
  );
}

/** The suite reaches the site's own addresses under /probe, without the reader's cookie. */
const asApp = (address: string) =>
  `/probe${new URL(address).pathname.replace(/^\/probe(?=\/)/, '')}`;

type NarrowGate = (page: Page, label: string, part?: Locator) => Promise<void>;

/** Playing on the open article of a restricted episode, as the reader who is signed in (rule 12). */
async function listenOnArticle(page: Page, bytes: number, narrowGate: NarrowGate) {
  const press = page.getByRole('button', { name: 'Luister 1 min' });
  await expect(press).toBeVisible();
  expect(await page.content()).not.toContain('play?file=');
  await page.screenshot({ path: test.info().outputPath('episode-members-wide.png') });
  await narrowGate(page, 'episode-members');
  await press.click();
  const player = page.locator(isA11y() ? '.episode-player audio' : 'main audio');
  // The browser's own request carries the session: the sound has a length only once it arrived.
  await expect.poll(() => player.evaluate((a: HTMLAudioElement) => a.duration)).toBeGreaterThan(20);
  const src = await player.evaluate((a: HTMLAudioElement) => a.src);
  const range = { headers: { range: 'bytes=10-19' } };
  const part = await page.request.get(src, range);
  expect([part.status(), part.headers()['content-range']]).toEqual([206, `bytes 10-19/${bytes}`]);
  expect(part.headers()['cache-control']).toBe('private, no-store');
  // The same address without the reader's cookie.
  const { pathname, search } = new URL(src);
  const copied = `/probe${pathname}${search}`;
  for (const method of ['GET', 'HEAD']) {
    const refused = await page.request.fetch(copied, { method, ...range });
    expect([refused.status(), refused.headers()['cache-control']]).toEqual([
      404,
      'private, no-store',
    ]);
  }
}

export async function exercisePersonalFeed(
  page: Page,
  {
    slug,
    title,
    narrowGate,
  }: {
    /** A podcast that is on, and its title. */
    slug: string;
    title: string;
    narrowGate: NarrowGate;
  }
) {
  const sound = silentMp3(900);
  const episode = await seedMembersEpisode(slug, sound);
  const request = page.request;
  const pointer = 'Lid? Volg ook de afleveringen voor leden in je podcastapp';

  // A visitor: no file and no address anywhere, only the way to the reader page.
  const publicFeed = await (await request.get(`/probe/podcasts/${slug}/feed.xml`)).text();
  expect(publicFeed).not.toContain('Alleen voor leden');
  expect(publicFeed).not.toContain('/_podcast/personal/');
  for (const path of [`/probe/podcasts/${slug}`, `/probe/articles/${episode}`]) {
    // The browser kept the podcast's page from a minute ago; the query makes it ask again.
    await page.goto(`${path}?members`);
    await expect(page.getByRole('link', { name: pointer })).toHaveAttribute(
      'href',
      '/probe/reader#podcast-feeds'
    );
    expect(await page.content()).not.toContain('/_podcast/personal/');
    await expect(page.locator('.episode-player')).toHaveCount(0);
  }

  // The project in the address: both may start in the same millisecond.
  const site = await signInReader(page, `${slug}-${isA11y() ? 'a11y' : 'nojs'}@example.org`);
  const feeds = page.locator('#podcast-feeds');
  const group = feeds.locator('.reader-feed', {
    has: page.getByRole('heading', { level: 3, name: title }),
  });
  const field = group.getByLabel(ADDRESS);
  await expect(feeds.getByRole('heading', { level: 2 })).toHaveText('Podcasts in je eigen app');
  await expect(feeds).toContainText('Spotify neemt geen eigen adressen aan.');
  await expect(group.getByRole('button')).toHaveText(['Maak mijn adres']);
  await expectNoAxeViolations(page, { label: 'reader-feeds-none' });

  /** Press a button whose answer is a page, and give that answer. */
  const press = async (button: Locator) => {
    const [answer] = await Promise.all([
      page.waitForResponse((r) => r.request().isNavigationRequest() && r.status() === 200),
      button.click(),
    ]);
    return answer;
  };
  const made = await press(group.getByRole('button', { name: 'Maak mijn adres' }));
  expect(made.headers()['cache-control']).toBe('no-store');
  expect(made.headers()['referrer-policy']).toBe('strict-origin');
  await expect(group.getByRole('status').first()).toHaveText(
    'Je adres is gemaakt. Zet het in je podcastapp.'
  );
  const first = await field.inputValue();
  expect(first).toMatch(new RegExp(`^${site}/_podcast/personal/[^/]+/feed\\.xml$`));
  const key = first.split('/').at(-2)!;
  expect(page.url()).not.toContain(key);
  await expect(field).toHaveAttribute('readonly', '');
  await expect(group.getByRole('button')).toHaveText(
    isA11y()
      ? ['Kopieer adres', 'Vernieuw adres', 'Beëindig adres']
      : ['Vernieuw adres', 'Beëindig adres']
  );
  if (isA11y()) {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await group.getByRole('button', { name: 'Kopieer adres' }).click();
    await expect(group.getByText('Gekopieerd.')).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(first);
  }
  // Tall, so the site's header does not stand over a part of the picture for the PR.
  await page.setViewportSize({ width: 1280, height: 2400 });
  await feeds.screenshot({ path: test.info().outputPath('reader-feed-wide.png') });
  await narrowGate(page, 'reader-feed-made', feeds);

  // The app: the feed with the episode for members, and its file by range.
  const feed = asApp(first);
  const answer = await request.get(feed);
  expect([answer.status(), answer.headers()['cache-control']]).toEqual([200, 'private, no-cache']);
  const xml = await answer.text();
  expect(xml).toContain('Alleen voor leden');
  expect(xml).toContain('Vis &amp; otter');
  expect(xml).not.toContain(key);
  const file = asApp(/<enclosure url="([^"]*\/_podcast\/personal\/[^"]+)"/.exec(xml)![1]!);
  const range = { headers: { range: 'bytes=10-19' } };
  const part = await request.get(file, range);
  expect([part.status(), part.headers()['content-range']]).toEqual([
    206,
    `bytes 10-19/${sound.length}`,
  ]);

  // Opened again, the page has no address; the reader asks for the same one.
  await page.goto(`${site}/reader`);
  expect(await page.content()).not.toContain('/_podcast/personal/');
  await expect(group.getByRole('button')).toHaveText([
    'Toon mijn adres',
    'Vernieuw adres',
    'Beëindig adres',
  ]);
  await narrowGate(page, 'reader-feed-actions', group);
  await press(group.getByRole('button', { name: 'Toon mijn adres' }));
  expect(await field.inputValue()).toBe(first);
  // And the episode's own page leads a reader who may hear it to the same place.
  await page.goto(`${site}/articles/${episode}`);
  await expect(
    page.getByRole('link', { name: 'Luister naar deze aflevering in je podcastapp' })
  ).toHaveAttribute('href', '/reader#podcast-feeds');
  await listenOnArticle(page, sound.length, narrowGate);

  // Renewing asks first, and says what stops.
  await page.goto(`${site}/reader`);
  await group.getByRole('button', { name: 'Vernieuw adres' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    `Adres voor ${title} vernieuwen?`
  );
  await expect(page.locator('main')).toContainText('Het oude stopt meteen');
  expect(await page.content()).not.toContain('/_podcast/personal/');
  await expectNoAxeViolations(page, { label: 'reader-feed-renew' });
  await page.getByRole('link', { name: 'Nee, terug naar mijn account' }).click();
  expect((await request.get(feed)).status()).toBe(200);
  await group.getByRole('button', { name: 'Vernieuw adres' }).click();
  const question = {
    podcast: slug,
    locale: 'nl',
    mark: await page.locator('input[name="mark"]').inputValue(),
  };
  await press(page.getByRole('button', { name: 'Ja, vernieuw mijn adres' }));
  await expect(group.getByRole('status').first()).toContainText('Dit is je nieuwe adres.');
  const second = await field.inputValue();
  expect(second).not.toBe(first);
  expect((await request.get(feed)).status()).toBe(404);
  expect((await request.get(file, range)).status()).toBe(404);
  expect((await request.get(asApp(second))).status()).toBe(200);
  // The same question posted again (a refresh, a tab left open) shows the address that stands.
  const again = await request.post(`${site}/reader?/feedRenew`, {
    form: question,
    headers: { origin: site, accept: 'text/html' },
  });
  expect(await again.text()).toContain(second.split('/').at(-2)!);
  expect((await request.get(asApp(second))).status()).toBe(200);

  // Ending asks first too; after it nothing answers at either address.
  const newFile = asApp(
    /<enclosure url="([^"]*\/_podcast\/personal\/[^"]+)"/.exec(
      await (await request.get(asApp(second))).text()
    )![1]!
  );
  await page.goto(`${site}/reader`);
  await group.getByRole('button', { name: 'Beëindig adres' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    `Adres voor ${title} beëindigen?`
  );
  await expect(page.locator('main')).toContainText('Het adres stopt meteen');
  await expectNoAxeViolations(page, { label: 'reader-feed-end' });
  await page.getByRole('button', { name: 'Ja, beëindig mijn adres' }).click();
  await expect(page).toHaveURL(`${site}/reader?feed=ended#podcast-feeds`);
  await expect(feeds.getByRole('status')).toHaveText(
    'Je adres is beëindigd. Apps die het gebruikten, krijgen geen afleveringen meer.'
  );
  await expect(group.getByRole('button')).toHaveText(['Maak mijn adres']);
  await expectNoAxeViolations(page, { label: 'reader-feeds-ended' });
  for (const url of [asApp(second), newFile])
    for (const method of ['GET', 'HEAD']) {
      const refused = await request.fetch(url, { method, ...range });
      expect([refused.status(), refused.headers()['cache-control']], url).toEqual([
        404,
        'private, no-store',
      ]);
    }
  await page.context().clearCookies({ name: 'mycel_reader' });
}
