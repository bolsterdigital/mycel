// How a visitor arrived, from the browser to the row (ADR 044 rules 4 to 7; docs/reference/
// analytics.md § Arrivals), on the site of the measurement flow once its administrator switched
// it on: a visitor from a search engine sends the form too soon, is refused, sends it again, and
// the submission holds the class. The page is never kept for the next visitor. The search term,
// the campaign value and the cookie planted in the request are in no table afterwards; the same search finds
// the address, so it does look. Core's `arrival.test.ts` has every class, and
// `packages/db/src/supporters/arrivals.test.ts` what happens to it from here.
import { expect, type Page } from '@playwright/test';
import { sql } from 'kysely';
import { useCases, type Principal } from '@mycel/core';
import { asOwner, withInvoker } from '../invoker';
import { pastMinimumFillTime } from '../form';
import { forwarded } from '../login';
import { isA11y } from '../project';

/** Every table with a row that has `text` anywhere in it. */
const tablesWith = (text: string) =>
  asOwner(async (owner) => {
    const { rows } = await sql<{ name: string }>`
      select c.oid::regclass::text as name from pg_class c
      where c.relkind in ('r', 'p') and not c.relispartition
        and c.relnamespace = 'public'::regnamespace`.execute(owner);
    const found: string[] = [];
    for (const { name } of rows) {
      const hit = await sql`
        select 1 from ${sql.raw(name)} t where t::text ilike ${`%${text}%`} limit 1`.execute(owner);
      if (hit.rows.length) found.push(name);
    }
    return found;
  });

/** A published page with a signup form on the site; `path` is its public address. */
async function signupPage(slug: string, system: Principal, stamp: string) {
  return withInvoker(async (invoker) => {
    const form = await invoker.run(useCases.createForm, system, { kind: 'signup' });
    const { item, revision } = await invoker.run(useCases.createItem, system, {
      slug: `herkomst-${stamp}`,
      document: {
        type: 'page',
        defaultLocale: 'nl',
        locales: ['nl'],
        title: { nl: 'Doe mee' },
        blocks: [{ id: 'form', type: 'signup-form', version: 1, props: { formId: form.id } }],
      },
    });
    await invoker.run(useCases.publishItem, system, {
      itemId: item.id,
      revisionId: revision.id,
      locale: 'nl',
    });
    return { path: `/${slug}/herkomst-${stamp}`, formId: form.id };
  });
}

export async function exerciseArrival(page: Page, slug: string, system: Principal) {
  const stamp = crypto.randomUUID().slice(0, 8);
  const { path, formId } = await signupPage(slug, system, stamp);
  const visitor = await page.context().browser()!.newContext({
    locale: 'nl-NL',
    javaScriptEnabled: isA11y(),
    extraHTTPHeaders: forwarded(),
  });
  const tab = await visitor.newPage();
  const arrival = tab.locator('input[name="_arrival"]');
  const email = `herkomst-${stamp}@example.org`;
  const term = `zoekterm${stamp}`;
  const campaign = `campagne${stamp}`;
  const cookie = `koekje${stamp}`;
  const { origin } = new URL(page.url());
  await visitor.addCookies([{ name: '_fbp', value: cookie, url: origin }]);
  try {
    await tab.goto(`${path}?utm_campaign=${campaign}`, { referer: 'https://t.co/x' });
    await expect(arrival).toHaveValue('tagged');
    const response = await tab.goto(path, { referer: `https://www.google.com/search?q=${term}` });
    expect(response!.headers()['cache-control']).toContain('no-store');
    await expect(arrival).toHaveValue('search');
    expect(await tab.content()).not.toContain(term);

    // Too soon: the page that comes back came from the site itself, and still knows.
    const form = tab.locator('form').filter({ has: arrival });
    await form.getByLabel('E-mailadres').fill(email);
    for (const box of await form.getByRole('checkbox').all()) await box.check();
    await form.getByRole('button').click();
    await expect(tab.getByRole('alert')).toBeVisible();
    await expect(arrival).toHaveValue('search');
    await pastMinimumFillTime(tab);
    await form.getByRole('button').click();
    await expect(tab).toHaveURL(/\/thanks/);

    const stored = await withInvoker(async (invoker, uow) => {
      const { submissions } = await invoker.run(useCases.listFormSubmissions, system, { formId });
      const ids = submissions.map((s) => s.id);
      return uow.run(system, async (ctx) => [...(await ctx.arrivals.of('submission', ids))]);
    });
    expect(stored.map(([, value]) => value)).toEqual([{ class: 'search' }]);
    expect(await tablesWith(email)).toContain('form_submissions');
    expect(await tablesWith(term)).toEqual([]);
    expect(await tablesWith(campaign)).toEqual([]);
    expect(await tablesWith(cookie)).toEqual([]);
  } finally {
    await visitor.close();
  }
  return path;
}
