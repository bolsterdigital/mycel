// The paywall in the admin (ADR 050), on a site of its own because `hard` would close the new
// articles of every other flow: each form is chosen, saved and read back, each refusal says at its
// field what is wrong and keeps what was typed, a version somebody else changed is not overwritten,
// and a member without `content:publish` gets no screen. Then the way to the article list, where
// closing is a plan that is confirmed, and what a visitor reads after it. All of it also without
// JavaScript. How a posted form becomes the setting is `lib/server/access/paywall.test.ts`; who
// may read what is core's matrix (`content/access/projection.test.ts`).

import { expect, test, type Browser, type Page } from '@playwright/test';
import { systemPrincipal, useCases } from '@mycel/core';
import { testTenant } from '@mycel/db/testing';
import { expectNoAxeViolations } from '../axe';
import { asOwner, withInvoker } from '../invoker';
import { NARROW, TEXT_SIZES, layoutGate, setTextSize } from '../layout';
import { login } from '../login';
import { isA11y } from '../project';

const SECRET = 'SENTINEL-BEHIND-THE-WALL';

async function site(project: string) {
  const run = `${project}-${Date.now().toString(36)}`;
  const slug = `betaalmuur-${run}`;
  const tenant = await asOwner((owner) =>
    testTenant(owner, slug, {
      name: 'De Polderkrant',
      locales: ['nl', 'en'],
      platformDomain: process.env['PLATFORM_DOMAIN']!,
      // No donations: the site has a subscription to show and cannot take a payment for it.
      entitlements: { 'mailing.enabled': true, 'donations.enabled': false },
    })
  );
  const system = systemPrincipal(tenant.id, 'e2e-paywall');
  const [admin, writer] = [`muur-${run}@probe.test`, `schrijver-${run}@probe.test`];
  await withInvoker(async (invoker) => {
    await invoker.run(useCases.inviteMember, system, {
      email: admin,
      capabilities: ['tenant:admin'],
    });
    await invoker.run(useCases.inviteMember, system, {
      email: writer,
      capabilities: ['content:read', 'content:write'],
    });
    for (const [name, locales] of [
      ['een', ['nl']],
      ['twee', ['nl', 'en']],
      ['concept', ['nl']],
    ] as const) {
      const { item, revision } = await invoker.run(useCases.createItem, system, {
        slug: name,
        document: {
          type: 'article',
          defaultLocale: 'nl',
          locales: [...locales],
          title: Object.fromEntries(locales.map((l) => [l, `Artikel ${name}`])),
          lead: Object.fromEntries(locales.map((l) => [l, 'De intro.'])),
          blocks: [
            {
              type: 'rich-text',
              version: 1,
              props: {
                content: Object.fromEntries(
                  locales.map((l) => [
                    l,
                    {
                      type: 'doc',
                      content: [{ type: 'paragraph', content: [{ type: 'text', text: SECRET }] }],
                    },
                  ])
                ),
              },
            },
          ],
        } as never,
      });
      if (name !== 'concept')
        for (const locale of locales)
          await invoker.run(useCases.publishItem, system, {
            itemId: item.id,
            revisionId: revision.id,
            locale,
          });
    }
  });
  await asOwner((owner) =>
    owner
      .updateTable('operators')
      .set({ ui_locale: 'nl' })
      .where('email', 'in', [admin, writer])
      .execute()
  );
  return { slug, system, admin, writer, origin: `http://${slug}.localhost:4173` };
}

export async function exercisePaywallSettings(page: Page, browser: Browser, project: string) {
  const { slug, system, admin, writer, origin } = await site(project);
  const screen = `/admin/${slug}/paywall`;
  await login(page, screen, admin);
  const stored = () =>
    withInvoker(async (i) => (await i.run(useCases.getPaywall, system, {})).value);
  const option = (name: string) => page.getByRole('radio', { name });
  const save = () => page.getByRole('button', { name: 'Betaalmuur opslaan' }).click();
  const saved = async () => {
    await save();
    await expect(page.getByText('De betaalmuur is opgeslagen.')).toBeVisible();
    await page.goto(screen);
  };
  const refused = async (words: string) => {
    await save();
    await expect(page.getByRole('alert')).toContainText(words);
  };
  const free = page.getByLabel('Gratis artikelen per maand');
  const look = async (label: string) => {
    if (!isA11y()) return;
    const wide = page.viewportSize()!;
    const picture = (size: string) =>
      page.screenshot({
        path: test.info().outputPath(`paywall-settings-${label}-${size}.png`),
        fullPage: true,
      });
    await expectNoAxeViolations(page, { label: `paywall settings, ${label}` });
    // No section lies over the next one: a list in it once grew past its end.
    const boxes = await page
      .locator('.ui-settings-section')
      .evaluateAll((all) => all.map((s) => s.scrollHeight - s.clientHeight));
    expect(Math.max(...boxes), `${label}: a section holds its content`).toBeLessThanOrEqual(1);
    await picture('1280');
    await page.setViewportSize(NARROW);
    for (const size of TEXT_SIZES) {
      await setTextSize(page, size);
      await layoutGate(page, `paywall settings, ${label}, ${size}`, 'main');
      await picture(`320-${size.replace('%', '')}`);
    }
    await expectNoAxeViolations(page, { label: `paywall settings, ${label}, narrow` });
    await setTextSize(page, '100%');
    await page.setViewportSize(wide);
  };

  // By keyboard: from nothing to a message, which has nothing to offer yet.
  await expect(option('Niets')).toBeChecked();
  await expect(free).toBeHidden();
  await option('Niets').focus();
  await page.keyboard.press('ArrowDown');
  await expect(option('Een bericht dat de lezer kan sluiten')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alert')).toContainText('nog niets om aan te bieden');
  await expect(option('Een bericht dat de lezer kan sluiten')).toBeChecked();
  expect((await stored()).form).toBe('none');

  const form = await withInvoker((i) => i.run(useCases.createForm, system, { kind: 'signup' }));
  await page.goto(screen);
  await option('Een bericht dat de lezer kan sluiten').check();
  await page.getByLabel('Nieuwsbrief in het aanbod').selectOption(form.id);
  await page.locator('summary', { hasText: 'Tekst van het bericht' }).click();
  await page.locator('#paywall-message-title').fill('Lees mee met de krant');
  await saved();
  await expect(option('Een bericht dat de lezer kan sluiten')).toBeChecked();
  expect(await stored()).toMatchObject({
    form: 'closable',
    newsletterFormId: form.id,
    message: { title: { nl: 'Lees mee met de krant' } },
  });
  await page.goto(`${origin}/articles/een`);
  await expect(page.getByText('Lees mee met de krant')).toBeAttached();
  await page.goto(screen);

  // A number that cannot be, then a subscription the site does not have yet.
  await option('Een bericht na een aantal gratis artikelen').check();
  await free.fill('0');
  await option('Alleen een abonnement').check();
  await refused('van 1 tot en met 20');
  await expect(free).toHaveAttribute('aria-invalid', 'true');
  await expect(free).toHaveValue('0');
  await free.fill('5');
  await refused('nog geen abonnement om aan te bieden');
  await expect(option('Alleen een abonnement')).toBeChecked();
  const tier = await withInvoker((i) =>
    i.run(useCases.createAccessTier, system, {
      slug: 'vrienden',
      name: { nl: 'Vrienden van de krant' },
      kind: 'paid',
      prices: { month: 500 },
      signupPath: '/word-lid',
    })
  );
  await saved();
  await expect(free).toHaveValue('5');
  await expect(option('Alleen een abonnement')).toBeChecked();
  await expect(page.getByText('kan nog geen betalingen aannemen')).toBeVisible();
  await look('metered');

  // Closed from the start: for a tier, which has to be named.
  await option('Nieuwe artikelen beginnen besloten').check();
  await expect(free).toBeHidden();
  await option('Lezers van een toegangsniveau').check();
  await refused('Kies minstens één toegangsniveau');
  await page.getByRole('checkbox', { name: 'Vrienden van de krant' }).check();
  await saved();
  await expect(page.getByRole('checkbox', { name: 'Vrienden van de krant' })).toBeChecked();
  expect(await stored()).toMatchObject({
    form: 'hard',
    freeArticles: 5,
    opensWith: 'subscription',
    newArticles: { level: 'tier', tierIds: [tier.id], teaser: 'lead' },
  });
  await look('hard');

  // Somebody else saves in between: nothing is overwritten until this person saves again.
  await withInvoker(async (i) => {
    const { version, value } = await i.run(useCases.getPaywall, system, {});
    await i.run(useCases.updatePaywall, system, {
      baseVersion: version,
      paywall: { ...value, freeArticles: 9 },
    });
  });
  await option('Niets').check();
  await refused('intussen gewijzigd');
  await expect(option('Niets')).toBeChecked();
  expect(await stored()).toMatchObject({ form: 'hard', freeArticles: 9 });
  await saved();
  expect(await stored()).toMatchObject({ form: 'none', freeArticles: 9 });

  // No choice above opened or closed anything; the list does, after a plan that is confirmed.
  await expect(page.getByText('0 besloten artikelen')).toBeVisible();
  await page.getByRole('link', { name: '2 openbare artikelen' }).click();
  await expect(page.getByText('Artikel concept')).toHaveCount(0);
  await page.getByLabel('Alles op deze pagina', { exact: true }).check();
  await page.getByLabel('Handeling').selectOption({ label: 'Besloten maken' });
  await page.getByLabel('Doeltaal', { exact: true }).selectOption('nl');
  await page.getByRole('button', { name: 'Droogloop voorbereiden' }).click();
  const row = (name: string) => page.locator('#bulk-results tbody tr', { hasText: name });
  await expect(row('Artikel een')).toContainText('Opslaan en publiceren');
  await expect(row('Artikel een')).toContainText('Besloten maken');
  await expect(row('Artikel een')).not.toContainText('Ook gepubliceerd in');
  await expect(row('Artikel twee')).toContainText('Ook gepubliceerd in: Engels');
  if (isA11y()) {
    await expectNoAxeViolations(page, { label: 'closing articles, the plan' });
    await page.screenshot({ path: test.info().outputPath('paywall-plan.png'), fullPage: true });
  }
  const reads = async (path: string) => (await page.request.get(`${origin}${path}`)).text();
  expect(await reads('/articles/een')).toContain(SECRET);
  await page.getByRole('button', { name: 'Bevestigen en eerste item verwerken' }).click();
  await page.getByRole('button', { name: 'Volgend item verwerken' }).click();
  await expect(page.getByRole('button', { name: 'Volgend item verwerken' })).toHaveCount(0);
  for (const path of ['/articles/een', '/articles/twee'])
    await expect.poll(() => reads(path), { message: path }).not.toContain(SECRET);
  // The other language is still open, as the plan said, so the article counts as open.
  expect(await reads('/en/articles/twee')).toContain(SECRET);
  await page.goto(screen);
  await expect(page.getByRole('link', { name: '1 besloten artikel' })).toBeVisible();

  // Then that language: the latest document is closed already, and the plan still says what a
  // visitor reads and who has to publish it.
  await page.getByRole('link', { name: '1 openbaar artikel' }).click();
  await page.getByLabel('Alles op deze pagina', { exact: true }).check();
  await page.getByLabel('Handeling').selectOption({ label: 'Besloten maken' });
  await page.getByLabel('Doeltaal', { exact: true }).selectOption('en');
  await page.getByRole('button', { name: 'Droogloop voorbereiden' }).click();
  await expect(row('Artikel twee')).toContainText('Controle door redacteur nodig');
  await expect(row('Artikel twee')).toContainText('in deze taal nog openbaar');
  await expect(row('Artikel twee')).not.toContainText('rubriek');
  if (isA11y())
    await page.screenshot({ path: test.info().outputPath('paywall-waits.png'), fullPage: true });

  const context = await browser.newContext();
  const other = await context.newPage();
  await login(other, `/admin/${slug}/beheer`, writer);
  await expect(other.getByRole('link', { name: 'Betaalmuur' })).toHaveCount(0);
  expect((await other.goto(screen))!.status()).toBe(403);
  await context.close();
}
