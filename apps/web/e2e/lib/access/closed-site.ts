// A closed site (ADR 047) in the browser, in both projects, so the whole path also runs without
// JavaScript: a visitor meets one fixed page at every address, a member of the team gets past it
// with the ordinary login, signs the petition as a visitor would, and the confirmation link works
// for someone without a pass; then the Domains screen refuses to open the site without the host's
// right, opens it with the right, and closes it again. A site of its own per project, because
// closing one would take it from every other test.
// Which routes are closed is `lib/server/public/closed/routes.test.ts`, over every route on disk;
// the locks of the pass are core records (`visibility/visibility.test.ts`).
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { systemPrincipal, useCases } from '@mycel/core';
import { testTenant } from '@mycel/db/testing';
import { expectNoAxeViolations } from '../axe';
import { pastMinimumFillTime } from '../form';
import { asOwner, withInvoker } from '../invoker';
import { NARROW, layoutGate, setTextSize } from '../layout';
import { forwarded, login } from '../login';
import { flowLanguage, isA11y } from '../project';

export const COPY = {
  nl: {
    title: 'Deze site is niet openbaar',
    view: 'Inloggen en bekijken',
    retry: 'Inloggen om de site te bekijken is niet gelukt.',
    line: 'Deze site is niet openbaar; alleen jij en je team zien hem.',
    look: 'Bekijk de site',
    open: 'Zet de site openbaar',
    refused: 'Vraag je hoster om dit aan te zetten.',
    isOpen: 'De site is openbaar.',
    close: 'Sluit de site',
    confirm: 'Ja, sluit de site',
    isClosed: 'De site is niet meer openbaar.',
    sign: 'Teken de petitie',
    email: 'E-mailadres',
    confirmSign: 'Bevestig mijn deelname',
    confirmed: 'Deelname bevestigd',
  },
  en: {
    title: 'This site is not public',
    view: 'Log in and view',
    retry: 'Logging in to view the site did not work.',
    line: 'This site is not public; only you and your team see it.',
    look: 'View the site',
    open: 'Make the site public',
    refused: 'Ask your host to switch this on.',
    isOpen: 'The site is public.',
    close: 'Close the site',
    confirm: 'Yes, close the site',
    isClosed: 'The site is no longer public.',
    sign: 'Sign the petition',
    email: 'Email',
    confirmSign: 'Confirm my participation',
    confirmed: 'Participation confirmed',
  },
} as const;

/** What the site filled in and nobody outside the team may read. */
const NAME = 'Actiecomité Stille Straat';
const TITLE = { nl: 'Geef de straat terug', en: 'Give the street back' };
/** A page whose address is also a route that stays open for mail. */
const SHADOWED = 'Stille pagina';
/** A newsletter with one edition, to which the page after a confirmation would lead. */
const LIST = 'stille-post';
const EDITION = 'Eerste stille editie';

/** A closed site with one administrator and an open petition. */
async function closedSite(project: string) {
  const slug = `dicht-${project}-${Date.now().toString(36)}`;
  const email = `${slug}@probe.test`;
  const tenant = await asOwner((owner) =>
    testTenant(owner, slug, {
      name: NAME,
      locales: ['nl', 'en'],
      platformDomain: process.env['PLATFORM_DOMAIN']!,
    })
  );
  const system = systemPrincipal(tenant.id, 'e2e');
  await withInvoker(async (invoker) => {
    await invoker.run(useCases.inviteMember, system, { email, capabilities: ['tenant:admin'] });
    const campaign = await invoker.run(useCases.composeCampaign, system, {
      kind: 'petition',
      title: TITLE,
      defaultLocale: 'nl',
      locales: ['nl', 'en'],
      slug: 'petitie',
      goal: { target: 500, milestones: [] },
    });
    const { item } = await invoker.run(useCases.getItem, system, {
      itemId: campaign.landingItemId,
    });
    for (const locale of ['nl', 'en'])
      await invoker.run(useCases.publishItem, system, {
        itemId: item.id,
        revisionId: item.latestRevisionId,
        locale,
      });
    const shadowed = await invoker.run(useCases.createItem, system, {
      slug: 'unsubscribe',
      document: {
        type: 'page',
        defaultLocale: 'nl',
        locales: ['nl'],
        title: { nl: SHADOWED },
        blocks: [],
      },
    });
    await invoker.run(useCases.publishItem, system, {
      itemId: shadowed.item.id,
      revisionId: shadowed.revision.id,
      locale: 'nl',
    });
    await invoker.run(useCases.createForm, system, { kind: 'signup', list: LIST });
    const edition = await invoker.run(useCases.createItem, system, {
      slug: 'eerste-editie',
      document: {
        type: 'article',
        profile: 'edition',
        defaultLocale: 'nl',
        locales: ['nl', 'en'],
        title: { nl: EDITION, en: EDITION },
        blocks: [],
        delivery: { email: { listId: LIST, subject: { nl: EDITION, en: EDITION } } },
      },
    });
    for (const locale of ['nl', 'en'])
      await invoker.run(useCases.publishItem, system, {
        itemId: edition.item.id,
        revisionId: edition.revision.id,
        locale,
      });
    const { updatedAt } = await invoker.run(useCases.getCampaign, system, {
      campaignId: campaign.id,
    });
    await invoker.run(useCases.openCampaign, system, {
      campaignId: campaign.id,
      baseUpdatedAt: updatedAt,
    });
    await invoker.run(useCases.updateSiteVisibility, system, { visibility: 'closed' });
  });
  // The flow's language is the administrator's own choice: the browser's is the spec's.
  await asOwner((owner) =>
    owner
      .updateTable('operators')
      .set({ ui_locale: flowLanguage() })
      .where('email', '=', email)
      .execute()
  );
  return { id: tenant.id, slug, email, origin: `http://${slug}.localhost:4173` };
}

/** What the hoster does through the platform API. */
const setRight = (id: string, allowed: boolean) =>
  asOwner((owner) =>
    owner
      .updateTable('tenants')
      .set({ entitlements: JSON.stringify({ public_site: allowed }) })
      .where('id', '=', id)
      .execute()
  );

/** The confirmation link in the newest spooled mail to `to` (scripts/e2e/e2e.mjs sets the dir). */
async function confirmationLink(to: string): Promise<string> {
  const dir = process.env['MAIL_SPOOL_DIR'];
  if (!dir) throw new Error('MAIL_SPOOL_DIR is not set; run through scripts/e2e/e2e.mjs');
  const mail = () =>
    readdirSync(dir)
      .map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')))
      .find((m) => m.to.email === to);
  await expect.poll(() => !!mail(), { timeout: 15_000, message: `mail to ${to}` }).toBe(true);
  return /https?:\/\/\S+\/confirm\?token=\S+/.exec(mail().text)![0];
}

async function narrowGate(page: Page, label: string, within: string) {
  if (!isA11y()) return;
  const wide = page.viewportSize()!;
  await page.setViewportSize(NARROW);
  await setTextSize(page, '200%');
  await layoutGate(page, `${label} at 320px / 200%`, within);
  await page.screenshot({
    path: test.info().outputPath(`${label.replaceAll(' ', '-')}-320-200.png`),
    fullPage: true,
  });
  await setTextSize(page, '16px');
  await page.setViewportSize(wide);
}

export async function exerciseClosedSite(page: Page, browser: Browser, project: string) {
  const lang = flowLanguage();
  const copy = COPY[lang];
  const site = await closedSite(project);
  const petition = `${site.origin}/${lang === 'nl' ? '' : 'en/'}petitie`;
  const outside = await browser.newContext({
    javaScriptEnabled: isA11y(),
    // The fixed page follows the browser, not the operator's choice, which it does not know.
    locale: lang === 'nl' ? 'nl-NL' : 'en-GB',
    extraHTTPHeaders: forwarded(),
  });
  const visitor = await outside.newPage();

  // A visitor: the same page for the petition, its Markdown, the Markdown of a page that shares
  // its address with an open route, the site map and a form post.
  const met = await visitor.goto(petition);
  expect(met!.status()).toBe(403);
  await expect(visitor.getByRole('heading', { level: 1, name: copy.title })).toBeVisible();
  await expectNoAxeViolations(visitor, { label: 'closed site', dark: true });
  await narrowGate(visitor, 'closed site', 'main');
  for (const answer of [
    met!,
    await outside.request.get(`${petition}?format=md`),
    await outside.request.get(`${site.origin}/unsubscribe?format=md`),
    await outside.request.get(`${site.origin}/sitemap.xml`),
    await outside.request.post(petition, {
      headers: { origin: site.origin },
      form: { email: 'x@example.org' },
    }),
  ]) {
    expect(answer.status(), answer.url()).toBe(403);
    expect(answer.headers()['cache-control']).toBe('no-store');
    const body = await answer.text();
    expect(body).not.toContain(NAME);
    expect(body).not.toContain(TITLE[lang]);
    expect(body).not.toContain(SHADOWED);
  }

  // The team: the button leads through the login back to the page that was asked for.
  await login(page, `/admin/${site.slug}/domeinen`, site.email);
  await expect(page.locator('.admin-closed-site')).toContainText(copy.line);
  await expect(page.getByRole('link', { name: copy.look })).toHaveAttribute(
    'href',
    `${site.origin}/_pass`
  );
  await page.goto(petition);
  await page.getByRole('link', { name: copy.view }).click();
  await expect(page).toHaveURL(petition);
  await expect(page.getByRole('heading', { level: 1, name: TITLE[lang] })).toBeVisible();
  const seen = await page.reload();
  expect(seen!.headers()['cache-control']).toBe('private, no-store');
  expect(seen!.headers()['etag']).toBeUndefined();

  // A code that was made up, or made for another browser, opens nothing.
  await visitor.goto(`${site.origin}/_pass/enter?code=made-up`);
  await expect(visitor.getByText(copy.retry)).toBeVisible();

  // Signing works as it will for visitors, and the link in the mail needs no pass.
  const signer = `dicht-${project}-${Date.now()}@example.org`;
  await pastMinimumFillTime(page);
  await page.getByLabel(copy.email).fill(signer);
  await page.getByRole('button', { name: copy.sign }).click();
  await expect(page).toHaveURL(/\/petitie\/thanks$/);
  await visitor.goto(await confirmationLink(signer));
  await expect(visitor.locator('body')).not.toContainText(NAME);
  await expectNoAxeViolations(visitor, { label: 'confirmation on a closed site' });
  await visitor.getByRole('button', { name: copy.confirmSign }).click();
  await expect(visitor.getByRole('heading', { level: 1, name: copy.confirmed })).toBeVisible();
  // The answer to a subscription leads to the newsletter for who may see the site, and says our own
  // words only to who may not, whatever list the address names.
  const subscribed = `${site.origin}/confirm/confirmed?locale=${lang}&list=${LIST}`;
  await page.goto(subscribed);
  await expect(page.locator('main a')).toContainText(EDITION);
  await visitor.goto(subscribed);
  await expect(visitor.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(visitor.locator('body')).not.toContainText(EDITION);
  await expect(visitor.locator('main a')).toHaveCount(0);
  // So does leaving: the page answers, whatever this token is worth.
  const leaving = await outside.request.get(`${site.origin}/unsubscribe?token=forged`);
  expect(leaving.status()).not.toBe(403);
  expect(await leaving.text()).not.toContain(NAME);

  // The host took the right away after the screen was read: the button is refused.
  const domains = `/admin/${site.slug}/domeinen`;
  await page.goto(domains);
  await narrowGate(page, 'domains of a closed site', '.admin-workspace');
  if (isA11y()) await expectNoAxeViolations(page, { label: 'domains of a closed site' });
  await setRight(site.id, false);
  await page.getByRole('button', { name: copy.open }).click();
  await expect(page.getByRole('alert')).toContainText(copy.refused);
  await expect(page.getByRole('button', { name: copy.open })).toHaveCount(0);

  await setRight(site.id, true);
  await page.goto(domains);
  await page.getByRole('button', { name: copy.open }).click();
  await expect(page.getByRole('status')).toContainText(copy.isOpen);
  await expect(page.getByText(copy.line)).toHaveCount(0);
  expect((await visitor.goto(petition))!.status()).toBe(200);
  await expect(visitor.getByRole('heading', { level: 1, name: TITLE[lang] })).toBeVisible();

  await page.locator('summary', { hasText: copy.close }).click();
  await narrowGate(page, 'closing a site', '#visibility');
  await page.getByRole('button', { name: copy.confirm }).click();
  await expect(page.getByRole('status')).toContainText(copy.isClosed);
  expect((await outside.request.get(petition)).status()).toBe(403);
  await outside.close();
}
