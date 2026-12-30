// The visits screen and the dashboard's widget (ADR 044 rules 9 and 10), against the fake counter
// the runner starts the fronts with (`VISIT_COUNTER=fake`, packages/api/src/visits/fake.ts): the
// key of a connection says how it answers. An administrator sees days, pages and, with arrivals
// on, classes, each of the three ways of not knowing in words and never as a zero, and no total.
// The dashboard stands before the counter answered: with JavaScript the widget then takes one
// sentence from the screen, without it the link to the screen is the path.
// Core proves who may read and that a site reads only itself; this proves the screens say it.
import { expect, test, type Page } from '@playwright/test';
import { UseCaseError, systemPrincipal, useCases } from '@mycel/core';
import { FakeInputHasher } from '@mycel/core/testing';
import { connectVisits, disconnectVisits } from '@mycel/db';
import { testTenant } from '@mycel/db/testing';
import { expectNoAxeViolations } from '../axe';
import { asOwner, withInvoker } from '../invoker';
import { NARROW, TEXT_SIZES, layoutGate, setTextSize } from '../layout';
import { login } from '../login';
import { isA11y } from '../project';

const NOT_CONNECTED = 'de hoster heeft deze site nog niet aan de bezoekteller gekoppeld';
const NOT_OWN = 'de bezoekteller telt onder een adres dat niet meer van deze site is';
const NO_ANSWER = 'de bezoekteller gaf geen antwoord';
const BRIEF = /Vandaag \d+ bezoekers?, gisteren \d+ bezoekers?\. Een schatting\./;

export async function exerciseVisits(page: Page) {
  const suffix = test.info().project.name;
  const slug = `site-visits-${suffix}`;
  const admin = `site-visits-${suffix}@probe.test`;
  const own = `visits-${suffix}.example`;
  const tenant = await asOwner((owner) =>
    testTenant(owner, slug, {
      name: 'Visits',
      locales: ['nl'],
      platformDomain: process.env['PLATFORM_DOMAIN']!,
      reuse: true,
    })
  );
  const system = systemPrincipal(tenant.id, 'e2e');
  const by = { actorId: 'e2e', hasher: new FakeInputHasher(process.env['AUDIT_HASH_KEY']) };
  const connect = (key: string) =>
    asOwner((owner) =>
      connectVisits(
        owner,
        tenant.id,
        { site: own, key },
        process.env['CONNECTION_CREDENTIAL_KEY'],
        by
      )
    );
  const disconnect = () => asOwner((owner) => disconnectVisits(owner, tenant.id, by));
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
  const arrivals = (on: boolean) =>
    withInvoker(async (invoker) => {
      const { version } = await invoker.run(useCases.getAnalyticsSettings, system, {});
      await invoker.run(useCases.updateAnalyticsSettings, system, {
        baseVersion: version,
        settings: { plausibleDomain: null, arrivals: on },
      });
    });
  await withInvoker(async (invoker) => {
    try {
      await invoker.run(useCases.inviteMember, system, {
        email: admin,
        capabilities: ['tenant:admin'],
      });
    } catch (e) {
      if (!(e instanceof UseCaseError && e.code === 'conflict')) throw e;
    }
  });
  await verify(new Date());
  await disconnect();
  await arrivals(false);

  const screen = `/admin/${slug}/bezoek`;
  const main = page.getByRole('main');
  const widget = page.getByRole('region', { name: 'Bezoek' });
  const days = page.locator('#visits-days-table tbody tr');
  /** The widget on the dashboard: the link always, the sentence only where a script can fetch it. */
  const dashboardSays = async (sentence: string | RegExp) => {
    await page.goto(`/admin/${slug}`);
    await expect(widget.getByRole('link', { name: 'Bekijk het bezoek' })).toHaveAttribute(
      'href',
      screen
    );
    if (isA11y()) await expect(widget).toContainText(sentence);
    else await expect(widget.locator('[data-visits-from]')).toBeHidden();
  };
  try {
    // Not connected: the reason in words, no table and no number.
    await login(page, screen, admin);
    await expect(main).toContainText(`Niet beschikbaar: ${NOT_CONNECTED}`);
    await expect(main.getByRole('table')).toHaveCount(0);
    await expectNoAxeViolations(page);
    await dashboardSays(NOT_CONNECTED);

    // Connected: thirty days newest first, the pages, the word "schatting", and no total.
    await connect('fake-key-0123456789');
    await page.goto(screen);
    await expect(main).toContainText('Een schatting');
    await expect(days).toHaveCount(30);
    await expect(
      page.locator('#visits-pages-table tbody tr').filter({ hasText: '/doe-mee' })
    ).toContainText('26');
    await expect(main).not.toContainText(/totaal/i);
    await expect(main.locator('tfoot')).toHaveCount(0);
    // Every visit is without a class until the site keeps arrivals: no table of one row.
    await expect(page.locator('#visits-classes-table')).toHaveCount(0);
    await expectNoAxeViolations(page);
    for (const size of TEXT_SIZES) {
      await page.setViewportSize(NARROW);
      await setTextSize(page, size);
      await layoutGate(page, `visits at 320 px, ${size}`, 'main');
    }
    await setTextSize(page, '100%');
    await page.setViewportSize({ width: 1280, height: 900 });

    // The period is a form that asks the page again.
    await page.getByLabel('Periode', { exact: true }).selectOption('7');
    await page.getByRole('button', { name: 'Toon' }).click();
    await expect(page).toHaveURL(/days=7/);
    await expect(days).toHaveCount(7);
    await dashboardSays(BRIEF);

    await arrivals(true);
    await page.goto(screen);
    await expect(
      page.locator('#visits-classes-table tbody tr').filter({ hasText: 'Zoekmachine' })
    ).toContainText('5');
    // No row for a class that is never reported: "direct" is in the last one.
    await expect(page.locator('#visits-classes-table tbody tr')).toHaveCount(6);
    await expect(page.locator('#visits-classes-table tbody tr').last()).toContainText(
      'Direct of niet doorgegeven'
    );
    await expectNoAxeViolations(page);

    // A counter that answers late holds up its own screen, never the dashboard.
    await connect('fake-slow-0123456789');
    const took = async (path: string) => {
      const started = Date.now();
      await page.goto(path, { waitUntil: 'commit' });
      return Date.now() - started;
    };
    const dashboard = await took(`/admin/${slug}`);
    const waited = await took(screen);
    expect(waited).toBeGreaterThanOrEqual(1400);
    expect(dashboard).toBeLessThan(waited - 700);

    // No answer, and a name that left the site: each says why, neither shows a number.
    await connect('fake-no-answer-012345');
    await page.goto(screen);
    await expect(main).toContainText(`Niet beschikbaar: ${NO_ANSWER}`);
    await expect(main.getByRole('table')).toHaveCount(0);
    await dashboardSays(NO_ANSWER);

    await connect('fake-key-0123456789');
    await verify(null);
    await page.goto(screen);
    await expect(main).toContainText(`Niet beschikbaar: ${NOT_OWN}`);
    await expect(main.getByRole('table')).toHaveCount(0);
    await expectNoAxeViolations(page);
    await dashboardSays(NOT_OWN);
  } finally {
    await verify(new Date());
    await disconnect();
    await arrivals(false);
  }
}
