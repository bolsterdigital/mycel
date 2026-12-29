// A site that asks for a second login step (ADR 015 rule 10), in both projects, so the way back in
// also works without JavaScript. An administrator with one step works on a site until the host asks
// for two; from then on that running session gets no page, no form post, no file and no export
// archive of the site, reads why on the login page, and returns to where they were once the login
// had a second step. A login that again has one step ends on the same page and not in a loop.
// A site of its own per project, because the requirement would lock every other test out.
// The rule itself is a core record (`operators/service.test.ts`).
import { expect, test, type Page } from '@playwright/test';
import { systemPrincipal, useCases } from '@mycel/core';
import { testTenant } from '@mycel/db/testing';
import { expectNoAxeViolations } from '../axe';
import { asOwner, withInvoker } from '../invoker';
import { NARROW, layoutGate, setTextSize } from '../layout';
import { login } from '../login';
import { flowLanguage, isA11y } from '../project';

const COPY = {
  nl: {
    ask: 'Export maken',
    latest: 'Nieuwste archief',
    download: 'Archief downloaden',
    title: 'Deze site vraagt een tweede inlogstap',
    why: 'Je bent met één stap ingelogd.',
    help: 'Vraag je hoster',
    again: 'Opnieuw inloggen',
  },
  en: {
    ask: 'Create export',
    latest: 'Newest archive',
    download: 'Download archive',
    title: 'This site asks for a second login step',
    why: 'You logged in with one step.',
    help: 'Ask your host',
    again: 'Log in again',
  },
} as const;

/** What the host does through the platform API. */
const allowOneStep = (id: string, allowed: boolean) =>
  asOwner((owner) =>
    owner
      .updateTable('tenants')
      .set({ entitlements: JSON.stringify({ single_step_login: allowed }) })
      .where('id', '=', id)
      .execute()
  );

/** From the login page's button through the mock IdP, with or without a second step. */
async function logInAgain(page: Page, email: string, secondStep: boolean) {
  await page.getByRole('link', { name: COPY[flowLanguage()].again }).click();
  await page.getByLabel('E-mail').fill(email);
  if (secondStep) await page.getByLabel('Second step used').check();
  await page.getByRole('button', { name: 'Sign in' }).click();
}

export async function exerciseSecondStep(page: Page, project: string) {
  const copy = COPY[flowLanguage()];
  const slug = `twee-stappen-${project}-${Date.now().toString(36)}`;
  const email = `${slug}@probe.test`;
  const { id } = await asOwner((owner) =>
    testTenant(owner, slug, { platformDomain: process.env['PLATFORM_DOMAIN']! })
  );
  await withInvoker((invoker) =>
    invoker.run(useCases.inviteMember, systemPrincipal(id, 'e2e'), {
      email,
      capabilities: ['tenant:admin'],
    })
  );
  const screen = `/admin/${slug}/export`;
  // No such image: a member hears so (404), and someone without access is refused first (403).
  const file = `/admin/${slug}/media/01900000-0000-7000-8000-00000000aaaa/original`;
  const refused = page.getByRole('heading', { level: 1, name: copy.title });

  // Without the requirement one step is enough, for pages, files and the archive.
  await login(page, screen, email);
  await page.getByRole('button', { name: copy.ask }).click();
  const link = page
    .getByRole('region', { name: copy.latest })
    .getByRole('link', { name: copy.download });
  await expect(async () => {
    await page.goto(screen);
    await expect(link).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 60_000, intervals: [1000, 2000] });
  const archive = (await link.getAttribute('href'))!;
  expect((await page.request.get(archive)).status()).toBe(200);
  expect((await page.request.get(file)).status()).toBe(404);

  // The host asks for two. The session that was already running stops at the next request, which
  // here is a form post from a page that was still open.
  await allowOneStep(id, false);
  await page.getByRole('button', { name: copy.ask }).click();
  await expect(refused).toBeVisible();
  expect((await page.request.get(archive)).status()).toBe(404);
  expect((await page.request.get(file)).status()).toBe(403);
  await page.goto(`/admin/${slug}/pass?state=${'a'.repeat(64)}`);
  await expect(refused).toBeVisible();

  await page.goto(screen);
  await expect(refused).toBeVisible();
  await expect(page.locator('main')).toContainText(copy.why);
  await expect(page.locator('main')).toContainText(copy.help);
  await expect(page.locator('main').getByRole('link')).toHaveCount(1);
  await expectNoAxeViolations(page, { label: 'second step', dark: true });
  if (isA11y()) {
    const wide = page.viewportSize()!;
    await page.setViewportSize(NARROW);
    await setTextSize(page, '200%');
    await layoutGate(page, 'second step at 320px / 200%', 'main');
    await page.screenshot({
      path: test.info().outputPath('second-step-320-200.png'),
      fullPage: true,
    });
    await setTextSize(page, '16px');
    await page.setViewportSize(wide);
  }

  // One step again: the same words, and it waits for the operator.
  await logInAgain(page, email, false);
  await expect(refused).toBeVisible();
  // Two steps: back on the screen, with everything on it.
  await logInAgain(page, email, true);
  await expect(page).toHaveURL(new RegExp(`${screen}$`));
  await expect(page.getByRole('button', { name: copy.ask })).toBeVisible();
  expect((await page.request.get(archive)).status()).toBe(200);
  expect((await page.request.get(file)).status()).toBe(404);
}
