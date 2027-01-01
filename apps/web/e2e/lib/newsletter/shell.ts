// The newsletter's own environment (ADR 042 rule 4): from the site admin's menu to
// Editions, the newsletter menu in place of the site's (Editions, Lists, Subscribers, Settings, Site admin),
// a list's row to its subscribers, and "New edition" to a draft in the editor; all native links,
// details and one form post, so the no-JS project walks the same path at 320 CSS px. A member
// without `supporters:read` sees Editions only and is refused Lists. Layout and axe of the three
// screens are the generic gate's (routes.ts); the menu's place is the data test (nav.test.ts).
import { randomBytes } from 'node:crypto';
import {
  capabilitiesFor,
  systemPrincipal,
  UseCaseError,
  useCases,
  ingest,
  SupporterEvent,
} from '@mycel/core';
import { expect, test, type Page } from '@playwright/test';
import { tenantId, withInvoker } from '../invoker';
import { layoutGate, setTextSize, NARROW } from '../layout';
import { expectNoAxeViolations } from '../axe';
import { isA11y } from '../project';
import { freshContext } from '../content-admin/fresh-context';
import { mailTo } from '../forms/mail';
import { ADMIN, login } from '../login';
import { exerciseEditionWorkspace } from './workspace';

const AUTHOR = 'newsletter-author@probe.test';

/** The links of this environment. The services of Dreamkit after them are a landmark of their own. */
const menu = (page: Page) => page.locator('.admin-menu-panel > nav');

export async function exerciseNewsletterShell(page: Page) {
  await login(page, '/admin/probe', ADMIN, { 'accept-language': 'nl' });
  await page.locator('.admin-menu > summary').click();
  await menu(page).getByRole('link', { name: 'Nieuwsbrief', exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/probe\/nieuwsbrief\/edities$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Edities' })).toBeVisible();
  // The seed has an edition; after a prior local run it can be on a later page. The first
  // available row must have the overview destination, regardless of newest-first pagination.
  const row = page.locator('.newsletter-editions li').first().getByRole('link');
  await expect(row).toHaveAttribute('href', /\/admin\/probe\/nieuwsbrief\/edities\/[0-9a-f-]{36}$/);
  await row.click();
  await expect(page.getByRole('heading', { name: 'Stand van zaken' })).toBeVisible();
  await page.goto('/admin/probe/nieuwsbrief/edities');

  await page.locator('.admin-menu > summary').click();
  await expect(menu(page).getByRole('link')).toHaveText([
    'Edities',
    'Lijsten',
    'Abonnees',
    'Instellingen',
    'Sitebeheer',
  ]);
  await expect(menu(page).getByRole('link', { name: 'Edities' })).toHaveAttribute(
    'aria-current',
    'page'
  );
  await menu(page).getByRole('link', { name: 'Lijsten' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Lijsten' })).toBeVisible();
  await page.locator('main a[href$="/nieuwsbrief/abonnees?list=newsletter"]').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Abonnees' })).toBeVisible();
  expect(new URL(page.url()).searchParams.get('list')).toBe('newsletter');

  await page.goto('/admin/probe/nieuwsbrief/edities');
  await page.getByLabel('Begin met').selectOption('');
  await page.getByRole('button', { name: 'Nieuwe editie', exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/probe\/nieuwsbrief\/edities\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('heading', { name: 'Stand van zaken' })).toBeVisible();
  const suffix = randomBytes(4).toString('hex');
  const subject = `Een nieuwe editie voor de wijk ${suffix}`;
  const intro = `Het nieuws uit de wijk ${suffix}`;
  const list = `editie-${suffix}`;
  const subscriber = `${list}@probe.test`;
  await withInvoker(async (invoker, uow) => {
    const actor = systemPrincipal(await tenantId(), 'edition-overview');
    const form = await invoker.run(useCases.createForm, actor, {
      kind: 'signup',
      name: { nl: list, en: list },
    });
    const { version } = await invoker.run(useCases.getFormForAuthoring, actor, { id: form.id });
    await invoker.run(useCases.updateForm, actor, {
      baseVersion: version,
      value: { ...form, list },
    });
    await uow.run(actor, (ctx) =>
      ingest(
        ctx,
        SupporterEvent.parse({
          schema: 'wings.supporter-event.v1',
          id: list,
          type: 'newsletter.subscribed',
          email: subscriber,
          occurred_at: new Date().toISOString(),
          source: 'e2e',
          source_site: 'urn:e2e',
          source_ref: list,
          props: { list, confirmed: true, locale: 'nl' },
        })
      )
    );
  });
  const overviewUrl = page.url();
  await page.goto('/admin/probe/nieuwsbrief/lijsten');
  await expect(page.getByRole('link', { name: `Formulier: ${list}` })).toBeVisible();
  await setTextSize(page, '200%');
  await layoutGate(page, 'newsletter list links');
  await expectNoAxeViolations(page);
  await page.goto(overviewUrl);
  const subjectField = page.getByLabel('Onderwerp van de e-mail');
  const previewField = page.getByLabel('Voorbeeldregel');
  if (isA11y()) {
    await expect(page.locator('.edition-overview')).toHaveAttribute('data-autosave-ready', 'true');
    // The inline frame is hidden at the narrow viewport. Exercise the saved draft at desktop
    // width before setting a preheader, so the inbox line and mail body both follow the lead.
    await page.setViewportSize({ width: 1500, height: 1000 });
    const frame = page.frameLocator('.edition-preview iframe').locator('body');
    const lead = page.getByRole('textbox', { name: 'Inleiding', exact: true });
    await expect(frame).toBeVisible();
    await expect(frame).not.toContainText(intro);
    const documentStart = await page.evaluate(() => performance.timeOrigin);
    const saveLead = page.locator('#intro').getByRole('button', { name: 'Opslaan' });
    await lead.fill(intro);
    await lead.press('Tab');
    await expect(saveLead).toBeFocused();
    await saveLead.press('Enter');
    await expect(page.locator('#intro')).toContainText('Opgeslagen');
    await expect(page.locator('.edition-inbox')).toContainText(intro);
    await expect(frame).toContainText(intro);
    expect(await page.evaluate(() => performance.timeOrigin)).toBe(documentStart);
    await page.screenshot({ path: test.info().outputPath('edition-preview-saved.png') });
    await page.setViewportSize(NARROW);
    // The subject saves on blur. Type in the next field while that save is in flight, then
    // check that the server refresh cannot replace the newer text with the old value.
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const saveRequest = (url: URL) => url.search.includes('/save');
    let first = true;
    await page.route(saveRequest, async (route) => {
      if (first) {
        first = false;
        await held;
      }
      await route.continue();
    });
    try {
      await subjectField.fill(subject);
      const posted = page.waitForRequest(
        (request) => request.method() === 'POST' && saveRequest(new URL(request.url()))
      );
      await previewField.focus();
      await posted;
      await previewField.fill('De laatste berichten');
      release();
      await expect(page.locator('#subject')).toContainText('Opgeslagen');
      await expect(previewField).toHaveValue('De laatste berichten');
      await expect(previewField).toBeFocused();
    } finally {
      release();
      await page.unroute(saveRequest);
    }
  } else {
    await subjectField.fill(subject);
    await previewField.fill('De laatste berichten');
  }
  await page.locator('#subject').getByRole('button', { name: 'Opslaan' }).click();
  await expect(page.locator('#subject')).toContainText('Opgeslagen');
  await expect(page.locator('.edition-inbox')).toContainText('De laatste berichten');
  await page.getByLabel('Lijst', { exact: true }).selectOption(list);
  await page.locator('#recipients').getByRole('button', { name: 'Opslaan' }).click();
  await expect(page.locator('#recipients')).toContainText('1 bevestigde abonnee');
  await page.getByRole('combobox', { name: 'Webversie', exact: true }).selectOption('false');
  await page.locator('#web').getByRole('button', { name: 'Opslaan' }).click();
  await expect(page.locator('#web')).toContainText('Opgeslagen');
  await setTextSize(page, '200%');
  await layoutGate(page, 'edition overview');
  await expectNoAxeViolations(page);
  if (isA11y())
    await page.screenshot({
      path: test.info().outputPath('edition-overview-320-200.png'),
      fullPage: true,
    });
  await exerciseEditionWorkspace(page, overviewUrl, subject);
  await page.getByRole('button', { name: 'Test naar mij sturen' }).click();
  await mailTo(ADMIN, new RegExp(`^\\[Test\\] ${subject}$`));
  await page.locator('#send').getByRole('link', { name: 'Versturen of inplannen…' }).click();
  await expect(page.getByRole('heading', { name: 'Versturen', exact: true })).toBeVisible();
  await setTextSize(page, '200%');
  await layoutGate(page, 'edition send confirmation');
  await expectNoAxeViolations(page);
  if (isA11y()) {
    await page.screenshot({
      path: test.info().outputPath('edition-send-320-200.png'),
      fullPage: true,
    });
    const context = await freshContext(page.context().browser()!, 'en-GB', NARROW);
    try {
      const english = await context.newPage();
      await login(english, `${new URL(page.url()).pathname}?locale=nl`, ADMIN, {
        'accept-language': 'en',
      });
      await expect(english.getByRole('button', { name: 'Send now, email only' })).toBeVisible();
      await setTextSize(english, '200%');
      await layoutGate(english, 'edition confirmation English');
      await expectNoAxeViolations(english);
    } finally {
      await context.close();
    }
  }
  await page.getByLabel('Verzenddatum', { exact: true }).fill('2099-01-02');
  // Enter in a field is the form's default action: it plans, and can never mail the list.
  await page.getByLabel('Verzendtijd', { exact: true }).fill('08:00');
  await page.getByLabel('Verzendtijd', { exact: true }).press('Enter');
  await expect(page.getByText('Ingepland voor', { exact: false })).toBeVisible();
  await setTextSize(page, '200%');
  await layoutGate(page, 'scheduled edition');
  await expectNoAxeViolations(page);
  if (isA11y())
    await page.screenshot({
      path: test.info().outputPath('edition-scheduled-320-200.png'),
      fullPage: true,
    });
  await page.goto('/admin/probe/nieuwsbrief/edities?view=scheduled');
  await expect(page.getByRole('link', { name: new RegExp(subject) })).toBeVisible();
  await page.goto(overviewUrl);
  await page.getByRole('button', { name: 'Inplanning intrekken' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('De inplanning is ingetrokken.')).toBeVisible();
  await page.locator('#send').getByRole('link', { name: 'Versturen of inplannen…' }).click();
  // Half a moment plans nothing, and a filled-in moment refuses the immediate send; both answers
  // keep what was typed, so emptying the date is the sender's own step.
  const date = page.getByLabel('Verzenddatum', { exact: true });
  await date.fill('2099-01-02');
  await date.press('Enter');
  await expect(page.getByText('Kies een datum en tijd in de toekomst.')).toBeVisible();
  await expect(date).toHaveValue('2099-01-02');
  const sendNow = page.getByRole('button', { name: 'Nu versturen, alleen als mail' });
  await sendNow.click();
  await expect(page.getByText('Er is niets verstuurd', { exact: false })).toBeVisible();
  await expect(date).toHaveValue('2099-01-02');
  await setTextSize(page, '200%');
  await layoutGate(page, 'refused immediate send');
  await expectNoAxeViolations(page);
  await date.fill('');
  await sendNow.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Verstuurd naar 1 abonnee.')).toBeVisible();
  await mailTo(subscriber, new RegExp(`^${subject}$`));
  if (isA11y()) {
    // Editing the introduction after sending must leave the stored mail intact.
    await page.setViewportSize({ width: 1500, height: 1000 });
    await expect(page.locator('.edition-overview')).toHaveAttribute('data-autosave-ready', 'true');
    const iframe = page.locator('.edition-preview iframe');
    const frame = page.frameLocator('.edition-preview iframe').locator('body');
    await expect(frame).toContainText(intro);
    await expect(iframe).toHaveAttribute('src', /[?&]edition=/);
    const sentSource = await iframe.getAttribute('src');
    const correction = `Een correctie voor de site ${suffix}`;
    await page.getByRole('textbox', { name: 'Inleiding', exact: true }).fill(correction);
    await page.locator('#intro').getByRole('button', { name: 'Opslaan' }).click();
    await expect(page.locator('#intro')).toContainText('Opgeslagen');
    await expect(iframe).toHaveAttribute('src', sentSource!);
    await expect(frame).toContainText(intro);
    await expect(frame).not.toContainText(correction);
    await page.getByRole('link', { name: /Inhoud samenstellen/ }).click();
    await expect(page.locator('#edition-mail iframe')).toHaveAttribute('src', sentSource!);
    await expect(page.frameLocator('#edition-mail iframe').locator('body')).toContainText(intro);
    await expect(page.frameLocator('#edition-mail iframe').locator('body')).not.toContainText(
      correction
    );
    await page.getByRole('link', { name: 'Overzicht', exact: true }).click();
    await page.setViewportSize(NARROW);
  }
  await page.getByRole('button', { name: 'Dupliceren' }).click();
  await expect(page.getByLabel('Voorbeeldregel')).toHaveValue('De laatste berichten');
  await expect(page.getByLabel('Lijst', { exact: true })).toHaveValue(list);
  await expect(page.getByText('Verstuurd naar 1 abonnee.')).toHaveCount(0);

  await page.goto('/admin/probe/nieuwsbrief/edities');
  await page.locator('.admin-menu > summary').click();
  await menu(page).getByRole('link', { name: 'Sitebeheer' }).click();
  await expect(page).toHaveURL(/\/admin\/probe$/);
}

/** An author (no `supporters:read`), invited once; a second run finds them already there. */
export async function exerciseNewsletterWithoutSupporters(page: Page) {
  await withInvoker(async (invoker) => {
    try {
      await invoker.run(useCases.inviteMember, systemPrincipal(await tenantId(), 'e2e'), {
        email: AUTHOR,
        capabilities: capabilitiesFor('author'),
      });
    } catch (e) {
      if (!(e instanceof UseCaseError && e.code === 'conflict')) throw e;
    }
  });
  await login(page, '/admin/probe/nieuwsbrief/edities', AUTHOR, { 'accept-language': 'nl' });
  // The entrance itself opens on Editions.
  await page.goto('/admin/probe/nieuwsbrief');
  await expect(page).toHaveURL(/\/admin\/probe\/nieuwsbrief\/edities$/);
  await page.locator('.admin-menu > summary').click();
  await expect(menu(page).getByRole('link')).toHaveText(['Edities', 'Sitebeheer']);
  expect((await page.goto('/admin/probe/nieuwsbrief/lijsten'))?.status()).toBe(403);
  expect((await page.goto('/admin/probe/nieuwsbrief/abonnees'))?.status()).toBe(403);
}
