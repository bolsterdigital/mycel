// The measurement setting in the admin (docs/reference/analytics.md § The setting): an
// administrator names a Plausible site under General, is refused another site's name and a URL,
// sees that an own domain is not the primary address and that a lost one stops counting, and
// clears it with an empty field. Beside it
// they switch on that a submission keeps how the visitor arrived, and a visitor's does. An
// editor sees no section and a post by hand is refused. Core proves validation, versions and
// tenant isolation; this proves the screen hands them over, without JavaScript in `no-js`.
import { expect, test, type Page } from '@playwright/test';
import { UseCaseError, capabilitiesFor, systemPrincipal, useCases } from '@mycel/core';
import { testTenant } from '@mycel/db/testing';
import { expectNoAxeViolations } from '../axe';
import { asOwner, withInvoker } from '../invoker';
import { login } from '../login';
import { exerciseArrival } from './arrivals';

export async function exerciseAnalyticsSettings(page: Page, baseURL: string) {
  const suffix = test.info().project.name;
  const slug = `site-analytics-${suffix}`;
  const admin = `site-analytics-${suffix}@probe.test`;
  const editor = `site-analytics-editor-${suffix}@probe.test`;
  const tenant = await asOwner((owner) =>
    testTenant(owner, slug, {
      name: 'Analytics',
      locales: ['nl'],
      platformDomain: process.env['PLATFORM_DOMAIN']!,
      reuse: true,
    })
  );
  const system = systemPrincipal(tenant.id, 'e2e');
  const stored = () =>
    withInvoker((invoker) => invoker.run(useCases.getAnalyticsSettings, system, {}));
  const reset = async () => {
    const { version } = await stored();
    await withInvoker((invoker) =>
      invoker.run(useCases.updateAnalyticsSettings, system, {
        baseVersion: version,
        settings: { plausibleDomain: null, arrivals: false },
      })
    );
  };
  // A custom domain of this site, and the platform hostname of another one.
  const own = `analytics-${suffix}.example`;
  const other = `${slug}-other.${process.env['PLATFORM_DOMAIN']!}`;
  await asOwner((owner) =>
    testTenant(owner, `${slug}-other`, {
      name: 'Other',
      locales: ['nl'],
      platformDomain: process.env['PLATFORM_DOMAIN']!,
      reuse: true,
    })
  );
  const verify = (at: Date | null) =>
    withInvoker((_invoker, uow) =>
      uow.run(system, async (ctx) => {
        if (!(await ctx.hostnames.get(own)))
          await ctx.hostnames.insert({
            hostname: own,
            kind: 'custom',
            verificationToken: 'token',
            verifiedAt: null,
            createdAt: new Date(),
          });
        await ctx.hostnames.setVerified(own, at);
      })
    );
  await verify(new Date());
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
  await reset();
  const section = page.getByRole('region', { name: 'Statistiek' });
  const field = section.getByLabel('Plausible-site');
  const arrivals = section.getByRole('checkbox', {
    name: 'Bijhouden hoe iemand op de pagina kwam',
  });
  const save = section.getByRole('button', { name: 'Statistiek opslaan' });
  try {
    await login(page, `/admin/${slug}/site`, admin);
    await expect(section).toContainText('Deze site telt niets.');
    await expectNoAxeViolations(page);

    // Another site's name is refused with the reason, and nothing is written.
    await field.fill(other);
    await save.click();
    await expect(page.getByText('Deze Plausible-site hoort niet bij deze site.')).toBeVisible();
    expect((await stored()).value).toEqual({ plausibleDomain: null, arrivals: false });
    await expectNoAxeViolations(page);

    // An own domain that is not the primary address: saved as typed (normalised), and shown.
    await page.goto(`/admin/${slug}/site`);
    await field.fill(` ${own.toUpperCase()} `);
    await save.click();
    await expect(section).toContainText('Instellingen opgeslagen.');
    await expect(section).toContainText(`in de Plausible-site ${own}`);
    await expect(section).toContainText('is niet het hoofdadres van deze site');
    expect(await stored()).toMatchObject({ value: { plausibleDomain: own }, counting: true });
    await expectNoAxeViolations(page);

    // Its verification withdrawn: the name stays, the screen and the dashboard say it stopped.
    await verify(null);
    await page.goto(`/admin/${slug}/site`);
    await expect(section).toContainText('Deze site telt niets.');
    await expect(section).toContainText(`${own} is geen geverifieerd adres van deze site`);
    await expect(field).toHaveValue(own);
    await expectNoAxeViolations(page);
    await page.goto(`/admin/${slug}`);
    await expect(page.getByRole('region', { name: 'Bezoek' })).toContainText(
      `${own} is geen geverifieerd adres van deze site`
    );
    await expect(page.locator('a[href*="analytics.dreamkit.eu"]')).toHaveCount(0);
    await verify(new Date());

    // A URL is not a site name: refused, nothing written.
    await page.goto(`/admin/${slug}/site`);
    await field.fill('https://plausible.example/js/script.js');
    await save.click();
    await expect(page.getByText('Er is een probleem')).toBeVisible();
    expect((await stored()).value).toEqual({ plausibleDomain: own, arrivals: false });

    // An empty field is off.
    await page.goto(`/admin/${slug}/site`);
    await field.fill('');
    await save.click();
    await expect(section).toContainText('Deze site telt niets.');
    expect((await stored()).value).toEqual({ plausibleDomain: null, arrivals: false });

    // How a visitor arrived is a choice of its own, off until ticked, and works without a
    // Plausible site. Unticked, a page with a form asks nothing.
    await expect(arrivals).not.toBeChecked();
    await arrivals.check();
    await save.click();
    await expect(section).toContainText('Instellingen opgeslagen.');
    await expect(arrivals).toBeChecked();
    expect((await stored()).value).toEqual({ plausibleDomain: null, arrivals: true });
    const form = await exerciseArrival(page, slug, system);
    await page.goto(`/admin/${slug}/site`);
    await arrivals.uncheck();
    await save.click();
    await expect(section).toContainText('Instellingen opgeslagen.');
    expect((await stored()).value).toEqual({ plausibleDomain: null, arrivals: false });
    expect(await (await page.request.get(form)).text()).not.toContain('_arrival');

    // An editor decides content, not who counts the visitors.
    await page.context().clearCookies();
    await login(page, `/admin/${slug}/site`, editor);
    await expect(page.getByRole('heading', { level: 2, name: 'Tijdzone' })).toBeVisible();
    await expect(section).toHaveCount(0);
    const post = await page.request.post(`/admin/${slug}/site?section=general&/analytics`, {
      headers: { origin: baseURL, 'content-type': 'application/x-www-form-urlencoded' },
      data: `baseVersion=${(await stored()).version}&plausibleDomain=example.org`,
      maxRedirects: 0,
    });
    expect(post.status()).toBe(403);
    expect((await stored()).value).toEqual({ plausibleDomain: null, arrivals: false });
  } finally {
    await reset();
  }
}
