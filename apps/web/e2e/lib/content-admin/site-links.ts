// From the admin to the site in one click, from the bar: every screen to the front page, and an edit
// screen to what it edits, in the language being edited, where that is live. On a closed site the
// same link goes through the view pass. A site of its own per project, since it closes.
// Which address belongs to which item, language and kind of site is proven over the memory adapter
// (`lib/server/content/address/view-links.test.ts`); here the links are followed.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { systemPrincipal, useCases } from '@mycel/core';
import { testTenant } from '@mycel/db/testing';
import { COPY } from '../access/closed-site';
import { asOwner, withInvoker } from '../invoker';
import { NARROW, layoutGate, setTextSize } from '../layout';
import { login } from '../login';
import { flowLanguage, isA11y } from '../project';

/** The words for what a screen edits, and for a row of the list. */
const ITEM = {
  nl: { bar: 'Bekijk op de site', row: 'Op de site: Over ons' },
  en: { bar: 'View on the site', row: 'On the site: Over ons' },
};

/** What is live, with its address and its heading; the campaign's page is made by its campaign. */
const LIVE = [
  ['', 'Voorpagina', { type: 'page' }],
  ['over-ons', 'Over ons', { type: 'page' }],
  ['articles/bomen', 'Bomen in de straat', { type: 'article' }],
  [
    'bewonersavond',
    'Bewonersavond',
    {
      type: 'page',
      profile: 'event',
      event: { startsAt: '2099-03-14T19:30', location: { nl: 'Buurthuis' } },
    },
  ],
] as const;

/** An open site, live in Dutch only, with one administrator who reads the flow's language. */
async function seed() {
  const slug = `bekijk-${test.info().project.name}-${Date.now().toString(36)}`;
  const email = `${slug}@probe.test`;
  const { id } = await asOwner((owner) =>
    testTenant(owner, slug, {
      name: 'Otterdam',
      locales: ['nl', 'en'],
      platformDomain: process.env['PLATFORM_DOMAIN']!,
    })
  );
  const by = systemPrincipal(id, 'e2e');
  const { live, draft } = await withInvoker(async (invoker) => {
    await invoker.run(useCases.inviteMember, by, { email, capabilities: ['tenant:admin'] });
    const publish = (itemId: string, revisionId: string) =>
      invoker.run(useCases.publishItem, by, { itemId, revisionId, locale: 'nl' });
    const create = (slug: string, title: string, document: object) =>
      invoker.run(useCases.createItem, by, {
        slug,
        document: {
          defaultLocale: 'nl',
          locales: ['nl', 'en'],
          title: { nl: title, en: `${title} (en)` },
          blocks: [],
          ...document,
        } as never,
      });
    const live: { id: string; path: string; title: string }[] = [];
    for (const [path, title, document] of LIVE) {
      const { item, revision } = await create(path.split('/').at(-1) || 'index', title, document);
      await publish(item.id, revision.id);
      live.push({ id: item.id, path, title });
    }
    const { landingItemId } = await invoker.run(useCases.composeCampaign, by, {
      kind: 'petition',
      slug: 'petitie',
      title: { nl: 'Red het bos' },
      defaultLocale: 'nl',
      locales: ['nl'],
    });
    const { item } = await invoker.run(useCases.getItem, by, { itemId: landingItemId });
    await publish(item.id, item.latestRevisionId);
    live.push({ id: item.id, path: 'petitie', title: 'Red het bos' });
    const { item: draft } = await create('later', 'Komt later', { type: 'page' });
    return { live, draft };
  });
  await asOwner((owner) =>
    owner
      .updateTable('operators')
      .set({ ui_locale: flowLanguage() })
      .where('email', '=', email)
      .execute()
  );
  return { slug, email, by, live, draft, origin: `http://${slug}.localhost:4173` };
}

/** One click opens `url` beside the admin, with the thing itself on it. */
async function opens(page: Page, link: Locator, url: string, title: string) {
  const [tab] = await Promise.all([page.waitForEvent('popup'), link.click()]);
  await expect(tab).toHaveURL(url);
  await expect(tab.getByRole('heading', { level: 1, name: title })).toBeVisible();
  await tab.close();
}

export async function exerciseSiteLinks(page: Page) {
  const copy = COPY[flowLanguage()];
  const item = ITEM[flowLanguage()];
  const site = await seed();
  const admin = `/admin/${site.slug}`;
  const toSite = page.getByRole('link', { name: copy.look, exact: true });
  const toItem = page.locator('.ui-item-bar').getByRole('link', { name: item.bar, exact: true });

  await login(page, admin, site.email);
  await opens(page, toSite, `${site.origin}/`, 'Voorpagina');
  if (isA11y()) {
    const wide = page.viewportSize()!;
    await page.setViewportSize(NARROW);
    await setTextSize(page, '200%');
    await page.locator('.admin-menu > summary').click();
    await expect(toSite).toBeInViewport({ ratio: 1 });
    await layoutGate(page, 'dashboard at 320px / 200%', '.admin-shell');
    await page.screenshot({ path: test.info().outputPath('dashboard-320-200.png') });
    await setTextSize(page, '16px');
    await page.setViewportSize(wide);
    await page.screenshot({ path: test.info().outputPath('dashboard.png') });
  }
  for (const { id, path, title } of site.live) {
    await page.goto(`${admin}/content/${id}`);
    await opens(page, toItem, `${site.origin}/${path}`, title);
  }

  // Nothing of its own to open, so the way to the site: a language that is not online, and a draft.
  const about = site.live[1]!;
  await page.goto(`${admin}/content/${about.id}?locale=en`);
  await expect(page.locator('#title\\.en')).toHaveValue('Over ons (en)');
  await expect(toItem).toHaveCount(0);
  await expect(toSite).toHaveAttribute('href', `${site.origin}/`);
  const { id: itemId, latestRevisionId: revisionId } = site.draft;
  await page.goto(`${admin}/content/${itemId}`);
  await expect(page.locator('#title\\.nl')).toHaveValue('Komt later');
  await expect(toItem).toHaveCount(0);

  // Closed on its own screen: the server that handles it knows at once, any other within 30 s.
  await page.goto(`${admin}/domeinen`);
  await page.locator('summary', { hasText: copy.close }).click();
  await page.getByRole('button', { name: copy.confirm }).click();
  await expect(page.getByRole('status')).toContainText(copy.isClosed);
  await page.goto(admin);
  await expect(toSite).toHaveAttribute('href', `${site.origin}/_pass`);
  await page.goto(`${admin}/content?type=page&q=over`);
  // In the row's menu at this width, which is closed: found by its name, not by its role.
  await expect(page.locator(`a[aria-label="${item.row}"]`).first()).toHaveAttribute(
    'href',
    `${site.origin}/_pass?return=%2Fover-ons`
  );
  // Published now, since this browser may still hold a copy of what it opened before.
  await withInvoker((invoker) =>
    invoker.run(useCases.publishItem, site.by, { itemId, revisionId, locale: 'nl' })
  );
  await page.goto(`${admin}/content/${itemId}`);
  await opens(page, toItem, `${site.origin}/later`, 'Komt later');
}
