// An accepted signup counted end to end (docs/reference/analytics.md § How an accepted signup is
// counted): a visitor signs up on a site of its own that measures, and the worker's Plausible
// transport posts one event to the loopback Plausible (scripts/e2e/plausible-fixture.mjs). What
// arrived is read back from the fixture: the catalogue event on the site root, Mycel's own user
// agent and no visitor header, address or form. With Plausible down (503) the form is accepted
// all the same and the worker tries exactly twice. Core proves the intent and the claim; the
// adapter's tests prove each answer; this proves the composed worker sends what they promise.
import { expect, test, type Page } from '@playwright/test';
import { systemPrincipal, useCases } from '@mycel/core';
import { testTenant } from '@mycel/db/testing';
import { pastMinimumFillTime } from '../form';
import { asOwner, withInvoker } from '../invoker';

interface Received {
  event: Record<string, unknown>;
  headers: Record<string, string>;
}

/** A site of its own with a signup form on `/join`, and what a test does with it. */
async function countingSite(page: Page, slug: string) {
  const tenant = await asOwner((owner) =>
    testTenant(owner, slug, {
      name: 'Counted signups',
      locales: ['nl'],
      platformDomain: process.env['PLATFORM_DOMAIN']!,
      reuse: true,
    })
  );
  const system = systemPrincipal(tenant.id, 'e2e');
  // Custom domains of this site, so it may name them; the caller removes them again.
  const own = (hostnames: string[], verifiedAt: Date | null = new Date()) =>
    withInvoker((_invoker, uow) =>
      uow.run(system, async (ctx) => {
        for (const hostname of hostnames) {
          if (!(await ctx.hostnames.get(hostname)))
            await ctx.hostnames.insert({
              hostname,
              kind: 'custom',
              verificationToken: 'token',
              verifiedAt,
              createdAt: new Date(),
            });
          await ctx.hostnames.setVerified(hostname, verifiedAt);
        }
      })
    );
  const disown = (hostnames: string[]) =>
    withInvoker((_invoker, uow) =>
      uow.run(system, async (ctx) => {
        for (const hostname of hostnames) await ctx.hostnames.remove(hostname);
      })
    );
  const set = (plausibleDomain: string | null) =>
    withInvoker(async (invoker) => {
      const { version } = await invoker.run(useCases.getAnalyticsSettings, system, {});
      await invoker.run(useCases.updateAnalyticsSettings, system, {
        baseVersion: version,
        settings: { plausibleDomain },
      });
    });
  await withInvoker(async (invoker) => {
    const existing = await invoker.run(useCases.listItems, system, { slug: 'join' });
    if (existing.items.length) return;
    const form = await invoker.run(useCases.createForm, system, { kind: 'signup' });
    const { item, revision } = await invoker.run(useCases.createItem, system, {
      slug: 'join',
      document: {
        type: 'page',
        defaultLocale: 'nl',
        locales: ['nl'],
        title: { nl: 'Doe mee' },
        blocks: [{ type: 'form', version: 1, props: { formId: form.id } }],
      },
    });
    await invoker.run(useCases.publishItem, system, {
      itemId: item.id,
      revisionId: revision.id,
      locale: 'nl',
    });
  });
  const fixture = process.env['PLAUSIBLE_FIXTURE_ORIGIN'];
  if (!fixture)
    throw new Error('PLAUSIBLE_FIXTURE_ORIGIN is not set; run through scripts/e2e/e2e.mjs');
  const received = async (domain: string): Promise<Received[]> =>
    (await page.request.get(`${fixture}/control/events?domain=${domain}`)).json();
  const signUp = async (email: string) => {
    await page.goto(`/${slug}/join`);
    await page.locator('main form [name=email]').fill(email);
    await page.locator('main form [name=consent]').check();
    await pastMinimumFillTime(page);
    await page.locator('main form button[type=submit]').click();
    await expect(page).toHaveURL(new RegExp(`/${slug}/_forms/[0-9a-f-]+/thanks\\?back=%2Fjoin$`));
  };
  return { system, own, disown, set, received, signUp };
}

export async function exerciseCountedSignup(page: Page, baseURL: string) {
  const project = test.info().project.name;
  const stamp = Date.now().toString(36);
  const slug = `site-count-${project}`;
  const { own, disown, set, received, signUp } = await countingSite(page, slug);

  const counted = `count-${project}-${stamp}.example`;
  const down = `down-${project}-${stamp}.example`;
  const email = `counted-${stamp}@probe.test`;
  try {
    await own([counted, down]);
    await set(counted);
    await signUp(email);
    await expect.poll(async () => (await received(counted)).length, { timeout: 15_000 }).toBe(1);
    const [{ event, headers }] = (await received(counted)) as [Received];
    const primary = `http://${slug}.${process.env['PLATFORM_DOMAIN']!}:${new URL(baseURL).port}`;
    expect(event).toEqual({
      name: 'form.submitted',
      url: `${primary}/`,
      domain: counted,
      props: { kind: 'signup' },
    });
    expect(headers['user-agent']).toBe('Mycel (server event)');
    for (const header of ['x-forwarded-for', 'cookie', 'referer', 'origin'])
      expect(headers[header]).toBeUndefined();
    expect(JSON.stringify(event)).not.toContain(email);

    // Plausible down: the visitor still lands on the thanks page; the worker tries twice, no more.
    await set(down);
    await signUp(`down-${stamp}@probe.test`);
    await expect.poll(async () => (await received(down)).length, { timeout: 15_000 }).toBe(2);
    await page.waitForTimeout(1000);
    expect(await received(down)).toHaveLength(2);
    expect(await received(counted)).toHaveLength(1);
  } finally {
    await set(null);
    await disown([counted, down]);
  }
}

/**
 * One site never counts into another's statistics. Another tenant's verified domain is
 * refused; stored all the same, as a release before this rule could have, it puts no script on
 * the page and sends no event. The site's own domain counts, until its verification is withdrawn.
 */
export async function exerciseForeignSite(page: Page) {
  const project = test.info().project.name;
  const stamp = Date.now().toString(36);
  const slug = `site-foreign-${project}`;
  const { system, own, disown, set, received, signUp } = await countingSite(page, slug);
  const victim = await countingSite(page, `site-victim-${project}`);
  const theirs = `victim-${project}-${stamp}.example`;
  const ours = `own-${project}-${stamp}.example`;
  const tag = async () =>
    (await (await page.request.get(`/${slug}/join`)).text()).match(
      /<script[^>]*src="\/_site\/pageview\.js"[^>]*>/
    )?.[0];
  try {
    await victim.own([theirs]);
    await own([ours]);
    await expect(set(theirs)).rejects.toMatchObject({
      code: 'invalid_input',
      issues: [{ message: 'analytics.domain.not-own' }],
    });
    await withInvoker((_invoker, uow) =>
      uow.run(system, async (ctx) => {
        const { version } = await ctx.analyticsSettings.get();
        await ctx.analyticsSettings.update(version, { plausibleDomain: theirs });
      })
    );
    expect(await tag()).toBeUndefined();
    await signUp(`foreign-${stamp}@probe.test`);

    // The next signup arrives under the own domain; the worker has passed the first one by then.
    await set(ours);
    expect(await tag()).toContain(`data-domain="${ours}"`);
    await signUp(`own-${stamp}@probe.test`);
    await expect.poll(async () => (await received(ours)).length, { timeout: 15_000 }).toBe(1);
    expect(await received(theirs)).toEqual([]);

    await own([ours], null);
    expect(await tag()).toBeUndefined();
  } finally {
    await set(null);
    await disown([ours]);
    await victim.disown([theirs]);
  }
}
