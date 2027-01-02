// flow: consent
import { exerciseFormConfirmation } from './lib/forms/confirmation';
import { expect, test, type APIRequestContext, type Page, type Response } from '@playwright/test';
import { createHash } from 'node:crypto';
import { exerciseAnalyticsSettings } from './lib/analytics/settings';
import { exerciseVisits } from './lib/analytics/visits';
import { exerciseIntegrationSettings } from './lib/integrations/settings';
import { exerciseManagedVideo } from './lib/integrations/managed-video';
import { exerciseVideoEmbeds } from './lib/integrations/video';
import { exerciseConsent } from './lib/integrations/consent';
import { exerciseForeignSite, exercisePageviews } from './lib/analytics/pageviews';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expectNoAxeViolations } from './lib/axe';
import {
  flowLocale,
  isA11y,
  onlyA11y,
  onlyNoJs,
  NAVIGATION_SCRIPT,
  TRANSITIONS_SCRIPT,
} from './lib/project';
import { callApi, postUseCase } from './lib/api';
import { pastMinimumFillTime } from './lib/form';
import { ADMIN, forwarded, login } from './lib/login';
import {
  NARROW,
  TEXT_SIZES,
  actionBlockProblems,
  actionBlocks,
  layoutGate,
  setTextSize,
} from './lib/layout';
import {
  BLOCK_DEFINITIONS as DEFS,
  SIGNIN_MIN_FILL_SECONDS,
  SupporterEvent,
  UNSUBSCRIBE_TTL_MS,
  capabilitiesFor,
  ingest,
  systemPrincipal,
  unsubscribeLink,
  UseCaseError,
  useCases,
} from '@mycel/core';
import { HmacSigner } from '@mycel/api';
import { testTenant } from '@mycel/db/testing';
import { asOwner, tenantId, withInvoker } from './lib/invoker';
import { campaignCardFixture } from './lib/blocks/campaigns';
import { exerciseCardText, exerciseCompactCardColumns } from './lib/campaigns/card';
import { exerciseCampaignActionColours } from './lib/campaigns/action-colours';
import { exerciseCompactLabels } from './lib/campaigns/labels';
import { exerciseCampaignLanding, headingOutlineProblems } from './lib/campaigns/landing';
import { exercisePaywallMessage } from './lib/paywall/message';
import { exercisePaywallSettings } from './lib/paywall/settings';
import { exerciseRestrictedArticle } from './lib/published/restricted';
import { exerciseReadingSupport } from './lib/access/reading-support';
import { exerciseClosedSite } from './lib/access/closed-site';
import { exerciseSecondStep } from './lib/access/second-step';
import { exerciseTeamBar } from './lib/access/team-bar';
import { exerciseDonation } from './lib/forms/donation';
import { exerciseRecurring } from './lib/forms/recurring';
import { exerciseOwnGifts } from './lib/forms/own-gifts';
import { exerciseMembership, exerciseUnpaidMembership } from './lib/forms/membership';
import { exerciseMollieConnection } from './lib/forms/mollie';
import { exerciseFormSplit } from './lib/forms/split';
import { exerciseFundraiser } from './lib/forms/fundraiser';
import { exerciseFollowByMail } from './lib/mail/follow';
import { exerciseFollowPodcast } from './lib/mail/follow-podcast';
import { exerciseMailImages } from './lib/mail/images';
import { exerciseSendingDomain } from './lib/mail/sending-domain';
import { exerciseWelcomeMails } from './lib/mail/welcome';
import { exerciseLaunchChecklist } from './lib/launch/checklist';

/**
 * A form page ships proof of work, plus conditional display only when its definition needs it.
 * Both are exact self-hosted modules: nothing inline, nothing from elsewhere.
 */
async function expectFormScripts(page: Page) {
  const scripts = await page
    .locator('script')
    .evaluateAll((all: HTMLScriptElement[]) =>
      all.map((s) => ({ src: s.getAttribute('src'), type: s.getAttribute('type'), inline: s.text }))
    );
  // In document order: the floating pairs in <head>, then the form's modules, then the header's.
  const expected = [
    { src: TRANSITIONS_SCRIPT, type: 'module', inline: '' },
    { src: '/_form/proof.js', type: 'module', inline: '' },
  ];
  if (await page.locator('form[data-conditions]').count())
    expected.push({ src: '/_form/conditions.js', type: 'module', inline: '' });
  expected.push({ src: NAVIGATION_SCRIPT, type: 'module', inline: '' });
  expect(scripts).toEqual(expected);
}

// Playwright derives Accept-Language from `locale`; the random client address gives each run a
// fresh per-IP rate-limit bucket (see ADDRESS_HEADER in playwright.config.ts).
test.use({
  locale: 'nl-NL',
  extraHTTPHeaders: {
    'x-forwarded-proto': 'http',
    'x-forwarded-for': `198.51.100.${Math.floor(Math.random() * 250) + 1}`,
  },
});

test('signup page renders from blocks without JavaScript and passes axe', async ({
  page,
  request,
}) => {
  const response = await page.goto('/probe/signup');
  expect(response?.status()).toBe(200);
  await expect(page.locator('html')).toHaveAttribute('lang', 'nl');
  await expect(page.getByRole('heading', { level: 1, name: 'Blijf op de hoogte' })).toBeVisible();
  await expect(
    page.getByRole('heading', { level: 2, name: 'Meld je aan voor de nieuwsbrief' })
  ).toBeVisible();
  await expectFormScripts(page);
  // The seed keeps the footer credit on (ADR 015 rule 5): a plain link, nothing else.
  await expect(
    page.getByRole('contentinfo').getByRole('link', { name: 'Draait op Dreamkit CMS' })
  ).toHaveAttribute('href', 'https://dreamkit.eu');
  await expectNoAxeViolations(page);
  await exerciseFormSplit(page, request);
});

test.describe('an English visitor of a page published in Dutch only', () => {
  test.use({ locale: 'en-GB' });

  test('gets the Dutch publication and never the English draft', async ({ page, request }) => {
    const response = await page.goto('/probe/draft-check');
    expect(response?.status()).toBe(200);
    await expect(page.locator('html')).toHaveAttribute('lang', 'nl');
    const html = await page.content();
    expect(html).toContain('Alleen Nederlands live');
    expect(html).not.toContain('EN-DRAFT');
    // The English path of an unpublished locale is a 404, never a fallback (TODO #8c2).
    const english = await request.get('/probe/en/draft-check');
    expect(english.status()).toBe(404);
    expect(await english.text()).not.toContain('EN-DRAFT');
  });
});

/** The console mailer spools each message as JSON (scripts/e2e/e2e.mjs sets MAIL_SPOOL_DIR). */
async function waitForMail(to: string): Promise<{ text: string }> {
  const dir = process.env['MAIL_SPOOL_DIR'];
  if (!dir) throw new Error('MAIL_SPOOL_DIR is not set; run through scripts/e2e/e2e.mjs');
  await expect
    .poll(
      () =>
        readdirSync(dir).some(
          (f) => JSON.parse(readFileSync(join(dir, f), 'utf8')).to.email === to
        ),
      { timeout: 15_000, message: `confirmation mail to ${to}` }
    )
    .toBe(true);
  const file = readdirSync(dir).find(
    (f) => JSON.parse(readFileSync(join(dir, f), 'utf8')).to.email === to
  )!;
  return JSON.parse(readFileSync(join(dir, file), 'utf8'));
}

/** `supporter.get` over the HTTP API (scripts/e2e/e2e.mjs starts it with a key for tenant probe). */
async function supporter(
  request: APIRequestContext,
  email: string
): Promise<{ lists: string[]; pendingLists: string[] } | null> {
  const res = await postUseCase(request, 'supporter.get', { email });
  if (res.status() === 404) return null;
  expect(res.ok()).toBe(true);
  return res.json();
}

/** The confirmation link in the mail to `to`: the site's canonical address (ADR 014 rule 6). */
async function linkFor(request: APIRequestContext, to: string): Promise<string> {
  const mail = await waitForMail(to);
  await expect
    .poll(() => supporter(request, to), { timeout: 15_000 })
    .toMatchObject({ lists: [], pendingLists: ['newsletter'] });
  return /https?:\/\/\S+\/confirm\?token=\S+/.exec(mail.text)![0];
}

test('a form post keeps its locale on the way to a no-store thank-you page', async ({
  page,
  request,
  baseURL,
}) => {
  await page.goto('/probe/en/signup');
  const formId = await page.locator('input[name="formId"]').inputValue();
  const started = await page.locator('input[name="_started"]').inputValue();
  // A tripped honeypot gets the person's redirect (bots learn nothing), without the timing wait.
  const post = await request.post('/probe/en/signup', {
    headers: {
      origin: baseURL!,
      accept: 'text/html',
      'content-type': 'application/x-www-form-urlencoded',
      // The client address (ADDRESS_HEADER in playwright.config.ts), a fresh rate-limit bucket.
      'x-forwarded-for': `198.51.100.${Math.floor(Math.random() * 250) + 1}`,
    },
    data: new URLSearchParams({
      formId,
      _started: started,
      email: 'bot@example.org',
      website: 'x',
    }).toString(),
    maxRedirects: 0,
  });
  expect(post.status()).toBe(303);
  const destination = `/probe/en/_forms/${formId}/thanks`;
  expect(post.headers()['location']).toBe(destination + '?back=%2Fen%2Fsignup');
  const thanks = await request.get(destination);
  expect(thanks.status()).toBe(200);
  expect(thanks.headers()['cache-control']).toBe('no-store');
  expect(thanks.headers()['x-robots-tag']).toBe('noindex');
  expect(await thanks.text()).toContain('Check your inbox');
  expect((await request.get('/probe/en/signup/thanks')).url()).toContain(destination);
});

async function signInReader(page: Page, address: string) {
  await page.getByLabel('E-mailadres').fill(address);
  await pastSigninFillTime();
  await page.getByRole('button', { name: 'Stuur mij een inloglink' }).click();
  const mail = await waitForMail(address);
  await page.goto(/https?:\/\/\S+\/reader\/signin\?token=\S+/.exec(mail.text)![0]);
  await page.getByRole('button', { name: 'Inloggen' }).click();
}

test('ordinary confirmations follow the submitted form and its live placements', async ({
  page,
  baseURL,
}) => {
  await exerciseFormConfirmation(page, baseURL!, (address) => signInReader(page, address));
});

test('signup with double opt-in: too-fast post, thank-you page, confirmation page, one deliberate post', async ({
  page,
  request,
}) => {
  const email = `e2e-${Date.now()}@example.org`;
  await page.goto('/probe/signup');
  await page.getByLabel('E-mailadres').fill(email);
  await page.getByLabel(/nieuwsbrief ontvangen/).check();
  await page.getByRole('button', { name: 'Aanmelden' }).click();

  await expect(page).toHaveTitle(/^Fout: /);
  await expect(page.getByRole('alert')).toContainText('Dat ging erg snel');
  await expect(page.getByLabel('E-mailadres')).toHaveValue(email);
  await expectNoAxeViolations(page);

  // The re-rendered form carries a fresh timing token; wait past the minimum fill time.
  await pastMinimumFillTime(page);
  await page.getByLabel(/nieuwsbrief ontvangen/).check();
  await page.getByRole('button', { name: 'Aanmelden' }).click();

  await expect(page).toHaveURL(/\/probe\/_forms\/[\da-f-]+\/thanks\?back=%2Fsignup$/);
  await expect(page.getByText('Bedankt! Check je mailbox')).toBeVisible();
  await expectNoAxeViolations(page);

  // The worker ingests the signup (pending, ADR 010 rule 5) and sends the confirmation mail. The
  // link is on the site's platform hostname probe.localhost, which Chromium resolves to loopback.
  const link = await linkFor(request, email);
  expect(link.startsWith('http://probe.localhost:4173/confirm?token=')).toBe(true);
  const token = new URL(link).searchParams.get('token')!;

  // (a) A link scanner or preview fetch reads the page and confirms nothing. The route's
  // referrer policy wins over the public default (`strict-origin`, not `no-referrer`, which
  // would make the button's post `Origin: null`), and nothing is stored on the way.
  const scanned = await request.get(link);
  expect(scanned.status()).toBe(200);
  expect(scanned.headers()['cache-control']).toBe('no-store');
  expect(scanned.headers()['referrer-policy']).toBe('strict-origin');
  expect(scanned.headers()['vary']).toContain('accept-language');
  expect((await request.head(link)).status()).toBe(200);

  // (d) A post from another origin is refused before the action runs.
  const forged = await request.post('http://probe.localhost:4173/confirm', {
    headers: {
      origin: 'https://evil.example',
      'content-type': 'application/x-www-form-urlencoded',
    },
    data: `token=${encodeURIComponent(token)}`,
    maxRedirects: 0,
  });
  expect(forged.status()).toBe(403);
  expect(await supporter(request, email)).toMatchObject({
    lists: [],
    pendingLists: ['newsletter'],
  });

  // (b) The person opens the link and presses the one button: a 303 to a tokenless outcome.
  await page.goto(link);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Bevestig je inschrijving' })
  ).toBeVisible();
  await expectNoAxeViolations(page);
  await page.getByRole('button', { name: 'Bevestig mijn inschrijving' }).click();
  await expect(page).toHaveURL(
    /^http:\/\/probe\.localhost:4173\/confirm\/confirmed\?locale=nl&list=newsletter$/
  );
  await expect(page.getByRole('heading', { level: 1, name: 'Je bent aangemeld' })).toBeVisible();
  await expectNoAxeViolations(page);
  const outcome = await request.get(page.url());
  expect(outcome.headers()['cache-control']).toBe('no-store');
  expect(outcome.headers()['referrer-policy']).toBe('strict-origin');

  // (c) The link once more: it says so, without a button and without doing it again.
  await page.goto(link);
  await expect(page.getByRole('heading', { level: 1, name: 'Al bevestigd' })).toBeVisible();
  await expect(page.getByRole('button')).toHaveCount(0);
  await expectNoAxeViolations(page);

  await expect
    .poll(() => supporter(request, email), { timeout: 15_000 })
    .toMatchObject({
      lists: ['newsletter'],
      pendingLists: [],
    });
});

test('an English signup is confirmed in English, with every script blocked', async ({
  page,
  request,
}) => {
  // (g) Nothing on the flow needs JavaScript: block every script the browser would load.
  await page.route('**/*.js', (route) => route.abort());
  const email = `e2e-en-${Date.now()}@example.org`;
  await page.goto('/probe/en/signup');
  await expectNoAxeViolations(page);
  await pastMinimumFillTime(page);
  await page.getByLabel('E-mail address').fill(email);
  await page.getByLabel(/send me the newsletter/).check();
  // (D2 b) Without the proof script the post carries an empty `_proof` and still goes through,
  // on the stricter `unproven` route.
  const posted = page.waitForRequest((r) => r.method() === 'POST');
  await page.getByRole('button', { name: 'Sign up' }).click();
  expect(new URLSearchParams((await posted).postData() ?? '').get('_proof')).toBe('');
  await expect(page).toHaveURL(/\/probe\/en\/_forms\/[\da-f-]+\/thanks\?back=%2Fen%2Fsignup$/);

  const destination = page.url();
  const extraPosts: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST') extraPosts.push(request.url());
  });
  await page.reload();
  await page.goBack();
  await expect(page).toHaveURL(/\/probe\/en\/signup$/);
  await page.goForward();
  await expect(page).toHaveURL(destination);
  expect(extraPosts).toEqual([]);

  // (e) The page speaks the language of the signup, whatever the browser asks for.
  await page.goto(await linkFor(request, email));
  expect(mailsTo(email)).toBe(1);
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Confirm your subscription' })
  ).toBeVisible();
  await page.getByRole('button', { name: 'Confirm my subscription' }).click();
  await expect(page).toHaveURL(/\/confirm\/confirmed\?locale=en&list=newsletter$/);
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByRole('heading', { level: 1, name: 'You are subscribed' })).toBeVisible();
  await expect
    .poll(() => supporter(request, email), { timeout: 15_000 })
    .toMatchObject({ lists: ['newsletter'], pendingLists: [] });
});

// ADR 033: a petition from the campaigns screen to a counted, confirmed signature, with
// participation separate from publication and the server deciding at submit time (rule 3).
test('a petition: start, publish, open, sign and confirm, count one, close, stale tabs refuse', async ({
  page,
}) => {
  await login(page, '/admin/probe/campaigns');
  await page.getByRole('link', { name: 'Nieuwe campagne' }).first().click();
  const project = test.info().project.name;
  const slug = `petitie-${project}-${Date.now()}`;
  await page.getByLabel('Titel (nl)').fill(`Red het park ${slug}`);
  await page.getByLabel('Titel (en)').fill('Save the test park');
  await page.getByLabel('Slug').fill(slug);
  await page.getByLabel('Doel').fill('500');
  await page.getByRole('button', { name: 'Campagne starten' }).click();
  await expect(page).toHaveURL(/\/admin\/probe\/content\/[0-9a-f-]+\?campaign=created#campaign$/);
  const itemId = /content\/([0-9a-f-]+)/.exec(page.url())![1]!;
  const panel = page.locator('#campaign');
  await expect(panel.getByRole('heading', { name: 'Petitie' })).toBeVisible();
  await expect(panel.getByText('Campagne gestart.')).toBeVisible();
  await expect(panel.getByText('0 van 500')).toBeVisible();

  // The preview of the draft page keeps the form, which does not post there, in the campaign
  // layout's action column (ADR 038 rule 6), and says that the site does not show it yet: an
  // editor checks a form without opening participation (rule 2).
  await page.goto(`/admin/probe/preview/item/${itemId}?locale=nl`);
  await expect(
    page
      .locator('.campaign-action')
      .getByText('Alleen in dit voorbeeld: de deelname is nog niet geopend')
  ).toBeVisible();
  await expect(page.getByLabel('E-mailadres')).toBeDisabled();
  await page.goto(`/admin/probe/content/${itemId}`);

  // Publishing the page opens nothing (rule 2): the page offers no form until participation opens.
  const editor = systemPrincipal(await tenantId(), 'e2e-campaign');
  await withInvoker(async (invoker) => {
    const { item } = await invoker.run(useCases.getItem, editor, { itemId });
    await invoker.run(useCases.publishItem, editor, {
      itemId,
      revisionId: item.latestRevisionId,
      locale: 'nl',
    });
  });
  const visitor = await page.context().newPage();
  const sign = async (email: string) => {
    await pastMinimumFillTime(visitor);
    await visitor.getByLabel('E-mailadres').fill(email);
    await visitor.getByRole('button', { name: 'Teken de petitie' }).click();
  };
  await visitor.goto(`/probe/${slug}`);
  await expect(visitor.getByText('Meedoen kan nog niet.')).toBeVisible();
  await expect(visitor.getByRole('button', { name: 'Teken de petitie' })).toHaveCount(0);

  await page.goto(`/admin/probe/content/${itemId}`);
  await panel.getByRole('button', { name: 'Deelname openen' }).click();
  await expect(panel.getByText('Deelname is open.')).toBeVisible();
  if (isA11y()) {
    await expectNoAxeViolations(page, { label: 'campaign panel' });
    await page.setViewportSize(NARROW);
    for (const size of ['100%', '200%']) {
      await setTextSize(page, size);
      await layoutGate(page, `campaign panel at ${size}`, '#campaign');
    }
    await setTextSize(page, '16px');
  }

  // MY-259: the dashboard's Sign-ups widget counts campaign participations of the last 30 days.
  const participations = async () => {
    await page.goto('/admin/probe');
    const total = page
      .getByRole('region', { name: 'Inschrijvingen' })
      .getByRole('definition')
      .filter({ hasText: /in de 30 dagen ervoor/ })
      .nth(1)
      .locator('.total');
    return (await total.count()) ? Number((await total.textContent())!.replace(/\D/g, '')) : 0;
  };
  const participationsBefore = await participations();

  // Signed without consent and without JavaScript in the no-js project: the thanks and the
  // confirmation speak of taking part, never of a subscription (B2 review R1).
  const email = `e2e-petition-${Date.now()}@example.org`;
  // The closed page was cacheable for a minute (ADR 033 rule 6: a display delay); revalidate.
  await visitor.goto(`/probe/${slug}`);
  await visitor.reload();
  await sign(email);
  // The thanks belong to the landing page (ADR 038 rule 8): its layout, its title, a way back.
  await expect(visitor).toHaveURL(new RegExp(`/probe/${slug}/thanks$`));
  await expectCampaignThanks(visitor, `Red het park ${slug}`, `/probe/${slug}`);
  const link = /https?:\/\/\S+\/confirm\?token=\S+/.exec((await waitForMail(email)).text)![0];
  await visitor.goto(link);
  await expect(
    visitor.getByRole('heading', { level: 1, name: 'Bevestig je deelname' })
  ).toBeVisible();
  await visitor.getByRole('button', { name: 'Bevestig mijn deelname' }).click();
  await expect(visitor).toHaveURL(/\/confirm\/confirmed\?locale=nl&purpose=participation$/);
  await expect(
    visitor.getByRole('heading', { level: 1, name: 'Deelname bevestigd' })
  ).toBeVisible();

  await expect.poll(participations, { timeout: 15_000 }).toBeGreaterThan(participationsBefore);
  if (isA11y()) await expectNoAxeViolations(page, { label: 'dashboard with sign-ups' });

  // The worker records the confirmed signature; the panel counts it.
  await expect(async () => {
    await page.goto(`/admin/probe/content/${itemId}`);
    await expect(panel.getByText('1 van 500')).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 15_000 });

  // A growing goal (MY-288): milestones 1 and 100, and 98 from before the site (PR B) make 99,
  // past 95 % of 100, so the goal now is the final 500; without them the one signature shows 100.
  await panel.getByLabel('Tussendoelen').fill('1, 100');
  await panel.getByLabel('Beginstand').fill('98');
  await panel.getByRole('button', { name: 'Campagne opslaan' }).click();
  await expect(panel.getByText('99 van 500')).toBeVisible();
  await expect(panel.getByLabel('Tussendoelen')).toHaveValue('1, 100');
  const shown = panel.locator('dt', { hasText: 'Doel op de site nu' }).locator('+ dd');
  await expect(shown).toHaveText('500');
  await visitor.goto(`/probe/${slug}`);
  const bar = visitor.locator('.campaign-count progress');
  await expect(bar).toHaveAttribute('value', '99');
  await expect(bar).toHaveAttribute('max', '500');
  await panel.getByLabel('Beginstand').fill('');
  await panel.getByRole('button', { name: 'Campagne opslaan' }).click();
  await expect(panel.getByText('1 van 500')).toBeVisible();
  await expect(shown).toHaveText('100');

  // Two tabs from before the close: the public form and the panel on the old base.
  await visitor.goto(`/probe/${slug}`);
  const stale = await page.context().newPage();
  await stale.goto(`/admin/probe/content/${itemId}`);
  await panel.getByRole('button', { name: 'Deelname sluiten' }).click();
  await expect(panel.getByText('Deelname is gesloten.')).toBeVisible();
  // The server refuses (rule 3); the page it answers with shows the closed campaign, no form.
  await sign(`e2e-late-${Date.now()}@example.org`);
  await expect(
    visitor.getByText('Meedoen kan niet meer: deze campagne is gesloten.')
  ).toBeVisible();
  await expect(visitor.getByRole('button', { name: 'Teken de petitie' })).toHaveCount(0);
  await stale.locator('#campaign').getByRole('button', { name: 'Campagne opslaan' }).click();
  await expect(stale).toHaveURL(/\?campaign=conflict#campaign$/);
  await expect(
    stale.getByText('Iemand anders heeft deze campagne intussen gewijzigd.')
  ).toBeVisible();

  // The list under Content shows it, published, closed, with its count.
  await page.goto('/admin/probe/campaigns');
  const row = page.getByRole('row', { name: new RegExp(`Red het park ${slug}`) });
  await expect(row).toContainText('Gesloten');
  await expect(row).toContainText('Gepubliceerd (nl)');
  await expect(row).toContainText('1 van 500');
});

// ADR 038 (MY-267 PR 2): a bound landing page renders in the campaign layout, header image first,
// the action area beside the text when wide and under the intro when narrow, one outline.
test('a campaign landing page: header image, intro, action and body in one outline', async ({
  page,
}) => {
  await exerciseCampaignLanding(page, ['/probe/campagne', '/probe/en/campagne']);
});

test('campaign action colours paint both public representations', async ({ page }) => {
  await exerciseCampaignActionColours(page, `${test.info().project.name}-${Date.now()}`);
});

// MY-341: labels above the field in every form block; inside it only in a campaign's action area.
test('labels stand inside a field only in a campaign action, and only where they fit', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await exerciseCompactLabels(page, `${test.info().project.name}-${Date.now()}`);
});

// ADR 038 rule 8: a campaign's thank-you view is its landing page's, in the campaign layout: the
// title as the one h1, the form's thanks, the count, share links as plain links (no script of a
// third party) and a link back to where the visitor signed.
async function expectCampaignThanks(page: Page, title: string, back: string) {
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
  await expect(page.locator('.campaign-intro .lead')).toContainText('bevestig je handtekening');
  await expect(page.locator('.campaign-action progress')).toHaveCount(1);
  await expect(page.locator('main form[method="post"]')).toHaveCount(0);
  const share = page.getByRole('region', { name: 'Deel de campagne' });
  await expect(share.getByRole('link', { name: 'WhatsApp' })).toHaveAttribute(
    'href',
    /^https:\/\/wa\.me\/\?text=/
  );
  await expect(share.getByRole('link', { name: 'E-mail' })).toHaveAttribute('href', /^mailto:\?/);
  await expect(share.getByRole('link', { name: 'Bluesky' })).toBeVisible();
  expect(await headingOutlineProblems(page)).toEqual([]);
  if (isA11y()) await expectNoAxeViolations(page, { label: 'campaign thanks' });
  await page.getByRole('link', { name: 'Terug naar de pagina' }).click();
  await expect(page).toHaveURL(new RegExp(`${back}$`));
}

// ADR 033 rule 4 (the campaign card): a card is a live reference. It shows the campaign as its landing page
// and participation are when the host is read, on a page and an article, twice on one page, on a
// host published by its schedule; it shows nothing for a draft, archived or untranslated campaign;
// a full card carries the form only while participation is open, once per page.
test('a campaign card: live on page, article and scheduled page; nothing when unavailable', async ({
  page,
}) => {
  const stamp = `${test.info().project.name}-${Date.now()}`;
  const { campaignAction, publishOnSchedule } = await campaignCardFixture(stamp);
  const host = `/probe/gast-${stamp}`;
  const cards = page.locator('.campaign-card');

  // Not open yet: two cards for the one campaign, none for the draft or archived one, no form.
  let response = await page.goto(host);
  await expect(cards).toHaveCount(2);
  await expect(cards.first()).toContainText('Petitie · nog niet open');
  await expect(cards.first()).toContainText(`Kaart kaart-${stamp}`);
  // The full card links its title; the compact one has its button (ADR 038 rule 5).
  await expect(page.getByRole('link', { name: 'Bekijk de campagne' })).toHaveCount(1);
  await expect(cards.first().getByRole('link', { name: `Kaart kaart-${stamp}` })).toBeVisible();
  await exerciseCardText(page, cards.first());
  await exerciseCompactCardColumns(cards.nth(1));
  await expect(page.getByRole('button', { name: 'Teken de petitie' })).toHaveCount(0);
  expect(response?.headers()['etag']).toBeTruthy();
  // Published in Dutch only: the English host shows no card for it.
  await page.goto(`/probe/en/gast-${stamp}`);
  await expect(cards).toHaveCount(0);

  // Open: the full card carries the form, the compact one invites; the page is a form page.
  await campaignAction('openCampaign');
  // The page before was cacheable for a minute (rule 6: a display delay); revalidate it.
  await page.goto(host);
  response = await page.reload();
  await expect(cards.first().getByRole('button', { name: 'Teken de petitie' })).toBeVisible();
  await expect(cards.nth(1).getByRole('link', { name: 'Teken de petitie' })).toBeVisible();
  await expect(page.locator('form.signup')).toHaveCount(1);
  expect(response?.headers()['cache-control']).toContain('no-store');
  expect(response?.headers()['etag']).toBeUndefined();
  if (isA11y()) {
    await expectNoAxeViolations(page, { label: 'campaign cards' });
    for (const width of [320, 768, 1440])
      for (const size of TEXT_SIZES) {
        await page.setViewportSize({ width, height: 900 });
        await setTextSize(page, size === '100%' ? '16px' : size);
        const path = test.info().outputPath(`campaign-card-${width}-${size}.png`);
        await page.screenshot({ path, fullPage: true });
        await test.info().attach(`cards ${width}px ${size}`, { path, contentType: 'image/png' });
        await layoutGate(page, `campaign cards at ${width}px ${size}`, 'main');
      }
    await setTextSize(page, '16px');
  }
  // Signed from the card on the host: the landing page's thank-you view, back to the host
  // (ADR 038 rule 8).
  await pastMinimumFillTime(page);
  await cards.first().getByLabel('E-mailadres').fill(`e2e-card-${stamp}@example.org`);
  await cards.first().getByRole('button', { name: 'Teken de petitie' }).click();
  await expect(page).toHaveURL(new RegExp(`/probe/kaart-${stamp}/thanks\\?back=%2Fgast-${stamp}$`));
  await expectCampaignThanks(page, `Kaart kaart-${stamp}`, host);

  await page.goto(`/probe/articles/gast-artikel-${stamp}`);
  await expect(cards).toHaveCount(1);
  await expect(cards.locator('.campaign-kind')).toHaveText('Petitie');

  // A tab on the host opened while the card had its form, posted after closing: the server
  // refuses (rule 3), and the page says so although the card no longer has a form to say it in.
  const stale = await page.context().newPage();
  await stale.goto(host);
  await pastMinimumFillTime(stale);
  await stale
    .locator('.campaign-card')
    .first()
    .getByLabel('E-mailadres')
    .fill(`e2e-card-late-${stamp}@example.org`);

  // The scheduled host publishes the revision it pinned, and the card still shows the campaign
  // as it is then: closed, under the landing page's newer title.
  await campaignAction('closeCampaign');
  await stale
    .locator('.campaign-card')
    .first()
    .getByRole('button', { name: 'Teken de petitie' })
    .click();
  await expect(
    stale.getByRole('alert').getByText('Deze campagne neemt op dit moment geen deelname aan.')
  ).toBeVisible();
  await expect(stale.getByRole('button', { name: 'Teken de petitie' })).toHaveCount(0);
  await expect(stale.locator('.campaign-card').first()).toContainText('Petitie · gesloten');
  await stale.close();
  await publishOnSchedule(`Gesloten ${stamp}`);
  await page.goto(`/probe/gast-gepland-${stamp}`);
  await expect(cards).toContainText('Petitie · gesloten');
  await expect(cards).toContainText(`Gesloten ${stamp}`);
  await page.goto(host);
  await expect(page.getByRole('button', { name: 'Teken de petitie' })).toHaveCount(0);
  await page.goto(`/probe/kaart-${stamp}`);
  await expect(page.getByText('Meedoen kan niet meer: deze campagne is gesloten.')).toBeVisible();
});

// ADR 033 rule 9: a campaign's landing page leaves only after the campaign is archived. Deleting
// it from the list under Content is refused, and the sentence says why: not the sentence about
// linking items, whose count and titles this refusal does not carry.
test('a landing page is refused the trash with its own reason while its campaign runs', async ({
  page,
}) => {
  const slug = `landing-${test.info().project.name}-${Date.now()}`;
  const editor = systemPrincipal(await tenantId(), 'e2e-campaign-landing');
  const campaign = await withInvoker((invoker) =>
    invoker.run(useCases.composeCampaign, editor, {
      kind: 'petition',
      title: { nl: `Landing ${slug}` },
      defaultLocale: 'nl',
      locales: ['nl'],
      slug,
      goal: { target: 100, milestones: [] },
    })
  );
  // Wide enough for a row's buttons beside the column of boxes (row-actions.css).
  await page.setViewportSize({ width: 1600, height: 900 });
  await login(page, `/admin/probe/content?type=page&q=${slug}`);
  const row = page.locator(`[id="item-${campaign.landingItemId}"]`);
  await row.hover();
  const actions = row.locator('.ui-row-actions.inline');
  await actions.locator('summary', { hasText: 'Verwijderen' }).click();
  await actions.getByRole('button', { name: /^Ja, naar de prullenbak/ }).click();

  await expect(
    page.getByText(
      'Dit is de landingspagina van een campagne. Die kan pas naar de prullenbak als de campagne is gearchiveerd.'
    )
  ).toBeVisible();
  await expect(page.locator('main')).not.toContainText('{count}');
  await expect(page.locator('main')).not.toContainText('{titles}');
  await expect(page.locator('main')).not.toContainText('andere items ernaar linken');
  expect(page.url()).not.toContain('done=deleted');
  await expect(page.locator(`[id="item-${campaign.landingItemId}"]`)).toBeVisible();
  if (isA11y()) await expectNoAxeViolations(page, { label: 'landing page delete refused' });
});

test('an article shows its newsletter: the e-mail preview per language, without JavaScript', async ({
  page,
  request,
}) => {
  const slug = `nieuwsbrief-${test.info().project.name}-${Date.now()}`;
  const editor = systemPrincipal(await tenantId(), 'e2e-email-preview');
  const text = (t: string) => ({
    type: 'doc' as const,
    content: [{ type: 'paragraph', content: [{ type: 'text', text: t }] }],
  });
  const { item } = await withInvoker((invoker) =>
    invoker.run(useCases.createItem, editor, {
      slug,
      document: {
        type: 'article',
        defaultLocale: 'nl',
        locales: ['nl', 'en'],
        title: { nl: 'Buurtbatterij komt er', en: 'The battery is coming' },
        lead: { nl: 'Veertig daken doen mee.', en: 'Forty roofs take part.' },
        delivery: {
          web: true,
          email: {
            listId: 'nieuwsbrief',
            subject: { nl: 'Nieuws uit de wijk', en: 'News from the area' },
          },
        },
        blocks: [
          {
            type: 'rich-text',
            version: 1,
            props: { content: { nl: text('Eerste alinea.'), en: text('First paragraph.') } },
          },
          {
            type: 'video-embed',
            version: DEFS['video-embed'].version,
            props: {
              provider: 'youtube',
              videoId: 'dQw4w9WgXcQ',
              title: { nl: 'De opening', en: 'The opening' },
            },
          },
        ],
      },
    })
  );
  await login(page, `/admin/probe/content/${item.id}`);
  await page.getByRole('link', { name: 'E-mail bekijken' }).click();
  await expect(page).toHaveURL(new RegExp(`/content/${item.id}/email$`));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Voorbeeld e-mail: Buurtbatterij komt er'
  );
  await expect(page.locator('main .ui-meta dd')).toHaveText('Nieuws uit de wijk');
  const mail = page.frameLocator('iframe');
  await expect(mail.getByRole('heading', { level: 1 })).toHaveText('Buurtbatterij komt er');
  await expect(mail.getByRole('link', { name: /Bekijk de video: De opening/ })).toHaveAttribute(
    'href',
    /youtube\.com\/watch/
  );
  await expect(page.locator('main pre')).toContainText('Eerste alinea.');
  if (isA11y()) await expectNoAxeViolations(page, { label: 'e-mail preview nl' });

  await page.getByRole('link', { name: 'English' }).click();
  await expect(page.locator('main .ui-meta dd')).toHaveText('News from the area');
  await expect(
    mail.getByRole('link', { name: 'View this e-mail in your browser' })
  ).toHaveAttribute('href', new RegExp(`/en/articles/${slug}$`));
  await page.setViewportSize(NARROW);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  ).toBeLessThanOrEqual(0);

  // The frame's route: its own narrow policy, framed by the admin only, and nothing without a session.
  const frame = await page.locator('iframe').getAttribute('src');
  const own = await page.request.get(frame!);
  expect(own.status()).toBe(200);
  expect(own.headers()['content-security-policy']).toMatch(
    /default-src 'none'.*frame-ancestors 'self'/
  );
  const anonymous = await request.get(frame!);
  expect(anonymous.status()).toBe(403);
  expect(await anonymous.text()).not.toContain('Buurtbatterij');
});

/** The spooled mails whose subject is `subject`, as the console mailer wrote them. */
async function mailsWith(subject: string, count = 1) {
  const dir = process.env['MAIL_SPOOL_DIR']!;
  const read = () =>
    readdirSync(dir)
      .map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')))
      .filter((m) => m.subject === subject);
  await expect.poll(() => read().length, { timeout: 30_000, message: subject }).toBe(count);
  return read() as { to: { email: string }; headers?: Record<string, string> }[];
}

// ADR 010 and ADR 018 rule 4: list and subject are saved with the article, the published version is what goes
// out, a test goes to the operator only, sending names list, count and language first.
test('an article goes out as a newsletter from its edit screen: settings, test, confirm, send', async ({
  page,
  browser,
}) => {
  const stamp = `${test.info().project.name}-${Date.now()}`;
  const tenant = await tenantId();
  const site = systemPrincipal(tenant, 'e2e-newsletter');
  const title = `Pepernoten ${stamp}`;
  const reader = `e2e-edition-${stamp}@example.org`;
  const { item } = await withInvoker((invoker) =>
    invoker.run(useCases.createItem, site, {
      slug: `pepernoten-${stamp}`,
      document: {
        type: 'article',
        defaultLocale: 'nl',
        locales: ['nl'],
        title: { nl: title },
        blocks: [
          {
            type: 'rich-text',
            version: 1,
            props: {
              content: {
                nl: {
                  type: 'doc',
                  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Zout.' }] }],
                },
              },
            },
          },
        ],
      },
    })
  );
  await withInvoker((_, uow) =>
    uow.run(site, (ctx) =>
      ingest(
        ctx,
        SupporterEvent.parse({
          schema: 'wings.supporter-event.v1',
          id: `${reader}:newsletter`,
          type: 'newsletter.subscribed',
          email: reader,
          occurred_at: new Date(Date.now() - 60_000).toISOString(),
          source: 'e2e',
          source_site: 'urn:e2e',
          source_ref: `e2e:${reader}`,
          props: { list: 'newsletter', confirmed: true, locale: 'nl' },
        })
      )
    )
  );
  const edit = `/admin/probe/content/${item.id}`;
  await login(page, `${edit}?locale=nl`);
  const panel = page.locator('section.email-panel');
  await panel.getByLabel('Ook per mail versturen').check();
  await panel.getByLabel('Lijst').selectOption('newsletter');
  // The subject starts as the title.
  await expect(panel.getByLabel('Onderwerp van de e-mail')).toHaveValue(title);
  const subject = `Nieuws ${stamp}`;
  await panel.getByLabel('Onderwerp van de e-mail').fill(subject);
  await page.getByRole('button', { name: 'Opslaan', exact: true }).first().click();
  await expect(page).toHaveURL(/saved/);
  await expect(panel).toContainText('Publiceer het artikel eerst');
  await expect(panel.getByRole('link', { name: /^Versturen naar/ })).toHaveCount(0);

  await withInvoker(async (invoker) => {
    const { revision } = await invoker.run(useCases.getItem, site, { itemId: item.id });
    await invoker.run(useCases.publishItem, site, {
      itemId: item.id,
      revisionId: revision.id,
      locale: 'nl',
    });
  });
  await page.goto(`${edit}?locale=nl`);
  const sendLink = panel.getByRole('link', { name: /^Versturen naar \d+ inschrijvers?$/ });
  const n = Number(/\d+/.exec((await sendLink.textContent())!)![0]);
  expect(n).toBeGreaterThan(0);

  // A test, to the operator's own address only.
  await panel.getByRole('button', { name: 'Test naar mij sturen' }).click();
  await expect(panel.getByText('Er is een test onderweg naar je eigen adres.')).toBeVisible();
  const [test1] = await mailsWith(`[Test] ${subject}`);
  expect(test1!.to.email).toBe(ADMIN);

  // The confirmation names list, count and language; nothing goes out before the button.
  await panel.getByRole('link', { name: /^Versturen naar/ }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(`Per mail versturen: ${title}`);
  const facts = page.locator('main .ui-meta');
  await expect(facts).toContainText('newsletter');
  await expect(facts).toContainText(String(n));
  await expect(facts).toContainText('Nederlands');
  await expect(facts).toContainText(subject);
  if (isA11y()) await expectNoAxeViolations(page, { label: 'newsletter send page' });
  for (const size of TEXT_SIZES) {
    await page.setViewportSize(NARROW);
    await setTextSize(page, size);
    await layoutGate(page, `send page at 320px, ${size}`, 'main');
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  await setTextSize(page, '100%');
  await page.getByRole('button', { name: /^Versturen naar/ }).click();
  await expect(page).toHaveURL(new RegExp(`${edit}\\?newsletter=sent`));
  await expect(panel.getByText('De nieuwsbrief wordt verstuurd.')).toBeVisible();
  await expect(panel.locator('.email-sent li')).toHaveCount(1);
  await expect(panel.locator('.email-sent li')).toContainText(
    new RegExp(`naar ${n} inschrijvers?`)
  );
  const sent = await mailsWith(subject, n);
  const mine = sent.find((m) => m.to.email === reader)!;
  expect(mine.headers?.['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');

  // As it went out, also after the article changes.
  await panel.getByRole('link', { name: 'Bekijk zoals verstuurd' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(`Verstuurde e-mail: ${title}`);
  await expect(page.locator('main .ui-meta dd')).toHaveText(subject);
  await expect(page.frameLocator('iframe').getByRole('heading', { level: 1 })).toHaveText(title);

  // An English editor without mailing:send sees the settings and no way to send.
  const email = `e2e-newsletter-${stamp}@probe.test`;
  const member = await withInvoker((invoker) =>
    invoker.run(useCases.inviteMember, site, {
      email,
      capabilities: ['content:write', 'content:publish'],
    })
  );
  await asOwner((owner) =>
    owner
      .updateTable('operators')
      .set({ ui_locale: 'en' })
      .where('id', '=', member.operatorId)
      .execute()
  );
  const other = await browser.newContext({ locale: 'en-GB' });
  const english = await other.newPage();
  await login(english, `${edit}?locale=nl`, email);
  const theirs = english.locator('section.email-panel');
  await expect(theirs.getByLabel('Also send by email')).toBeChecked();
  await expect(theirs.getByLabel('Email subject')).toHaveValue(subject);
  await expect(theirs).toContainText('Sent on');
  await expect(theirs.getByRole('button', { name: 'Send test to me' })).toHaveCount(0);
  await expect(theirs.getByRole('link', { name: /^Send to/ })).toHaveCount(0);
  expect((await english.request.get(`${edit}/email/send`)).status()).toBe(403);
  if (isA11y()) await expectNoAxeViolations(english, { label: 'newsletter panel en' });
  await english.setViewportSize(NARROW);
  await layoutGate(english, 'edit screen at 320px', 'section.email-panel');
  await other.close();
});

// ADR 042: a chart in a newsletter is drawn in the preview and is one stored image in the mail.
test('a chart in a newsletter: the preview, the test mail and the address of its image', async ({
  page,
}, testInfo) => exerciseMailImages(page, testInfo.project.name));

test.describe('in English', () => {
  // A Dutch browser on the English path: the path decides, not Accept-Language.
  test.use({ locale: 'nl-NL' });

  test('the English path serves English (the path is the locale, TODO #8c2)', async ({ page }) => {
    await page.goto('/probe/en/signup');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.getByRole('heading', { level: 1, name: 'Stay informed' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sign up' })).toBeVisible();
    await expectNoAxeViolations(page);
  });
});

// MY-252: give, pay at the test provider, the outcome, the admin list and the donor's page.
test('a donation: an amount, the test provider, thanks or failure, Donations and the person', async ({
  page,
}, testInfo) => exerciseDonation(page, testInfo.project.name));

// MY-254 PR 2: give monthly, the first payment, Recurring, the giver's page and Stop.
test('an operator manages a monthly gift and the giver receives email', async ({
  page,
}, testInfo) => exerciseRecurring(page, testInfo.project.name));

// MY-254 PR 3: the giver asks for a link, changes the amount, pauses, resumes and stops.
test('a monthly gift managed by its giver: link, amount, pause, resume, stop', async ({
  page,
}, testInfo) => exerciseOwnGifts(page, testInfo.project.name));

// MY-254 PR 4: the prompt, the membership form, the sign-in link, reading, and cancelling.
test('a membership: prompt, join, sign-in link, read, cancel, and read through the grace', async ({
  page,
}, testInfo) => {
  await exerciseUnpaidMembership(page, testInfo.project.name);
  await exerciseMembership(page, testInfo.project.name);
  await exercisePaywallMessage(page, testInfo.project.name);
});

// ADR 050 rules 3, 8 and 11: the screen where a site chooses its paywall, and closing articles.
test('the paywall in the admin: each form, each refusal, and closing articles in bulk', async ({
  page,
  browser,
}, testInfo) => exercisePaywallSettings(page, browser, testInfo.project.name));

// MY-258 PR 2: Welcome mails in the admin: two steps, the confirmation to switch on, the test to me.
test('welcome mails: set two steps, confirm switching on, send the test to me', async ({
  page,
}, testInfo) => exerciseWelcomeMails(page, testInfo.project.name));

// MY-318 PR 2: follow a section by mail: switch it on, sign up on the section page, confirm, one
// announcement for a new article, nothing for its correction, the test to me.
test('follow a section by mail: switch on, sign up, confirm, one announcement, no second', async ({
  page,
}, testInfo) => exerciseFollowByMail(page, testInfo.project.name));

// The same for a podcast; an episode that also stands in a followed section is one mail.
test('follow a podcast by mail: switch on, sign up, confirm, one mail per episode', async ({
  page,
}, testInfo) => exerciseFollowPodcast(page, testInfo.project.name));

// ADR 010 rule 8: the sending domain: set up, the provider's records, checked and found, removed.
test('a sending domain for newsletters: set up, records, check, the own sender, remove', async ({
  page,
}, testInfo) => exerciseSendingDomain(page, testInfo.project.name));

// ADR 047: a closed site: the fixed page, the view pass, signing with it, confirming without it,
// the refusal without the host's right, opening and closing.
test.describe('a site that is not public', () => {
  test.use({ locale: flowLocale });
  test('a closed site: visitors get one page, the team views and signs, opening asks the right', async ({
    page,
    browser,
  }, testInfo) => {
    test.setTimeout(60_000);
    await exerciseClosedSite(page, browser, testInfo.project.name);
  });
});

// ADR 047 rule 11: the bar that takes a member from a page of an open site to its edit screen.
test.describe('the team on its own site', () => {
  test.use({ locale: flowLocale });
  test('a page opened from the admin leads back to its edit screen, and no visitor notices', async ({
    page,
    browser,
  }) => {
    test.setTimeout(60_000);
    await exerciseTeamBar(page, browser);
  });
});

// ADR 015 rule 10: a site whose host asks for a second login step refuses a session with one.
test.describe('a site that asks for a second login step', () => {
  test.use({ locale: flowLocale });
  test('one login step opens nothing, says why, and two steps return to the page', async ({
    page,
  }, testInfo) => {
    test.setTimeout(120_000);
    await exerciseSecondStep(page, testInfo.project.name);
  });
});

// MY-262 PR 2: the launch checklist: tick with a note, switch off and on, a colleague's save stands.
test('the launch checklist: tick a step with a note, switch it off and on, keep a later save', async ({
  page,
}, testInfo) => exerciseLaunchChecklist(page, testInfo.project.name));

// MY-252 PR 3: the site's Mollie key under Connections (lib/forms/mollie.ts).
test.describe('a Mollie key', () => {
  test.use({ viewport: NARROW, locale: 'nl-NL' });
  test('stored, live, hidden, and gone on disconnect', ({ page }) =>
    exerciseMollieConnection(page));
});

// ADR 033 rule 8: a fundraiser from the campaigns screen, a paid gift, and the money on card and list.
test('a fundraiser: start with a goal in euros, open, give, count the money on a card', async ({
  page,
}, testInfo) => exerciseFundraiser(page, testInfo.project.name));

test('an invalid confirmation link explains itself and passes axe', async ({ page, request }) => {
  await page.goto('/probe/confirm?token=forged');
  await expect(page.getByRole('heading', { level: 1, name: 'Deze link werkt niet' })).toBeVisible();
  await expect(page.getByRole('button')).toHaveCount(0);
  await expectNoAxeViolations(page);
  // A forged post lands on the tokenless invalid page; an unknown outcome is a 404.
  await page.goto('/probe/confirm/invalid');
  await expect(page.getByRole('heading', { level: 1, name: 'Deze link werkt niet' })).toBeVisible();
  expect((await request.get('/probe/confirm/whatever')).status()).toBe(404);
});

// ADR 010 rule 8, RFC 8058: the unsubscribe link of a newsletter. The subscriber is
// written through the supporter module, and the links are signed with the server's own secret,
// as the bulk send will sign them.
test('an unsubscribe link reads, one button unsubscribes, a provider one-click does, others are neutral', async ({
  page,
  request,
  baseURL,
}) => {
  const email = `e2e-unsub-${Date.now()}@example.org`;
  const tenant = await tenantId();
  await withInvoker((_, uow) =>
    uow.run(systemPrincipal(tenant, 'e2e'), async (ctx) => {
      for (const [n, list] of ['newsletter', 'events'].entries())
        await ingest(
          ctx,
          SupporterEvent.parse({
            schema: 'wings.supporter-event.v1',
            id: `${email}:${list}`,
            type: 'newsletter.subscribed',
            email,
            occurred_at: new Date(Date.now() - 60_000 + n).toISOString(),
            source: 'e2e',
            source_site: 'urn:e2e',
            source_ref: `e2e:${email}:${list}`,
            props: { list, confirmed: true },
          })
        );
    })
  );
  const lists = async () =>
    (
      (await (await postUseCase(request, 'supporter.get', { email })).json()) as { lists: string[] }
    ).lists.sort();
  const { id: supporterId } = await (await postUseCase(request, 'supporter.get', { email })).json();
  const link = (list: string, fields: { tenantId?: string; now?: Date } = {}) =>
    unsubscribeLink(
      {
        signer: new HmacSigner(process.env['SIGNING_SECRET']!),
        clock: { now: () => fields.now ?? new Date() },
        platform: { platformOrigin: baseURL!, siteUrlMode: 'hostnames' },
      },
      {
        tenant: { id: fields.tenantId ?? tenant, slug: 'probe' },
        primaryHostname: 'probe.localhost',
        supporterId,
        list,
        locale: 'nl',
      }
    );
  const news = await link('newsletter');
  expect(news.url.startsWith('http://probe.localhost:4173/unsubscribe?token=')).toBe(true);

  // (a) Opening the link, or the header's address, reads and changes nothing.
  const scanned = await request.get(news.url);
  expect(scanned.status()).toBe(200);
  expect(scanned.headers()['cache-control']).toBe('no-store');
  expect(scanned.headers()['referrer-policy']).toBe('strict-origin');
  const opened = await request.get(news.oneClickUrl, { maxRedirects: 0 });
  expect(opened.status()).toBe(303);
  expect(opened.headers()['location']).toBe(new URL(news.url).pathname + new URL(news.url).search);
  // The page's own form keeps the origin check: a post from elsewhere is refused.
  const forged = await request.post('http://probe.localhost:4173/unsubscribe', {
    headers: {
      origin: 'https://evil.example',
      'content-type': 'application/x-www-form-urlencoded',
    },
    data: `token=${encodeURIComponent(new URL(news.url).searchParams.get('token')!)}`,
    maxRedirects: 0,
  });
  expect(forged.status()).toBe(403);
  expect(await lists()).toEqual(['events', 'newsletter']);

  // (b) The person presses the one button, without JavaScript in the no-js project.
  await page.goto(news.url);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Afmelden voor de nieuwsbrief' })
  ).toBeVisible();
  await expectNoAxeViolations(page);
  await page.getByRole('button', { name: 'Afmelden' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Je bent afgemeld' })).toBeVisible();
  await expectNoAxeViolations(page);
  expect(await lists()).toEqual(['events']);
  // A second click is an outcome, not a second unsubscribe.
  await page.goto(news.url);
  await expect(page.getByRole('heading', { level: 1, name: 'Al afgemeld' })).toBeVisible();
  await expect(page.getByRole('button')).toHaveCount(0);

  // (c) A mail provider's RFC 8058 POST: no Origin of this site, the token in the address.
  const events = await link('events');
  const oneClick = (url: string, data = 'List-Unsubscribe=One-Click') =>
    request.post(url, {
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      data,
      maxRedirects: 0,
    });
  expect((await oneClick(events.oneClickUrl, 'token=x')).status()).toBe(400);
  expect(await lists()).toEqual(['events']);
  expect((await oneClick(events.oneClickUrl)).status()).toBe(204);
  expect(await lists()).toEqual([]);
  expect((await oneClick(events.oneClickUrl)).status()).toBe(204);

  // (d) Forged, expired and other-tenant tokens: one neutral page, and the provider gets a 400.
  const expired = await link('events', { now: new Date(Date.now() - UNSUBSCRIBE_TTL_MS - 60_000) });
  const foreign = await link('events', { tenantId: '01900000-0000-7000-8000-00000000bbbb' });
  for (const url of [
    'http://probe.localhost:4173/unsubscribe?token=forged',
    expired.url,
    foreign.url,
  ]) {
    await page.goto(url);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Deze link werkt niet' })
    ).toBeVisible();
    await expect(page.getByRole('main')).toContainText('De afmeldlink is ongeldig of verlopen.');
    await expect(page.getByRole('button')).toHaveCount(0);
  }
  await expectNoAxeViolations(page);
  expect((await oneClick(foreign.oneClickUrl)).status()).toBe(400);
});

// TODO #20c: the response headers and the CSP of a public page, the nonce mode on a page that
// does ship SvelteKit's inline bootstrap (the root placeholder, the one route with `csr` on),
// and the origin check on the public form. Each would fail if the boundary were taken away.
const STRICT_CSP = [
  "default-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "form-action 'self'",
  "base-uri 'none'",
  "object-src 'none'",
  "frame-ancestors 'self'",
  "require-trusted-types-for 'script'",
  'report-to default',
];

/** Navigates to `path` and collects the CSP violations Chromium reports on the console. */
async function gotoWatchingCsp(page: Page, path: string): Promise<[Response, string[]]> {
  const seen: string[] = [];
  const listen = (msg: { text(): string }) => {
    if (/Content Security Policy/i.test(msg.text())) seen.push(msg.text());
  };
  page.on('console', listen);
  const response = await page.goto(path);
  await page.waitForLoadState('networkidle');
  page.off('console', listen);
  return [response!, seen];
}

test('a public page has the security headers and a strict CSP, and only its own form script', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const digest = crypto.subtle.digest.bind(crypto.subtle);
    crypto.subtle.digest = (...args) => {
      performance.mark('first-digest');
      crypto.subtle.digest = digest;
      return digest(...args);
    };
  });
  const [response, violations] = await gotoWatchingCsp(page, '/probe/signup');
  const headers = response.headers();
  expect(headers['x-content-type-options']).toBe('nosniff');
  expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
  expect(headers['permissions-policy']).toBe(
    'camera=(), microphone=(), geolocation=(), payment=(), usb=()'
  );
  // Plain HTTP here (x-forwarded-proto), so no HSTS.
  expect(headers['strict-transport-security']).toBeUndefined();
  const csp = headers['content-security-policy']!;
  for (const directive of STRICT_CSP) expect(csp).toContain(directive);
  expect(csp).toMatch(/script-src 'self'(;|$)/);
  expect(csp).not.toMatch(/unsafe-inline|unsafe-eval/);
  await expectFormScripts(page);
  // A reader spends no CPU on an unused form. Entering the form solves its challenge under CSP.
  if (isA11y()) {
    expect(await page.evaluate(() => performance.getEntriesByName('first-digest').length)).toBe(0);
    await page.getByLabel('E-mailadres').focus();
    await expect(page.locator('input[name="_proof"]')).not.toHaveValue('', { timeout: 10_000 });
  }
  expect(await page.locator('[style]').count()).toBe(0);
  expect(violations).toEqual([]);
  await expectNoAxeViolations(page);
});

test('inline bootstrap runs on its per-response nonce, and only on that', async ({ page }) => {
  const nonceOf = (csp: string | undefined) => /'nonce-([^']+)'/.exec(csp ?? '')?.[1];
  const [first, violations] = await gotoWatchingCsp(page, '/');
  const nonce = nonceOf(first.headers()['content-security-policy']);
  expect(nonce).toBeTruthy();
  expect(first.headers()['content-security-policy']).not.toMatch(/unsafe-inline|unsafe-eval/);
  const inline = page.locator('script:not([src])');
  expect(await inline.count()).toBeGreaterThan(0);
  for (const script of await inline.all())
    expect(await script.evaluate((s) => (s as HTMLScriptElement).nonce)).toBe(nonce);
  // With JavaScript on (a11y project) the bootstrap actually executes under the policy.
  expect(violations).toEqual([]);

  const second = await page.request.get('/');
  const again = nonceOf(second.headers()['content-security-policy']);
  expect(again).toBeTruthy();
  expect(again).not.toBe(nonce);
});

test('a form post from another origin is refused, from its own origin it is not', async ({
  request,
  baseURL,
}) => {
  onlyNoJs();
  const post = (origin: string) =>
    request.post('/probe/signup', {
      headers: { origin, 'content-type': 'application/x-www-form-urlencoded' },
      data: 'email=x%40example.org',
      maxRedirects: 0,
    });
  expect((await post('https://evil.example')).status()).toBe(403);
  expect((await post(baseURL!)).status()).not.toBe(403);
});

// Brief form-intake (TODO #22D1 + #30A): what happens after a post, against the real stack.

/** The hidden fields of the first form in `html`. */
function formFields(html: string): { formId: string; started: string } {
  const value = (name: string) =>
    new RegExp(`name="${name}"[^>]*value="([^"]*)"`).exec(html)?.[1] ??
    new RegExp(`value="([^"]*)"[^>]*name="${name}"`).exec(html)![1]!;
  return { formId: value('formId'), started: value('_started') };
}

/** A native form post from this origin, from a client address of its own (a fresh IP bucket). */
function postForm(
  request: APIRequestContext,
  baseURL: string,
  fields: Record<string, string>,
  ip: string
) {
  return request.post('/probe/signup', {
    headers: {
      origin: baseURL,
      accept: 'text/html',
      'content-type': 'application/x-www-form-urlencoded',
      'x-forwarded-for': ip,
    },
    data: new URLSearchParams(fields).toString(),
    maxRedirects: 0,
  });
}

const freshIp = () => `203.0.113.${Math.floor(Math.random() * 250) + 1}`;

/** How many spooled mails went to `to`. */
function mailsTo(to: string): number {
  const dir = process.env['MAIL_SPOOL_DIR']!;
  return readdirSync(dir).filter(
    (f) => JSON.parse(readFileSync(join(dir, f), 'utf8')).to.email === to
  ).length;
}

test('a second signup of one address gets the same thank-you page and no second mail', async ({
  request,
  baseURL,
}) => {
  onlyNoJs();
  // (e) The bomb, through the real chain; how many and for how long is core's
  // (forms/service.test.ts, "sends one confirmation per address per form a day").
  const email = `e2e-bomb-${Date.now()}@example.org`;
  const { formId, started } = formFields(await (await request.get('/probe/signup')).text());
  await new Promise((r) => setTimeout(r, 3200));
  // A person right after, through the same worker: once their mail is there, a second would be.
  const person = `e2e-bomb-after-${Date.now()}@example.org`;
  for (const to of [email, email, person]) {
    const res = await postForm(
      request,
      baseURL!,
      { formId, _started: started, website: '', email: to, consent: 'on' },
      freshIp()
    );
    expect(res.status()).toBe(303);
    expect(res.headers()['location']).toMatch(
      /^\/probe\/_forms\/[\da-f-]+\/thanks\?back=%2Fsignup$/
    );
  }
  await waitForMail(person);
  expect(mailsTo(email)).toBe(1);
  expect(await supporter(request, email)).toMatchObject({ pendingLists: ['newsletter'] });
});

test('a form page is no-store without an ETag, and revalidation gives a fresh token', async ({
  request,
  baseURL,
}) => {
  onlyNoJs();
  // (f) #30A: no shared copy keeps an old timing token alive.
  const first = await request.get('/probe/signup');
  expect(first.headers()['cache-control']).toBe('no-store');
  expect(first.headers()['etag']).toBeUndefined();
  const head = await request.head('/probe/signup');
  expect(head.headers()['cache-control']).toBe('no-store');
  expect(head.headers()['etag']).toBeUndefined();

  await new Promise((r) => setTimeout(r, 1100));
  const second = await request.get('/probe/signup', { headers: { 'if-none-match': '*' } });
  expect(second.status()).toBe(200);
  const a = formFields(await first.text());
  const b = formFields(await second.text());
  expect(b.started).not.toBe(a.started);

  await new Promise((r) => setTimeout(r, 3200));
  const email = `e2e-fresh-${Date.now()}@example.org`;
  const res = await postForm(
    request,
    baseURL!,
    { formId: b.formId, _started: b.started, website: '', email, consent: 'on' },
    freshIp()
  );
  expect(res.headers()['location']).toMatch(/^\/probe\/_forms\/[\da-f-]+\/thanks\?back=%2Fsignup$/);
  await waitForMail(email);
});

test('the honeypot is out of reach of password managers, and a post without it is refused', async ({
  page,
  request,
  baseURL,
}) => {
  // (g) The four attributes the managers read.
  await page.goto('/probe/signup');
  const hp = page.locator('input[name="website"]');
  await expect(hp).toHaveAttribute('data-1p-ignore', '');
  await expect(hp).toHaveAttribute('data-lpignore', 'true');
  await expect(hp).toHaveAttribute('data-bwignore', '');
  await expect(hp).toHaveAttribute('data-form-type', 'other');

  // (h) No `website` field at all: the same thank-you page, no submission, no mail.
  const { formId, started } = formFields(await page.content());
  await pastMinimumFillTime(started);
  const ip = freshIp();
  const bot = `e2e-nohp-${Date.now()}@example.org`;
  const refused = await postForm(
    request,
    baseURL!,
    { formId, _started: started, email: bot, consent: 'on' },
    ip
  );
  expect(refused.headers()['location']).toMatch(
    /^\/probe\/_forms\/[\da-f-]+\/thanks\?back=%2Fsignup$/
  );
  // A person right after, through the same worker: once their mail is there, the bot's would be.
  const person = `e2e-hp-${Date.now()}@example.org`;
  await postForm(
    request,
    baseURL!,
    { formId, _started: started, website: '', email: person, consent: 'on' },
    ip
  );
  await waitForMail(person);
  expect(mailsTo(bot)).toBe(0);
  expect(await supporter(request, bot)).toBeNull();
});

// Brief form-intake § D2.4: ALTCHA proof of work, with a stricter route instead of a wall.

/** The `data-proof` challenge of the first form in `html`, and its solution as `_proof`. */
function solveFrom(html: string): string {
  const attr = /data-proof='([^']*)'|data-proof="([^"]*)"/.exec(html)!;
  const raw = (attr[1] ?? attr[2]!).replaceAll('&quot;', '"').replaceAll('&#39;', "'");
  const c = JSON.parse(raw) as { challenge: string; salt: string; maxNumber: number };
  for (let n = 0; n <= c.maxNumber; n++)
    if (createHash('sha256').update(`${c.salt}${n}`).digest('hex') === c.challenge)
      return btoa(JSON.stringify({ ...c, number: n, maxNumber: undefined }));
  throw new Error('no solution');
}

test('with JavaScript the post carries a solved proof, and the policy reports nothing', async ({
  page,
  request,
}) => {
  onlyA11y('the proof script needs JavaScript');
  // (a) The ordinary flow: the script solves while the visitor types.
  const violations: string[] = [];
  page.on('console', (msg) => {
    if (/Content Security Policy/i.test(msg.text())) violations.push(msg.text());
  });
  const email = `e2e-proof-${Date.now()}@example.org`;
  await page.goto('/probe/signup');
  await pastMinimumFillTime(page);
  await page.getByLabel('E-mailadres').fill(email);
  await page.getByLabel(/nieuwsbrief ontvangen/).check();
  const posted = page.waitForRequest((r) => r.method() === 'POST');
  await page.getByRole('button', { name: 'Aanmelden' }).click();
  const proof = new URLSearchParams((await posted).postData() ?? '').get('_proof') ?? '';
  expect(JSON.parse(atob(proof))).toMatchObject({
    algorithm: 'SHA-256',
    number: expect.any(Number),
  });
  await expect(page).toHaveURL(/\/probe\/_forms\/[\da-f-]+\/thanks\?back=%2Fsignup$/);
  await waitForMail(email);
  expect(violations).toEqual([]);
  expect(await supporter(request, email)).toMatchObject({ pendingLists: ['newsletter'] });
});

test('a replayed proof with a fresh token gets the thank-you page and no mail', async ({
  request,
  baseURL,
}) => {
  onlyNoJs();
  // (d) One solution, two posts: the second is spam, silently.
  const first = await (await request.get('/probe/signup')).text();
  const proof = solveFrom(first);
  const { formId, started } = formFields(first);
  await new Promise((r) => setTimeout(r, 3200));
  const ip = freshIp();
  const original = `e2e-proof-a-${Date.now()}@example.org`;
  const res = await postForm(
    request,
    baseURL!,
    { formId, _started: started, _proof: proof, website: '', email: original, consent: 'on' },
    ip
  );
  expect(res.headers()['location']).toMatch(/^\/probe\/_forms\/[\da-f-]+\/thanks\?back=%2Fsignup$/);
  await waitForMail(original);

  const fresh = formFields(await (await request.get('/probe/signup')).text());
  await new Promise((r) => setTimeout(r, 3200));
  const replay = `e2e-proof-b-${Date.now()}@example.org`;
  const replayed = await postForm(
    request,
    baseURL!,
    { formId, _started: fresh.started, _proof: proof, website: '', email: replay, consent: 'on' },
    ip
  );
  expect(replayed.status()).toBe(303);
  expect(replayed.headers()['location']).toMatch(
    /^\/probe\/_forms\/[\da-f-]+\/thanks\?back=%2Fsignup$/
  );
  // A person right after through the same worker: once their mail is there, the replay's would be.
  const person = `e2e-proof-c-${Date.now()}@example.org`;
  await postForm(
    request,
    baseURL!,
    { formId, _started: fresh.started, website: '', email: person, consent: 'on' },
    ip
  );
  await waitForMail(person);
  expect(mailsTo(replay)).toBe(0);
  expect(await supporter(request, replay)).toBeNull();
});

const URL_ERROR =
  'Vul een webadres in dat begint met https:// of http://, zoals https://voorbeeld.nl.';
const SOURCE = 'https://example.org/bron?id=1';

test('conditional fields validate natively and forged inactive consent creates no signup', async ({
  page,
  request,
}, testInfo) => {
  await page.context().setExtraHTTPHeaders(forwarded());
  await page.goto('/probe/signup');
  await page.setViewportSize(NARROW);
  await setTextSize(page, '200%');
  await layoutGate(page, 'conditional form at 320px / 200%', 'main');
  await testInfo.attach('conditional-form-320-200', {
    body: await page.screenshot({ fullPage: true }),
    contentType: 'image/png',
  });
  const email = `conditional-${testInfo.project.name}-${Date.now()}@example.org`;
  const { formId } = formFields(await page.content());
  const emailField = page.getByLabel('E-mailadres', { exact: true });
  await expect(emailField).toHaveCSS('border-top-width', '2px');
  await emailField.fill('invalid-address');
  await page.getByRole('button', { name: 'Aanmelden', exact: true }).click();
  await expect(emailField).toHaveCSS('border-top-width', '3px');
  await emailField.fill(email);
  await expect(emailField).toHaveCSS('border-top-width', '2px');
  await page.getByLabel('Alleen een bericht sturen, geen nieuwsbrief').check();
  await page.getByLabel('Onderwerp', { exact: true }).selectOption('question');
  const question = page.getByLabel('Je vraag', { exact: true });
  const name = page.getByLabel('Naam', { exact: true });
  const source = page.getByLabel('Link naar de bron', { exact: true });
  // A URL field asks for a web address natively, but only the server judges it (MY-319 PR 2).
  await expect(source).toHaveAttribute('type', 'url');
  await expect(source).toHaveAttribute('inputmode', 'url');
  await expect(source).toHaveAttribute('autocomplete', 'url');
  await expect(source).toHaveAttribute('maxlength', '2000');
  await expect(source).not.toHaveAttribute('pattern');
  const height = () => question.evaluate((node) => node.clientHeight);
  const emptyHeight = await height();
  await expect(question).toHaveCSS('field-sizing', 'content');
  await question.fill('Vraag\n'.repeat(5));
  await expect.poll(height).toBeGreaterThan(emptyHeight);
  await question.fill('Vraag\n'.repeat(50));
  const maxHeight = await height();
  await question.fill('Vraag\n'.repeat(70));
  await expect.poll(height).toBe(maxHeight);
  await question.clear();
  if (isA11y()) {
    await expect(question).toHaveAttribute('required', '');
    await expect(page.locator('[name=consent]')).toBeDisabled();
    await expect(page.locator('[name=consent]')).toBeHidden();
  } else {
    // Without enhancement the server enforces the conditional requirement after the native post,
    // and refuses a web address the browser lets through (MY-319 PR 2), keeping what was typed.
    await expect(question).not.toHaveAttribute('required');
    await name.fill('Ada');
    await source.fill('javascript:alert(1)');
    await pastMinimumFillTime(page);
    await page.getByRole('button', { name: 'Aanmelden', exact: true }).click();
    await expect(page.locator('.error-summary')).toContainText('Dit veld is verplicht.');
    await expect(page.locator('.error-summary')).toContainText(URL_ERROR);
    await expect(question).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('.field', { has: question }).locator('.error')).toHaveText(
      'Dit veld is verplicht.'
    );
    await expect(source).toHaveAttribute('aria-invalid', 'true');
    await expect(source).toHaveAccessibleDescription(URL_ERROR);
    await expect(source).toHaveValue('javascript:alert(1)');
    await expect(name).toHaveValue('Ada');
    await expect(emailField).toHaveValue(email);
    await expect(page.getByLabel('Onderwerp', { exact: true })).toHaveValue('question');
    await expectNoAxeViolations(page);
  }
  await source.fill(SOURCE);
  await question.fill('Kan ik langskomen?');
  // Two plain clicks keep both: a `select multiple` kept only the last.
  const interests = page.getByRole('group', { name: 'Interesses', exact: true });
  await interests.getByLabel('Lokaal nieuws').click();
  await interests.getByLabel('Bijeenkomsten').click();
  // A forged checkbox is present in the POST but inactive according to validated contact_only.
  if (isA11y())
    await page.locator('[name=consent]').evaluate((input: HTMLInputElement) => {
      input.disabled = false;
      input.checked = true;
    });
  else await page.getByLabel('Ja, ik wil de nieuwsbrief ontvangen.', { exact: false }).check();
  await pastMinimumFillTime(page);
  await page.getByRole('button', { name: 'Aanmelden', exact: true }).click();
  await expect(page).toHaveURL(/\/_forms\/[\da-f-]+\/thanks\?back=%2Fsignup$/);
  expect(await supporter(request, email)).toBeNull();
  const path = `/admin/probe/forms/${formId}/submissions`;
  await login(page, path);
  await page.locator('#q').fill(email);
  await page.locator('main form[method=get] button[type=submit]').first().click();
  const download = page.waitForEvent('download');
  await page.locator('button[form="submission-export"]').click();
  const stream = await (await download).createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream!) chunks.push(Buffer.from(chunk));
  const csv = Buffer.concat(chunks).toString();
  expect(csv).toContain('Kan ik langskomen?');
  expect(csv).toContain(SOURCE);
  expect(csv).toContain('Lokaal nieuws; Bijeenkomsten');
  await page.locator('#submissions tbody a').click();
  await expect(page.getByText('Kan ik langskomen?', { exact: true })).toBeVisible();
  // A visitor decided the address: the detail shows it as text, never as a link.
  await expect(page.getByText(SOURCE, { exact: true })).toBeVisible();
  await expect(page.locator('main a[href*="example.org/bron"]')).toHaveCount(0);
});

// How long a site keeps what visitors sent (docs/reference/jobs.md § Retention): a site
// administrator sees and changes the term on a native form (the no-js project proves it without
// JavaScript); a stale save is a conflict, and an editor neither sees the section nor may post it. A site of its own: a shorter term on Probe would let
// the daily run delete the submissions other specs make there.
test('an administrator sets how long submissions are kept; an editor cannot', async ({
  page,
  baseURL,
}) => {
  const project = test.info().project.name;
  const slug = `site-retention-${project}`;
  const admin = `site-retention-${project}@probe.test`;
  const editor = `site-retention-editor-${project}@probe.test`;
  const tenant = await asOwner((owner) =>
    testTenant(owner, slug, {
      name: 'Retention',
      locales: ['nl'],
      platformDomain: process.env['PLATFORM_DOMAIN']!,
      reuse: true,
    })
  );
  const system = systemPrincipal(tenant.id, 'e2e');
  const stored = () => withInvoker((invoker) => invoker.run(useCases.getSiteRetention, system, {}));
  const setMonths = async (submissionMonths: number) => {
    const { version } = await stored();
    await withInvoker((invoker) =>
      invoker.run(useCases.updateSiteRetention, system, {
        baseVersion: version,
        retention: { submissionMonths },
      })
    );
  };
  await withInvoker(async (invoker) => {
    for (const [email, capabilities] of [
      [admin, ['tenant:admin']],
      [editor, capabilitiesFor('editor')],
    ] as const)
      try {
        await invoker.run(useCases.inviteMember, system, {
          email,
          capabilities: [...capabilities],
        });
      } catch (e) {
        if (!(e instanceof UseCaseError && e.code === 'conflict')) throw e;
      }
  });
  await setMonths(24);
  const section = page.getByRole('region', { name: 'Bewaartermijnen' });
  try {
    await login(page, `/admin/${slug}/site`, admin);
    await expect(page.getByRole('heading', { level: 2, name: 'Bewaartermijnen' })).toBeVisible();
    await expect(section).toContainText('Formulierinzendingen bewaart deze site 24 maanden.');
    await expect(section).toContainText('Van inlogmomenten van lezers: 90 dagen.');
    await expect(section).toContainText('bij de volgende dagelijkse run');
    await expectNoAxeViolations(page);

    await page.getByLabel('Formulierinzendingen').selectOption('6');
    await page.getByLabel('Inlogmomenten van lezers').selectOption('0');
    await section.getByRole('button', { name: 'Termijnen opslaan' }).click();
    await expect(section).toContainText('Instellingen opgeslagen.');
    await expect(section).toContainText('Formulierinzendingen bewaart deze site 6 maanden.');
    await expect(section).toContainText('Van inlogmomenten van lezers: alleen de laatste inlog.');
    expect((await stored()).value).toEqual({ submissionMonths: 6, readerActivityDays: 0 });

    // Another save after this page loaded: the form's version is stale, nothing is written.
    await page.goto(`/admin/${slug}/site`);
    await setMonths(12);
    await page.getByLabel('Formulierinzendingen').selectOption('1');
    await section.getByRole('button', { name: 'Termijnen opslaan' }).click();
    await expect(page.getByText('Deze instellingen zijn elders gewijzigd')).toBeVisible();
    expect((await stored()).value.submissionMonths).toBe(12);
    await expectNoAxeViolations(page);

    // An editor writes content, not retention: no section, and a post by hand is refused.
    await page.context().clearCookies();
    await login(page, `/admin/${slug}/site`, editor);
    await expect(page.getByRole('heading', { level: 2, name: 'Tijdzone' })).toBeVisible();
    await expect(section).toHaveCount(0);
    const post = await page.request.post(`/admin/${slug}/site?section=general&/retention`, {
      headers: { origin: baseURL!, 'content-type': 'application/x-www-form-urlencoded' },
      data: `baseVersion=${(await stored()).version}&submissionMonths=1`,
      maxRedirects: 0,
    });
    expect(post.status()).toBe(403);
    expect((await stored()).value.submissionMonths).toBe(12);
  } finally {
    await setMonths(24);
  }
});

// Every hero, CTA and form variant and width between prose (actionBlocks in lib/layout), measured
// against the page's own rails. Here because a form block is this flow's way in; the page stays
// in probe like the text and media pages do.
// Reader sign-in (ADR 016 rule 1): the flow on the site's own hostname, where the cookie lives.
const READER = 'http://probe.localhost:4173/reader';
const SIGNED_IN = 'Mijn account';
/** The sign-in form waits two seconds between render and post (core readers/model.ts). */
const pastSigninFillTime = () =>
  new Promise((resolve) => setTimeout(resolve, SIGNIN_MIN_FILL_SECONDS * 1000 + 300));

for (const locale of ['nl', 'en'] as const)
  test(`read past two support prompts and stop at the subscriber interview (${locale})`, ({
    page,
  }) => exerciseReadingSupport(page, locale));

test('a reader signs in with a magic link: form, mail, one button, a session on this site, sign-out', async ({
  page,
  request,
  context,
}, testInfo) => {
  // The project in the address: both projects may start in the same millisecond.
  const email = `e2e-reader-${testInfo.project.name}-${Date.now()}@example.org`;
  const opened = await page.goto(READER);
  expect(opened?.headers()['cache-control']).toBe('no-store');
  expect(opened?.headers()['x-robots-tag']).toBe('noindex');
  await expect(page.getByRole('heading', { level: 1, name: 'Inloggen' })).toBeVisible();
  await expectFormScripts(page);
  await expectNoAxeViolations(page);
  await page.getByLabel('E-mailadres').fill(email);
  await pastSigninFillTime();
  await page.getByRole('button', { name: 'Stuur mij een inloglink' }).click();
  await expect(page).toHaveURL(`${READER}/signin/sent`);
  await expect(page.getByRole('heading', { level: 1, name: 'Kijk in je mail' })).toBeVisible();
  await expectNoAxeViolations(page);

  const mail = await waitForMail(email);
  const link = /https?:\/\/\S+\/reader\/signin\?token=\S+/.exec(mail.text)![0];
  expect(link.startsWith(`${READER}/signin?token=`)).toBe(true);
  const token = new URL(link).searchParams.get('token')!;
  // Asking proves nothing, and neither does a scanner that opens the link: no supporter, no
  // cookie, nothing stored on the way.
  const scanned = await request.get(link);
  expect(scanned.status()).toBe(200);
  expect(scanned.headers()['cache-control']).toBe('no-store');
  expect(scanned.headers()['referrer-policy']).toBe('strict-origin');
  expect(scanned.headers()['set-cookie']).toBeUndefined();
  expect(await supporter(request, email)).toBeNull();
  const post = (origin: string) =>
    request.post(`${READER}/signin`, {
      headers: {
        origin,
        accept: 'text/html',
        'content-type': 'application/x-www-form-urlencoded',
      },
      data: `token=${encodeURIComponent(token)}`,
      maxRedirects: 0,
    });
  expect((await post('https://evil.example')).status()).toBe(403);

  // The person opens the link and presses the one button: a 303 to the tokenless reader page.
  await page.goto(link);
  await expectNoAxeViolations(page);
  await page.getByRole('button', { name: 'Inloggen' }).click();
  await expect(page).toHaveURL(READER);
  await expect(page.getByText(SIGNED_IN)).toBeVisible();
  await expectNoAxeViolations(page);
  expect(await supporter(request, email)).toMatchObject({ lists: [], pendingLists: [] });

  // Host-only, HttpOnly, Lax, twelve hours, and no address in its value.
  const cookie = (await context.cookies()).find((c) => c.name === 'mycel_reader')!;
  expect(cookie).toMatchObject({
    domain: 'probe.localhost',
    path: '/',
    httpOnly: true,
    sameSite: 'Lax',
    secure: false,
  });
  const hours = (cookie.expires - Date.now() / 1000) / 3600;
  expect(hours).toBeGreaterThan(11.9);
  expect(hours).toBeLessThanOrEqual(12);
  const payload = Buffer.from(cookie.value.split('.')[0]!, 'base64url').toString('utf8');
  expect(Object.keys(JSON.parse(payload)).sort()).toEqual(['exp', 'iat', 'sid', 'tid', 'typ']);

  // The link worked once.
  const replay = await post('http://probe.localhost:4173');
  expect(replay.status()).toBe(303);
  expect(replay.headers()['location']).toBe('/reader/signin/invalid');
  expect(replay.headers()['set-cookie']).toBeUndefined();

  // A reader of this site is no operator and no reader of another site, even when the value is
  // sent where the browser would never send it.
  const admin = await request.get('/admin/probe', {
    headers: { cookie: `mycel_session=${cookie.value}` },
  });
  expect(await admin.text()).toContain('start=1');
  const slug = `reader-other-${testInfo.project.name}`;
  await asOwner((owner) =>
    testTenant(owner, slug, {
      name: 'Other',
      locales: ['nl'],
      platformDomain: process.env['PLATFORM_DOMAIN']!,
      reuse: true,
    })
  );
  const elsewhere = await request.get(`http://${slug}.localhost:4173/reader`, {
    headers: { cookie: `mycel_reader=${cookie.value}` },
  });
  expect(elsewhere.status()).toBe(200);
  expect(await elsewhere.text()).not.toContain(SIGNED_IN);
  const here = () => request.get(READER, { headers: { cookie: `mycel_reader=${cookie.value}` } });
  expect(await (await here()).text()).toContain(SIGNED_IN);

  // Sign-out ends the session, also for a copy of the cookie kept elsewhere.
  await page.getByRole('button', { name: 'Uitloggen' }).click();
  await expect(page).toHaveURL(READER);
  await expect(page.getByLabel('E-mailadres')).toBeVisible();
  expect((await context.cookies()).some((c) => c.name === 'mycel_reader')).toBe(false);
  expect(await (await here()).text()).not.toContain(SIGNED_IN);
});

// ADR 016 rule 3: the journalism flow's reader step. The article is read as a visitor, as a
// reader without the tier, with a grant, and after the grant ended (lib/published/restricted.ts).
test('a restricted article: teaser and gate for a visitor, the whole for a reader with a grant, until it ends', async ({
  page,
  request,
}, testInfo) => {
  const email = `e2e-besloten-${testInfo.project.name}-${Date.now()}@example.org`;
  await exerciseRestrictedArticle(page, request, email, (address) => signInReader(page, address));
});

test('a sign-in request gives a person and a bot the same answer, and only the person a mail', async ({
  page,
  request,
}, testInfo) => {
  const run = `${testInfo.project.name}-${Date.now()}`;
  const email = `e2e-reader-person-${run}@example.org`;
  const bot = `e2e-reader-bot-${run}@example.org`;
  const html = await (await request.get(READER)).text();
  const started = /name="_started"[^>]*value="([^"]*)"/.exec(html)![1]!;
  await pastSigninFillTime();
  const ask = (fields: Record<string, string>) =>
    request.post(`${READER}?/request`, {
      headers: {
        origin: 'http://probe.localhost:4173',
        accept: 'text/html',
        'content-type': 'application/x-www-form-urlencoded',
        // Each from its own address, so the stricter no-proof bucket is not what stops a post.
        'x-forwarded-for': freshIp(),
      },
      data: new URLSearchParams(fields).toString(),
      maxRedirects: 0,
    });
  // One mail for repeated requests is core's (readers/readers.test.ts).
  const answers = [];
  // No honeypot field, a filled honeypot and no timing token: not our form.
  answers.push(await ask({ _started: started, email: bot }));
  answers.push(await ask({ _started: started, website: 'x', email: bot }));
  answers.push(await ask({ website: '', email: bot }));
  answers.push(await ask({ _started: started, website: '', email }));
  for (const res of answers) {
    expect(res.status()).toBe(303);
    expect(res.headers()['location']).toBe('/reader/signin/sent');
  }
  // Only a value that is no address at all gets the form back, which says nothing of anyone.
  const malformed = await ask({ _started: started, website: '', email: 'not-an-address' });
  expect(malformed.status()).toBe(400);

  // The person asked last, through the same worker: once their mail is there, the bot's would be.
  await waitForMail(email);
  expect(mailsTo(bot)).toBe(0);

  // A link that is no link lands on the one failure page, with a way back to the form.
  await page.goto(`${READER}/signin?token=forged`);
  await page.getByRole('button', { name: 'Inloggen' }).click();
  await expect(page).toHaveURL(`${READER}/signin/invalid`);
  await expect(page.getByRole('heading', { level: 1, name: 'Deze link werkt niet' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Nieuwe link aanvragen' })).toHaveAttribute(
    'href',
    '/reader'
  );
  await expectNoAxeViolations(page);
  expect((await request.get(`${READER}/signin/whatever`)).status()).toBe(404);
});

test.describe('hero, CTA and form keep their rails', () => {
  test.beforeAll(async ({ request }) => {
    onlyA11y('composition measurements run in a11y');
    const slug = 'grid-actions-v1';
    if ((await callApi(request, 'content.item.list', { type: 'page', slug })).items.length) return;
    const principal = systemPrincipal(await tenantId(), 'e2e');
    const forms: string[] = [];
    for (let i = 0; i < 3; i++)
      forms.push((await callApi(request, 'form.create', { kind: 'contact' })).id);
    await withInvoker(async (invoker, uow) => {
      const [signup] = (
        await invoker.run(useCases.listItems, principal, { type: 'page', slug: 'signup' })
      ).items;
      const { revision } = await invoker.run(useCases.getItem, principal, { itemId: signup!.id });
      forms.push(
        revision.document.blocks.flatMap((b) =>
          'formId' in b.props ? [b.props.formId as string] : []
        )[0]!
      );
      const [image] = await uow.run(principal, (ctx) =>
        ctx.media.list({ q: 'malieveld.jpg', limit: 1 })
      );
      const v = (type: keyof typeof DEFS) => DEFS[type].version;
      const created = await callApi(request, 'content.item.create', {
        slug,
        document: {
          type: 'page',
          defaultLocale: 'nl',
          locales: ['nl', 'en'],
          title: { nl: 'Oproep, actie en formulier', en: 'Hero, action and form' },
          blocks: actionBlocks(image!.id, forms as [string, string, string, string], {
            hero: v('hero'),
            cta: v('cta'),
            form: v('form'),
            'signup-form': v('signup-form'),
            'rich-text': v('rich-text'),
          }),
        },
      });
      for (const locale of ['nl', 'en'])
        await invoker.run(useCases.publishItem, principal, {
          itemId: created.item.id,
          revisionId: created.revision.id,
          locale,
        });
    });
  });

  for (const locale of ['nl', 'en'])
    for (const width of [320, 768, 1440])
      for (const size of TEXT_SIZES)
        test(`${locale} at ${width}px and ${size} text`, async ({ page }, info) => {
          onlyA11y('DOM measurements');
          await page.setViewportSize({ width, height: 900 });
          const route = `/probe/${locale === 'en' ? 'en/' : ''}grid-actions-v1`;
          expect((await page.goto(route))?.status()).toBe(200);
          await setTextSize(page, size);
          await page.evaluate(() => document.fonts.ready);
          // The whole page as evidence for the visual judgement (crop, contrast, rhythm).
          const path = info.outputPath('page.png');
          await page.screenshot({ path, fullPage: true });
          await info.attach('page', { path, contentType: 'image/png' });
          expect(await actionBlockProblems(page)).toEqual([]);
          await layoutGate(page, `${width}px ${size}`, 'main');
          if (width === 1440 && size === '100%') await expectNoAxeViolations(page);
        });
});

// Whether visitors are counted is the administrator's choice, beside the retention terms above.
test('an administrator switches counting on; an editor cannot', ({ page, baseURL }) =>
  exerciseAnalyticsSettings(page, baseURL!));

// What the counter saw comes back per day, page and class, or as "not available" with the reason.
test('an administrator reads the visits; not knowing is never zero', ({ page }) =>
  exerciseVisits(page));

// Connected and switched on, a published public page reports its own path and nothing else.
test('a counted page reports the decided path; nothing else gets a tag', ({ page, baseURL }) =>
  exercisePageviews(page, baseURL!));

// Which third party's code runs on the public site is the administrator's choice too.
test('an administrator switches integrations on and off; an editor cannot', ({ page, baseURL }) =>
  exerciseIntegrationSettings(page, baseURL!));

// A switched-on provider's video loads its player on a click, never before, and frames only it.
test('a video loads its player on a click and asks the provider nothing before', ({ page }) =>
  exerciseVideoEmbeds(page));

test('managed video plays MP4 after permission to load, with or without JavaScript', ({ page }) =>
  exerciseManagedVideo(page));

// A switched-on tag manager waits for the visitor's choice; refusing or withdrawing loads nothing.
test('the tag manager loads only after consent, and never on a page with a form', ({ page }) =>
  exerciseConsent(page));

// A site counts under a hostname of its own only: no script for another site's name.
test('a site cannot count into the statistics of another site', ({ page }) =>
  exerciseForeignSite(page));

for (const corrections of [0, 1, 2])
  test(`Back and Forward after ${corrections} server corrections use only GETs`, async ({
    page,
    request,
  }, testInfo) => {
    await page.context().setExtraHTTPHeaders(forwarded());
    await page.goto('/probe/en/signup');
    const original = page.url();
    const { formId } = formFields(await page.content());
    const email = 'recover-' + testInfo.project.name + '-' + Date.now() + '@example.org';
    const field = page.getByLabel('E-mail address', { exact: true });
    const submit = page.getByRole('button', { name: 'Sign up' });
    const posts: string[] = [];
    page.on('request', (r) => {
      if (r.method() === 'POST' && new URL(r.url()).pathname !== '/_reports') posts.push(r.url());
    });
    for (const value of ['first-invalid', 'second-invalid'].slice(0, corrections)) {
      await field.fill(value);
      await page.getByLabel(/send me the newsletter/).check();
      await submit.evaluate((b: HTMLButtonElement) => (b.formNoValidate = true));
      await pastMinimumFillTime(page);
      const response = page.waitForResponse(
        (r) => r.request().method() === 'GET' && r.request().isNavigationRequest()
      );
      await submit.click();
      const recovery = await response;
      expect(recovery.headers()['cache-control']).toBe('private, no-store');
      expect(recovery.url()).not.toContain(value);
      expect(recovery.request().redirectedFrom()?.method()).toBe('POST');
      expect((await recovery.request().redirectedFrom()?.response())?.status()).toBe(303);
      await expect(field).toHaveAttribute('aria-invalid', 'true');
      await expect(field).toHaveValue(value);
      await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    }
    await field.fill(email);
    await page.getByLabel(/send me the newsletter/).check();
    await pastMinimumFillTime(page);
    await submit.click();
    await expect(page).toHaveURL(/\/thanks\?back=/);
    const destination = page.url();
    await page.reload();
    const back = await page.goBack();
    expect(back?.request().method()).toBe('GET');
    await expect(page).toHaveURL(original);
    await expect(field).toBeVisible();
    await page.goForward();
    await expect(page).toHaveURL(destination);
    await page.reload();
    expect(posts).toHaveLength(corrections + 1);
    await linkFor(request, email);
    expect(mailsTo(email)).toBe(1);
    const principal = systemPrincipal(await tenantId(), 'e2e-recovery');
    const submissions = await withInvoker((invoker) =>
      invoker.run(useCases.listFormSubmissions, principal, { formId, q: email })
    );
    expect(submissions.total).toBe(1);
  });
