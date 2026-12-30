// The editor enables filters on one list. Visitors use the same published page through
// keyboard navigation, shared URLs and ordinary GET requests in both browser projects.
import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { systemPrincipal, useCases, type Invoker, type Principal } from '@mycel/core';
import { testTenant } from '@mycel/db/testing';
import { asOwner, withInvoker } from '../invoker';
import { editorReady, reloadsEditor } from '../editor';
import { NARROW, layoutGate, setTextSize } from '../layout';
import { login } from '../login';
import { isA11y } from '../project';
import { expectNoAxeViolations } from '../axe';
import { shareCardOf } from '../published/share-cards';
import { cornerProblems } from '../theme/corners';

async function seedVacancies(invoker: Invoker, principal: Principal) {
  const general = await invoker.run(useCases.getSiteGeneral, principal, {});
  await invoker.run(useCases.updateSiteGeneral, principal, {
    baseVersion: general.version,
    general: {
      ...general.value,
      vacancyFacets: {
        sectors: [{ key: 'news', label: { nl: 'Journalistiek', en: 'Journalism' } }],
        regions: [{ key: 'west', label: { nl: 'West', en: 'West' } }],
      },
    },
  });
  const fixtures = [
    { slug: 'veldredacteur', nl: 'Veldredacteur', en: 'Field editor' },
    { slug: 'verslaggever', nl: 'Verslaggever', en: 'Reporter' },
    { slug: 'onderzoeker', nl: 'Onderzoeker', en: 'Researcher' },
    { slug: 'gesloten', nl: 'Oeveronderzoeker', en: 'Riverbank researcher' },
  ] as const;
  for (const { slug, nl, en } of fixtures) {
    const { item, revision } = await invoker.run(useCases.createItem, principal, {
      slug,
      document: {
        type: 'page',
        profile: 'vacancy',
        defaultLocale: 'nl',
        locales: ['nl', 'en'],
        title: { nl, en },
        blocks: [],
        vacancy: {
          closesOn: slug === 'gesloten' ? '2001-01-04' : '2099-01-04',
          hours: { min: 24, max: 32 },
          location: { nl: 'Otterdam', en: 'Otterdam' },
          sectors: ['news'],
          region: 'west',
          contract: slug === 'onderzoeker' ? 'permanent' : 'fixed-term',
          education: 'hbo',
        },
      },
    });
    for (const locale of ['nl', 'en'])
      await invoker.run(useCases.publishItem, principal, {
        itemId: item.id,
        revisionId: revision.id,
        locale,
      });
  }
}

export async function exerciseVacancyIndex(page: Page) {
  const slug = 'vacancy-list-' + randomUUID().slice(0, 8);
  const tenant = await asOwner((owner) =>
    testTenant(owner, slug, {
      name: 'Vacatures',
      locales: ['nl', 'en'],
      platformDomain: process.env['PLATFORM_DOMAIN']!,
    })
  );
  const principal = systemPrincipal(tenant.id, 'e2e');
  const email = slug + '@probe.test';
  await withInvoker(async (invoker) => {
    await invoker.run(useCases.inviteMember, principal, { email, capabilities: ['tenant:admin'] });
    await seedVacancies(invoker, principal);
    const { item, revision } = await invoker.run(useCases.createItem, principal, {
      slug: 'vacatures',
      document: {
        type: 'page',
        defaultLocale: 'nl',
        locales: ['nl', 'en'],
        title: { nl: 'Vacatures', en: 'Vacancies' },
        blocks: [
          {
            type: 'overview',
            version: 1,
            props: { source: 'vacancy', limit: '1', archive: true, order: 'oldest' },
          },
          { type: 'overview', version: 1, props: { layout: 'list', limit: '24' } },
        ],
      },
    });
    const [open, closed] = revision.document.blocks;
    await login(page, `/admin/${slug}/content/${item.id}?block=${closed!.id}`, email, {
      'accept-language': 'en',
    });
    await editorReady(page);
    const field = (id: string, key: string) => page.locator(`[name="b.${id}.p.${key}"]`);
    await field(closed!.id, 'source').selectOption('vacancy');
    await field(closed!.id, 'vacancyState').selectOption('closed');
    await reloadsEditor(page, () =>
      page.getByRole('button', { name: 'Save', exact: true }).click()
    );
    await page.goto(`/admin/${slug}/content/${item.id}?block=${open!.id}`);
    await editorReady(page);
    await field(open!.id, 'filters').check();
    if (isA11y()) {
      await page.setViewportSize(NARROW);
      await setTextSize(page, '200%');
      await layoutGate(page, 'vacancy-index-editor', 'main');
      await page.screenshot({
        path: test.info().outputPath('vacancy-index-editor-320-200.png'),
        fullPage: true,
      });
      await page.setViewportSize({ width: 1280, height: 900 });
    }
    await reloadsEditor(page, () =>
      page.getByRole('button', { name: 'Save', exact: true }).click()
    );
    const saved = await invoker.run(useCases.getItem, principal, { itemId: item.id });
    for (const locale of ['nl', 'en'])
      await invoker.run(useCases.publishItem, principal, {
        itemId: item.id,
        revisionId: saved.revision.id,
        locale,
      });
  });
  await checkVisitorFilters(page, `/${slug}/vacatures`, `/${slug}/en/vacatures`);
}

async function checkVisitorFilters(page: Page, path: string, englishPath: string) {
  await page.goto(path);
  const open = page.locator('.overview-cards');
  const closed = page.locator('.overview-list');
  const form = open.locator('.overview-filters');
  await expect(open.getByText('3 vacatures', { exact: true })).toBeVisible();
  await expect(open.locator('.overview-item')).toContainText('Otterdam');
  await expect(open.locator('.overview-item')).toContainText('24–32');
  await expect(open.locator('.overview-item')).toContainText('4 januari 2099');
  await expect(open.getByRole('link', { name: 'Oeveronderzoeker' })).toHaveCount(0);
  await expect(closed.getByRole('link', { name: 'Oeveronderzoeker' })).toBeVisible();
  await expect(closed.locator('.overview-filters')).toHaveCount(0);

  await form.getByLabel('Sector').selectOption('news');
  await form.getByLabel('Regio').selectOption('west');
  await form.getByLabel('Dienstverband').selectOption('fixed-term');
  await form.getByLabel('Uren per week').selectOption('24-35');
  await form.getByLabel('Opleiding').selectOption('hbo');
  await form.getByRole('button', { name: 'Filter resultaten' }).press('Enter');
  const query = 'sector=news&region=west&contract=fixed-term&hours=24-35&education=hbo';
  await expect(page).toHaveURL((url) => url.pathname === path && url.search === '?' + query);
  await expect(open.getByText('2 vacatures', { exact: true })).toBeVisible();

  await open.getByRole('link', { name: 'Toon ouder' }).click();
  await expect(page).toHaveURL((url) => url.search === '?p=2&' + query);
  await page.reload();
  await expect(form.getByLabel('Sector')).toHaveValue('news');
  await expect(open.getByText('2 vacatures', { exact: true })).toBeVisible();
  await expect(open.locator('.overview-item')).not.toContainText('Onderzoeker');
  await expect(open.getByRole('link', { name: 'Toon nieuwer' })).toHaveAttribute(
    'href',
    path + '?' + query
  );
  await form.getByRole('link', { name: 'Wis filters' }).click();
  await expect(page).toHaveURL((url) => url.pathname === path && url.search === '');
  await expect(open.getByText('3 vacatures', { exact: true })).toBeVisible();

  // The head names the page's share card once the worker drew it, which changes the ETag.
  await shareCardOf(page.request, path);
  const fixedTerm = await page.request.get(path + '?contract=fixed-term');
  const etag = fixedTerm.headers()['etag'];
  expect(etag).toBeTruthy();
  expect(fixedTerm.headers()['cache-control']).toContain('public');
  const same = await page.request.get(path + '?contract=fixed-term', {
    headers: { 'if-none-match': etag! },
  });
  expect(same.status()).toBe(304);
  const permanent = await page.request.get(path + '?contract=permanent', {
    headers: { 'if-none-match': etag! },
  });
  expect(permanent.status()).toBe(200);
  expect(permanent.headers()['etag']).not.toBe(etag);
  expect(await permanent.text()).toContain('1 vacature');

  await page.goto(path + '?sector=retired&contract=permanent&contract=internship&hours=unknown');
  await expect(page).toHaveURL((url) => url.search === '?contract=permanent');
  await expect(form.getByLabel('Sector')).toHaveValue('');
  await expect(open.getByRole('link', { name: 'Onderzoeker', exact: true })).toBeVisible();
  await page.goto(path + '?contract=internship');
  await expect(open.getByText('0 vacatures', { exact: true })).toBeVisible();
  await expect(form.getByRole('link', { name: 'Wis filters' })).toBeVisible();

  if (isA11y()) {
    await page.setViewportSize(NARROW);
    for (const [url, lang] of [
      [path, 'nl'],
      [englishPath, 'en'],
    ] as const) {
      await page.goto(url + '?' + query);
      await setTextSize(page, '200%');
      await expectNoAxeViolations(page);
      await layoutGate(page, 'vacancy-filter-actions ' + lang, 'main');
      expect(await cornerProblems(page), 'the filters of a list').toEqual([]);
      const facts = open.locator('.overview-vacancy');
      await expect(facts).toBeVisible();
      expect(
        await facts.evaluate((element) => {
          const meta = element.parentElement!;
          const { left, right } = meta.getBoundingClientRect();
          const clipStart = left - parseFloat(getComputedStyle(meta).marginInlineStart);
          const range = document.createRange();
          range.selectNodeContents(element);
          return Array.from(range.getClientRects()).every(
            (rect) => rect.left >= clipStart - 1 && rect.right <= right + 1
          );
        }),
        'every vacancy fact is inside the visible card area'
      ).toBe(true);

      await page.screenshot({
        path: test.info().outputPath(`vacancy-filters-${lang}-320-200.png`),
        fullPage: true,
      });
    }
  }
}
