// The real list creation form produces one editable page, then the same public routes serve
// each locale's archive and editions. Both browser projects follow ordinary links.
import { randomBytes } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { systemPrincipal, useCases } from '@mycel/core';
import { tenantId, withInvoker } from '../invoker';
import { layoutGate, NARROW, setTextSize } from '../layout';
import { expectNoAxeViolations } from '../axe';
import { ADMIN, login } from '../login';
import { isA11y } from '../project';
import { subscribeFromEdition } from './subscribe';

const PROMISE = {
  nl: 'Elke maand het nieuws van de stad.',
  en: 'News from the city every month.',
};

const SEARCH = {
  nl: {
    label: 'Zoek in deze nieuwsbrief',
    word: 'agenda',
    one: '1 editie met ‘agenda second’.',
    none: 'Geen editie met ‘zonderantwoord’.',
  },
  en: {
    label: 'Search this newsletter',
    word: 'agenda',
    one: '1 edition with ‘agenda second’.',
    none: 'No edition with ‘zonderantwoord’.',
  },
};

/** A paragraph with a link in it. */
const linked = (text: string, slug: string) => ({
  type: 'doc' as const,
  content: [
    {
      type: 'paragraph' as const,
      content: [
        {
          type: 'text' as const,
          text: `${text} ${slug}`,
          marks: [{ type: 'link' as const, attrs: { href: 'https://example.org/agenda' } }],
        },
      ],
    },
  ],
});

export async function exerciseNewsletterArchive(page: Page) {
  const list = `archive-${randomBytes(4).toString('hex')}`;
  const nl = `nieuws-${list}`;
  const en = `news-${list}`;
  await login(page, '/admin/probe/nieuwsbrief/lijsten', ADMIN, { 'accept-language': 'nl' });
  await page.locator('.new-list summary').click();
  await page.locator('#new-list-name').fill(list);
  await page.locator('#new-list-scope').fill(list);
  await page.locator('#new-list-archive-nl').fill(nl);
  await page.locator('#new-list-archive-en').fill(en);
  await setTextSize(page, '200%');
  await layoutGate(page, 'new newsletter list');
  await expectNoAxeViolations(page);
  await page.getByRole('button', { name: 'Nieuwe lijst' }).click();
  const row = page.locator('.newsletter-lists > li').filter({ hasText: list });
  await expect(row.getByRole('link', { name: 'Archiefpagina bewerken' })).toBeVisible();
  await setTextSize(page, '200%');
  await layoutGate(page, 'newsletter list with archive');
  await expectNoAxeViolations(page);
  if (isA11y())
    await page.screenshot({
      path: test.info().outputPath('archive-list-nl-320-200.png'),
      fullPage: true,
    });
  // The archive's editor says what its introduction is for; the site writes no promise itself.
  await row.getByRole('link', { name: 'Archiefpagina bewerken' }).click();
  await expect(page.locator('[id="lead.nl-hint"]')).toContainText('hoe vaak');
  await expect(page.locator('[id="lead.nl"]')).toHaveValue('');
  await withInvoker(async (invoker) => {
    const actor = systemPrincipal(await tenantId(), 'archive-probe');
    const archive = await invoker.run(useCases.getArchive, actor, { list });
    const { item, revision } = await invoker.run(useCases.getItem, actor, {
      itemId: archive.pageId!,
    });
    const promised = await invoker.run(useCases.updateItem, actor, {
      itemId: item.id,
      baseRevisionId: revision.id,
      document: { ...revision.document, lead: PROMISE },
    });
    for (const locale of ['nl', 'en'])
      await invoker.run(useCases.publishItem, actor, {
        itemId: item.id,
        revisionId: promised.revision.id,
        locale,
      });
    for (const slug of [`${list}-first`, `${list}-second`]) {
      const { item } = await invoker.run(useCases.createItem, actor, {
        slug,
        document: {
          type: 'article',
          profile: 'edition',
          defaultLocale: 'nl',
          locales: ['nl', 'en'],
          title: {
            nl: `Een editie voor de hele stad ${slug}`,
            en: `An edition for the whole city ${slug}`,
          },
          lead: { nl: `Kort over ${slug}.`, en: `In short, ${slug}.` },
          blocks: [
            {
              type: 'heading',
              version: 1,
              props: { text: { nl: 'Nieuws uit de stad', en: 'News from the city' } },
            },
            // A link between the button and the form: one Tab after the button reaches the form
            // only when the button really leads there.
            {
              type: 'rich-text',
              version: 1,
              props: { content: { nl: linked('De agenda', slug), en: linked('The agenda', slug) } },
            },
          ],
          delivery: { email: { listId: list, subject: { nl: slug, en: slug } } },
        },
      });
      for (const locale of ['nl', 'en'])
        await invoker.run(useCases.publishItem, actor, {
          itemId: item.id,
          revisionId: item.latestRevisionId,
          locale,
        });
    }
  });
  await page.setViewportSize(NARROW);
  for (const [prefix, archive, all, next] of [
    ['', nl, 'Alle edities', 'Volgende editie'],
    ['/en', en, 'All editions', 'Next edition'],
  ] as const) {
    const oldMarkdown = await page.request.get(`/probe${prefix}/articles/${list}-first?format=md`, {
      maxRedirects: 0,
    });
    expect(oldMarkdown.status()).toBe(301);
    expect(oldMarkdown.headers().location).toContain(`/${archive}/${list}-first?format=md`);
    await page.goto(`/probe${prefix}/articles/${list}-first`);
    await expect(page).toHaveURL(new RegExp(`/probe${prefix}/${archive}/${list}-first$`));
    await expect(page.locator('head link[rel="canonical"]')).toHaveAttribute(
      'href',
      new RegExp(`/${archive}/${list}-first$`)
    );
    await expect(page.getByRole('link', { name: all })).toBeVisible();
    await setTextSize(page, '200%');
    await layoutGate(page, 'web edition');
    const signup = page.locator('main form button[type=submit]').last();
    expect(await signup.evaluate((button) => getComputedStyle(button).hyphens)).toBe('none');
    await expectNoAxeViolations(page);
    const neighbour = page.getByRole('link', { name: new RegExp(next) });
    await expect(neighbour).toBeVisible();
    const target = await neighbour.boundingBox();
    expect(target!.width).toBeGreaterThanOrEqual(44);
    expect(target!.height).toBeGreaterThanOrEqual(44);
    await neighbour.focus();
    await expect(neighbour).toBeFocused();
    if (isA11y()) {
      await page.screenshot({
        path: test.info().outputPath(`archive-edition-${archive}-320-200.png`),
        fullPage: true,
      });
      expect(await neighbour.evaluate((a) => getComputedStyle(a).outlineStyle)).not.toBe('none');
    }
    await neighbour.press('Enter');
    await expect(page).toHaveURL(new RegExp(`/${archive}/${list}-second$`));
    await page.getByRole('link', { name: all }).click();
    await expect(page).toHaveURL(new RegExp(`/${archive}$`));
    await expect(page.locator(`a[href$="/${archive}/${list}-first"]`)).toBeVisible();
    await setTextSize(page, '200%');
    await layoutGate(page, 'newsletter archive');
    await expectNoAxeViolations(page);
    await searchArchive(page, { list, archive, locale: prefix ? 'en' : 'nl' });
    const rss = await page.request.get(`/probe${prefix}/${archive}/feed.xml`);
    expect(rss.status()).toBe(200);
    expect(await rss.text()).toContain(`/${archive}/${list}-first`);
    const ordinary = await page.request.get(`/probe${prefix}/feed.xml`);
    expect(await ordinary.text()).not.toContain(list);
    const locale = prefix ? 'en' : 'nl';
    await subscribeFromEdition(page, {
      locale,
      list,
      edition: `/probe${prefix}/${archive}/${list}-first`,
      latest: {
        title: `${prefix ? 'An edition for the whole city' : 'Een editie voor de hele stad'} ${list}-second`,
        path: `/${archive}/${list}-second`,
      },
      name: list,
      promise: PROMISE[locale],
    });
  }
}

/** Looks for an edition by a word of its text, as a visitor: by keyboard, and back again. */
async function searchArchive(
  page: Page,
  { list, archive, locale }: { list: string; archive: string; locale: 'nl' | 'en' }
) {
  const t = SEARCH[locale];
  const main = page.locator('main');
  await expect(main.locator('.overview-introduction')).toHaveCount(2);
  const field = main.getByRole('searchbox', { name: t.label });
  const ask = async (question: string) => {
    await field.fill(question);
    await field.press('Enter');
    await expect(page).toHaveURL(new RegExp(`/${archive}\\?q=`));
    await expect(field).toHaveValue(question);
  };
  await ask(`${t.word} second`);
  await expect(main).toContainText(t.one);
  await expect(main.locator('.overview-item')).toHaveCount(1);
  await expect(main.locator(`a[href$="/${archive}/${list}-second"]`)).toBeVisible();
  await expect(page.locator('head meta[name="robots"]')).toHaveAttribute('content', /noindex/);
  await expect(page.locator('head link[rel="canonical"]')).toHaveAttribute(
    'href',
    new RegExp(`/${archive}$`)
  );
  const answer = await page.request.get(page.url());
  expect(answer.headers()['x-robots-tag']).toBe('noindex');
  await ask('zonderantwoord');
  await expect(main).toContainText(t.none);
  await setTextSize(page, '200%');
  await layoutGate(page, 'newsletter archive without an answer');
  await expectNoAxeViolations(page);
  if (isA11y())
    await page.screenshot({
      path: test.info().outputPath(`archive-search-${archive}-320-200.png`),
      fullPage: true,
    });
  // The browser's way back keeps the question before; the link leads to every edition.
  await page.goBack();
  await expect(field).toHaveValue(`${t.word} second`);
  await main.locator('.overview-found a').click();
  await expect(page).toHaveURL(new RegExp(`/${archive}$`));
  await expect(main.locator('.overview-item')).toHaveCount(2);
}
