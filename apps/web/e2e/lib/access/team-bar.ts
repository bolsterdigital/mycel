// The team's bar under a page of an open site (ADR 047 rule 11), on a phone and in both projects, so
// the whole way also runs without JavaScript: from an edit screen to the page, from the bar on that
// page back to the screen, in the language of the page; put away, and there again with the next look
// from the admin. What a visitor gets is asked beside it: the same bytes for no cookie, a made-up one
// and the pass of who left the team, and no login for who was sent a link out of the admin.
// Which address leads to which screen is `lib/server/content/address/edit-links.test.ts`, under which
// page the bar offers one is `lib/server/public/closed/bar.test.ts`, and the locks of the pass are
// core records (`visibility/visibility.test.ts`). The bar on a closed site is the same bar.
import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import { systemPrincipal, useCases } from '@mycel/core';
import { testTenant } from '@mycel/db/testing';
import { expectNoAxeViolations } from '../axe';
import { asOwner, withInvoker } from '../invoker';
import { NARROW, forcedColorsProblems, layoutGate, setTextSize } from '../layout';
import { forwarded, login } from '../login';
import { flowLanguage, isA11y } from '../project';
import { shareCardOf } from '../published/share-cards';

const LOCALES = ['nl', 'en'] as const;
type Lang = (typeof LOCALES)[number];

/** The words of the bar, in the language of the page, and of the admin's link to the site. */
const COPY = {
  nl: {
    title: 'Bomen in de straat',
    view: 'Bekijk op de site',
    bar: 'Balk voor het team',
    edit: 'Bewerk deze pagina',
    hide: 'Verberg',
  },
  en: {
    title: 'Trees in the street',
    view: 'View on the site',
    bar: 'Team bar',
    edit: 'Edit this page',
    hide: 'Hide',
  },
} as const;
const PATH = { nl: '/articles/bomen', en: '/en/articles/bomen' } as const;
const PHONE = { width: 390, height: 844 };
/** Every width at which the bar takes another form, and the ones between. */
const WIDTHS = [1440, 768, 767, 480, 479, 390, 360, 352, 351, 320];

const barOf = (page: Page, lang: Lang) =>
  page.getByRole('complementary', { name: COPY[lang].bar, exact: true });

/** An open site with one article, live in both languages, and an editor who reads the flow's. */
async function openSite() {
  const slug = `balk-${test.info().project.name}-${Date.now().toString(36)}`;
  const email = `${slug}@probe.test`;
  const { id } = await asOwner((owner) =>
    testTenant(owner, slug, {
      name: 'Otterdam',
      locales: [...LOCALES],
      platformDomain: process.env['PLATFORM_DOMAIN']!,
    })
  );
  const by = systemPrincipal(id, 'e2e');
  const text = (words: string) => ({
    type: 'doc' as const,
    content: Array.from({ length: 12 }, () => ({
      type: 'paragraph',
      content: [{ type: 'text', text: `${words} `.repeat(12).trim() }],
    })),
  });
  const made = await withInvoker(async (invoker) => {
    const { operatorId } = await invoker.run(useCases.inviteMember, by, {
      email,
      capabilities: ['content:read', 'content:write'],
    });
    const { item, revision } = await invoker.run(useCases.createItem, by, {
      slug: 'bomen',
      document: {
        type: 'article',
        defaultLocale: 'nl',
        locales: [...LOCALES],
        title: { nl: COPY.nl.title, en: COPY.en.title },
        blocks: [
          {
            id: 'tekst',
            type: 'rich-text',
            version: 1,
            props: { content: { nl: text('Een boom erbij.'), en: text('One more tree.') } },
          },
        ],
      },
    });
    for (const locale of LOCALES)
      await invoker.run(useCases.publishItem, by, {
        itemId: item.id,
        revisionId: revision.id,
        locale,
      });
    return { operatorId, itemId: item.id };
  });
  await asOwner((owner) =>
    owner
      .updateTable('operators')
      .set({ ui_locale: flowLanguage() })
      .where('email', '=', email)
      .execute()
  );
  return { ...made, slug, email, by, origin: `http://${slug}.localhost:4173` };
}

/** All of an answer that a visitor or a cache acts on, with the page itself. */
async function answer(request: APIRequestContext, url: string, cookie?: string) {
  const res = await request.get(url, { headers: cookie ? { cookie } : {} });
  const { etag, vary, 'cache-control': cache, 'x-robots-tag': robots } = res.headers();
  return { status: res.status(), etag, vary, cache, robots, html: await res.text() };
}

/** One row at every width, nothing cut off at 320 px or with text twice as large, and under all of it. */
async function fits(page: Page, lang: Lang) {
  const strip = page.locator('.site-strip');
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    expect((await strip.boundingBox())!.height, `one row at ${width}px, ${lang}`).toBe(50);
  }
  await layoutGate(page, `team bar at 320px, ${lang}`);
  await page.screenshot({ path: test.info().outputPath(`team-bar-320-${lang}.png`) });
  await page.setViewportSize(NARROW);
  await setTextSize(page, '200%');
  await layoutGate(page, `team bar at 320px / 200%, ${lang}`);
  for (const control of await strip.locator('a, button').all())
    await expect(control).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: test.info().outputPath(`team-bar-320-200-${lang}.png`) });
  await setTextSize(page, '16px');
  await page.setViewportSize(PHONE);
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  const footer = (await page.getByRole('contentinfo').boundingBox())!;
  // To the pixel: a page is scrolled by whole ones, and its height need not be.
  expect(Math.floor(footer.y + footer.height)).toBeLessThanOrEqual((await strip.boundingBox())!.y);
  await page.evaluate(() => scrollTo(0, 0));
  await expectNoAxeViolations(page, { label: `team bar, ${lang}`, dark: true });
  await page.emulateMedia({ forcedColors: 'active' });
  expect(await forcedColorsProblems(page, '.site-strip')).toEqual([]);
  await page.emulateMedia({ forcedColors: 'none' });
}

export async function exerciseTeamBar(page: Page, browser: Browser) {
  const site = await openSite();
  const url = site.origin + PATH.nl;
  const edit = (lang: Lang) => `/admin/${site.slug}/content/${site.itemId}?locale=${lang}`;
  const outside = await browser.newContext({
    javaScriptEnabled: isA11y(),
    extraHTTPHeaders: forwarded(),
  });
  // The worker draws a card after a publication, and the page then names it.
  for (const lang of LOCALES) await shareCardOf(outside.request, site.origin + PATH[lang]);
  const before = await answer(outside.request, url);
  expect(before).toMatchObject({
    status: 200,
    etag: expect.any(String),
    cache: 'public, max-age=60, stale-while-revalidate=600',
  });

  // This browser takes the page as a visitor first: that copy may not stand in for the one with the bar.
  await page.setViewportSize(PHONE);
  await page.goto(url);
  await expect(barOf(page, 'nl')).toHaveCount(0);
  await login(page, edit('nl'), site.email);
  /** What the editor does: from the edit screen to the page, beside it. */
  const look = async (lang: Lang) => {
    await page.goto(edit(lang));
    await page.locator('.admin-menu > summary').click();
    const link = page.getByRole('link', { name: COPY[flowLanguage()].view, exact: true });
    const [tab] = await Promise.all([page.waitForEvent('popup'), link.click()]);
    await tab.setViewportSize(PHONE);
    await expect(tab).toHaveURL(site.origin + PATH[lang]);
    await expect(tab.getByRole('heading', { level: 1, name: COPY[lang].title })).toBeVisible();
    const bar = barOf(tab, lang);
    await expect(bar).toBeVisible();
    return { tab, bar };
  };

  const first = await look('nl');
  await first.bar.getByRole('button', { name: COPY.nl.hide }).click();
  await expect(first.bar).toHaveCount(0);
  await expect(first.tab).toHaveURL(url);
  expect((await first.tab.reload())!.headers()['cache-control']).toBe('private, no-store');
  await expect(first.bar).toHaveCount(0);
  await first.tab.close();
  for (const lang of LOCALES) {
    const { tab, bar } = await look(lang);
    if (isA11y()) await fits(tab, lang);
    await bar.getByRole('link', { name: COPY[lang].edit }).click();
    await expect
      .poll(() => new URL(tab.url()).pathname + new URL(tab.url()).search)
      .toBe(edit(lang));
    await expect(tab.locator(`#title\\.${lang}`)).toHaveValue(COPY[lang].title);
    await tab.close();
  }

  // The same pass in a bare request: the bar here, where no cache may keep it, and nothing elsewhere.
  const cookies = await page.context().cookies(site.origin);
  const cookie = `mycel_view=${cookies.find(({ name }) => name === 'mycel_view')!.value}`;
  const held = await answer(outside.request, url, cookie);
  expect(held).toMatchObject({ etag: undefined, cache: 'private, no-store', robots: 'noindex' });
  expect(held.html).toContain('site-strip');
  const elsewhere = await answer(outside.request, 'http://probe.localhost:4173/', cookie);
  expect(elsewhere.cache).not.toContain('private');
  expect(elsewhere.html).not.toContain('site-strip');

  // Out of the team, out of the bar: to the byte what it was before anybody held a pass.
  await withInvoker((invoker) =>
    invoker.run(useCases.removeMember, site.by, { operatorId: site.operatorId })
  );
  for (const sent of [cookie, 'mycel_view=made-up', undefined])
    expect(await answer(outside.request, url, sent)).toEqual(before);
  expect(before.html).not.toContain('site-strip');

  // Whoever follows the admin's own link gets the page: the reader it was sent to, and who is
  // logged in but no longer of this team. (A member with a login step too few: second-step.ts.)
  for (const reader of [await outside.newPage(), page]) {
    await reader.goto(`${site.origin}/_pass?return=${encodeURIComponent(PATH.nl)}`);
    await expect(reader).toHaveURL(url);
    await expect(reader.getByRole('heading', { level: 1, name: COPY.nl.title })).toBeVisible();
    await expect(barOf(reader, 'nl')).toHaveCount(0);
  }
  await outside.close();
}

/**
 * The player that follows the reader stands at the edge where the bar is, and keeps clear of it. For
 * the flow that has a recording (`published/media-profile.ts`), on the probe site.
 */
export async function dockedAboveTeamBar(page: Page, path: string) {
  await login(page, '/admin/probe');
  await page.goto(`http://probe.localhost:4173/_pass?return=${encodeURIComponent(path)}`);
  await page.setViewportSize({ width: 390, height: 700 });
  const stage = page.locator('.media-stage');
  await stage.locator('.read-along-lines button').first().click();
  await expect
    .poll(() => stage.locator('video').evaluate((el: HTMLVideoElement) => !el.paused))
    .toBe(true);
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  await expect(stage).toHaveClass(/\bis-docked\b/);
  const bar = (await page.locator('.site-strip').boundingBox())!;
  for (const part of ['.video-player', '.media-undock']) {
    const box = (await stage.locator(part).boundingBox())!;
    expect(box.y + box.height, part).toBeLessThanOrEqual(bar.y);
  }
}
