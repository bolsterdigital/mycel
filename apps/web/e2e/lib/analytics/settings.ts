// The measurement setting in the admin (docs/reference/analytics.md § The setting): an
// administrator switches the counting on under General, sees that nothing is counted until the
// host connected the site, under which name it then counts, and that a lost domain stops it. No
// field asks for a name. Beside it they switch on that a submission keeps how the visitor arrived,
// and a visitor's does. An editor sees no section and a post by hand is refused. Core proves
// validation, versions and tenant isolation; this proves the screen hands them over, without
// JavaScript in `no-js`.
import { expect, test, type Page } from '@playwright/test';
import { UseCaseError, capabilitiesFor, systemPrincipal, useCases } from '@mycel/core';
import { testTenant } from '@mycel/db/testing';
import { expectNoAxeViolations } from '../axe';
import { asOwner, withInvoker } from '../invoker';
import { login } from '../login';
import { exerciseArrival } from './arrivals';
import { connectSite, disconnectSite } from './connection';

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
        settings: { visits: false, arrivals: false },
      })
    );
  };
  const own = `analytics-${suffix}.example`;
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
  await disconnectSite(tenant.id);
  await reset();
  const section = page.getByRole('region', { name: 'Statistiek' });
  const visits = section.getByRole('checkbox', { name: 'Bezoek tellen' });
  const widget = page.getByRole('region', { name: 'Bezoek' });
  const arrivals = section.getByRole('checkbox', {
    name: 'Bijhouden hoe iemand op de pagina kwam',
  });
  const save = section.getByRole('button', { name: 'Statistiek opslaan' });
  try {
    await login(page, `/admin/${slug}/site`, admin);
    await expect(section).toContainText('Deze site telt geen bezoeken.');
    await expect(section.getByRole('textbox')).toHaveCount(0);
    await expect(visits).not.toBeChecked();
    await expectNoAxeViolations(page);

    // On without a connection: stored, and the screen and the dashboard say who has to act.
    await visits.check();
    await save.click();
    await expect(section).toContainText('Instellingen opgeslagen.');
    await expect(visits).toBeChecked();
    await expect(section).toContainText('je hoster heeft deze site nog niet');
    expect(await stored()).toMatchObject({
      value: { visits: true, arrivals: false },
      site: null,
      counting: false,
    });
    await expectNoAxeViolations(page);
    await page.goto(`/admin/${slug}`);
    await expect(widget).toContainText('Tellen staat aan, maar er wordt nog niets geteld.');

    // Connected by the host: it counts, and the name is shown.
    await connectSite(tenant.id, own);
    await page.goto(`/admin/${slug}/site`);
    await expect(section).toContainText(`onder het adres ${own}`);
    await expect(section).not.toContainText('je hoster');
    expect(await stored()).toMatchObject({ site: own, counting: true });
    await expectNoAxeViolations(page);
    await page.goto(`/admin/${slug}`);
    await expect(widget).toContainText(`Bezoek wordt geteld als ${own}.`);

    // Its verification withdrawn: the setting stays, the screen and the dashboard say it stopped.
    await verify(null);
    await page.goto(`/admin/${slug}/site`);
    await expect(section).toContainText('Deze site telt geen bezoeken.');
    await expect(section).toContainText(`${own} is geen geverifieerd adres meer van deze site`);
    await expect(visits).toBeChecked();
    await expectNoAxeViolations(page);
    await page.goto(`/admin/${slug}`);
    await expect(widget).toContainText(`${own} is geen geverifieerd adres van deze site`);
    // Its counts are in an account of the host's: nothing leads there.
    await expect(page.locator('a[href*="analytics.dreamkit.eu"]')).toHaveCount(0);
    await verify(new Date());

    // Unticked is off, also while the site stays connected.
    await page.goto(`/admin/${slug}/site`);
    await visits.uncheck();
    await save.click();
    await expect(section).toContainText('Deze site telt geen bezoeken.');
    expect(await stored()).toMatchObject({
      value: { visits: false, arrivals: false },
      counting: false,
    });

    // How a visitor arrived is a choice of its own, off until ticked, and works without
    // counting visits. Unticked, a page with a form asks nothing.
    await expect(arrivals).not.toBeChecked();
    await arrivals.check();
    await save.click();
    await expect(section).toContainText('Instellingen opgeslagen.');
    await expect(arrivals).toBeChecked();
    expect((await stored()).value).toEqual({ visits: false, arrivals: true });
    const form = await exerciseArrival(page, slug, system);
    await page.goto(`/admin/${slug}/site`);
    await arrivals.uncheck();
    await save.click();
    await expect(section).toContainText('Instellingen opgeslagen.');
    expect((await stored()).value).toEqual({ visits: false, arrivals: false });
    expect(await (await page.request.get(form)).text()).not.toContain('_arrival');

    // An editor decides content, not who counts the visitors.
    await page.context().clearCookies();
    await login(page, `/admin/${slug}/site`, editor);
    await expect(page.getByRole('heading', { level: 2, name: 'Tijdzone' })).toBeVisible();
    await expect(section).toHaveCount(0);
    const post = await page.request.post(`/admin/${slug}/site?section=general&/analytics`, {
      headers: { origin: baseURL, 'content-type': 'application/x-www-form-urlencoded' },
      data: `baseVersion=${(await stored()).version}&visits=on`,
      maxRedirects: 0,
    });
    expect(post.status()).toBe(403);
    expect((await stored()).value).toEqual({ visits: false, arrivals: false });
  } finally {
    await reset();
    await disconnectSite(tenant.id);
  }
}
