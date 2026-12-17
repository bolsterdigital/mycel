// The same definition has one confirmation path, even when different pages or the pre-footer
// place it. A private body, a draft and another locale do not make a public placement.

import { expect, type Page } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import {
  ingest,
  SupporterEvent,
  systemPrincipal,
  useCases,
  type ContentDocumentInput,
} from '@mycel/core';
import { closeTenantWork, testTenant } from '@mycel/db/testing';
import { expectNoAxeViolations } from '../axe';
import { asOwner, withInvoker } from '../invoker';
import { layoutGate, NARROW, setTextSize } from '../layout';
import { login } from '../login';
import { isA11y } from '../project';

export async function exerciseFormConfirmation(
  page: Page,
  baseURL: string,
  signInReader: (address: string) => Promise<void>
) {
  const site = `form-thanks-${randomBytes(4).toString('hex')}`;
  const domain = process.env['PLATFORM_DOMAIN']!;
  const { id } = await asOwner((owner) =>
    testTenant(owner, site, { locales: ['nl', 'en'], platformDomain: domain })
  );
  const principal = systemPrincipal(id, 'form-confirmation-e2e');
  const email = `${site}@probe.test`;
  const reader = `${site}-reader@probe.test`;
  const { a, b, teaser, first, second, zone } = await withInvoker(async (invoker, uow) => {
    await uow.run(principal, (ctx) =>
      ingest(
        ctx,
        SupporterEvent.parse({
          schema: 'wings.supporter-event.v1',
          id: site,
          type: 'newsletter.subscribed',
          email: reader,
          occurred_at: new Date().toISOString(),
          source: 'e2e',
          source_site: 'urn:e2e',
          source_ref: site,
          props: { list: 'news', confirmed: true },
        })
      )
    );
    await invoker.run(useCases.inviteMember, principal, { email, capabilities: ['tenant:admin'] });
    const createForm = async (label: string) => {
      const form = await invoker.run(useCases.createForm, principal, {
        kind: 'contact',
        name: { nl: label, en: label },
      });
      const { version } = await invoker.run(useCases.getFormForAuthoring, principal, {
        id: form.id,
      });
      await invoker.run(useCases.updateForm, principal, {
        baseVersion: version,
        value: {
          ...form,
          thankYou: { nl: `Ontvangen ${label}`, en: `Received ${label}` },
          minFillSeconds: 0,
        },
      });
      return form.id;
    };
    const formBlock = (formId: string): ContentDocumentInput['blocks'][number] => ({
      type: 'form',
      version: 1,
      props: { formId, variant: 'default', width: 'content' },
    });
    const a = await createForm('Alpha');
    const b = await createForm('Beta');
    const teaser = await createForm('Teaser');
    const create = async (
      slug: string,
      blocks: ContentDocumentInput['blocks'],
      extra: Partial<Extract<ContentDocumentInput, { type: 'page' }>> = {}
    ) => {
      const { item, revision } = await invoker.run(useCases.createItem, principal, {
        slug,
        document: {
          type: 'page',
          defaultLocale: 'nl',
          locales: ['nl', 'en'],
          title: { nl: slug, en: slug },
          blocks,
          ...extra,
        },
      });
      for (const locale of ['nl', 'en'])
        await invoker.run(useCases.publishItem, principal, {
          itemId: item.id,
          revisionId: revision.id,
          locale,
        });
      return { itemId: item.id, revisionId: revision.id };
    };
    const first = await create('first', [formBlock(a), formBlock(b)]);
    const second = await create('second', [formBlock(b), formBlock(a)]);
    await create(
      'members',
      [formBlock(teaser), { type: 'paywall', version: 1, props: {} }, formBlock(a)],
      { access: { level: 'members', teaser: 'marker' } }
    );
    const zone = await create('zone', [formBlock(a)], { profile: 'zone' });
    return { a, b, teaser, first, second, zone };
  });
  const href = (formId: string, prefix = '') => `${prefix}/_forms/${formId}/thanks`;
  const canonical = href(a);
  const post = async (source: string, formId: string) => {
    const form = page
      .locator('form')
      .filter({ has: page.locator(`[name="formId"][value="${formId}"]`) });
    await page.goto(source);
    const response = await page.request.post(source, {
      headers: { origin: new URL(source, baseURL).origin, accept: 'text/html' },
      form: {
        formId,
        _started: await form.locator('[name=_started]').inputValue(),
        website: 'bot',
      },
      maxRedirects: 0,
    });
    expect(response.status()).toBe(303);
    return response.headers()['location']!;
  };
  try {
    expect(await post(`/${site}/first`, b)).toBe(`/${site}${href(b)}?back=%2Ffirst`);
    expect(await post(`/${site}/second`, a)).toBe(`/${site}${canonical}?back=%2Fsecond`);
    expect((await page.request.get(`/${site}/first/thanks`)).status()).toBe(404);

    const host = new URL(baseURL);
    host.hostname = `${site}.${domain}`;
    const source = new URL('/en/first', host).href;
    expect(await post(source, a)).toBe(href(a, '/en') + '?back=%2Fen%2Ffirst');
    const response = await page.goto(new URL(href(a, '/en') + '?back=%2Fen%2Ffirst', host).href);
    expect(response?.headers()['x-robots-tag']).toBe('noindex');
    expect(response?.headers()['cache-control']).toBe('no-store');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'Thank you for your submission'
    );
    await expect(page.getByText('Received Alpha')).toBeVisible();
    const back = page.getByRole('link', { name: 'Back to the page' });
    await expect(back).toHaveAttribute('href', '/en/first');
    if (isA11y()) {
      await page.setViewportSize(NARROW);
      await setTextSize(page, '200%');
      await layoutGate(page, 'public thank-you page at 320 px and 200% text', 'main');
      await expect(back).toHaveCSS('text-decoration-line', 'underline');
      await expectNoAxeViolations(page);
      await back.focus();
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL(source);
      await page.setViewportSize({ width: 1280, height: 900 });
    }

    const publish = (itemId: string, published: boolean) =>
      withInvoker((invoker) =>
        published
          ? invoker.run(useCases.publishItem, principal, { ...first, locale: 'nl' })
          : invoker.run(useCases.unpublishItem, principal, { itemId, locale: 'nl' })
      );
    await publish(first.itemId, false);
    expect((await page.request.get(`/${site}${canonical}`)).status()).toBe(200);
    await publish(second.itemId, false);
    expect((await page.request.get(`/${site}${canonical}`)).status()).toBe(404);
    const members = new URL('/members', host).href;
    const privateConfirmation = `/members/thanks?form=${a}`;
    expect((await page.request.get(new URL(privateConfirmation, host).href)).status()).toBe(404);
    await page.goto(members);
    await expect(page.locator(`input[name="formId"][value="${a}"]`)).toHaveCount(0);
    const teaserForm = page
      .locator('form')
      .filter({ has: page.locator(`input[name="formId"][value="${teaser}"]`) });
    await teaserForm.getByLabel('E-mailadres').fill(`${site}-contact@probe.test`);
    const [receipt] = await Promise.all([
      page.waitForResponse((response) => response.url().includes(href(teaser))),
      teaserForm.locator('button[type="submit"]').click(),
    ]);
    const submissions = await withInvoker((invoker) =>
      invoker.run(useCases.listFormSubmissions, principal, { formId: teaser, limit: 10 })
    );
    expect(submissions.total).toBe(1);
    expect(receipt.status(), 'confirmation after one accepted submission').toBe(200);
    expect(receipt.headers()['cache-control']).toBe('no-store');
    expect(receipt.headers()['x-robots-tag']).toBe('noindex');
    await expect(page.getByText('Ontvangen Teaser')).toBeVisible();
    await page.locator('main a[href="/members"]').click();
    await page.locator('.reader-gate').getByRole('link', { name: 'Inloggen' }).click();
    await signInReader(reader);
    expect(await post(members, a)).toBe(privateConfirmation);
    const privatePage = await page.goto(new URL(privateConfirmation, host).href);
    expect(privatePage?.headers()['cache-control']).toBe('no-store');
    expect(privatePage?.headers()['x-robots-tag']).toBe('noindex');
    await expect(page.getByText('Ontvangen Alpha')).toBeVisible();
    expect((await page.request.get(new URL(canonical, host).href)).status()).toBe(404);
    await page.context().clearCookies({ name: 'mycel_reader' });
    expect((await page.request.get(`/${site}/en${canonical}`)).status()).toBe(200);
    await publish(first.itemId, true);
    expect((await page.request.get(`/${site}${canonical}`)).status()).toBe(200);

    await withInvoker(async (invoker) => {
      const navigation = await invoker.run(useCases.updateNavigation, principal, {
        baseRevisionId: null,
        document: {
          menus: [],
          placements: {
            main: null,
            actions: null,
            footer: [],
            legal: null,
            prefooter: { itemId: zone.itemId },
          },
        },
      });
      await invoker.run(useCases.publishNavigation, principal, {
        revisionId: navigation.revisionId!,
        locale: 'nl',
      });
    });
    await publish(first.itemId, false);
    expect(await post(`/${site}/members`, a)).toBe(`/${site}${canonical}?back=%2Fmembers`);
    const old = await page.request.get(`/${site}/members/thanks?form=${a}`);
    expect(old.status()).toBe(200);
    expect(old.url()).toContain(canonical);

    await login(page, `/admin/${site}/forms/${a}/settings/confirmations`, email);
    await expect(page.locator('#confirmations article[lang="nl"]')).toContainText(
      'Ontvangen Alpha'
    );
    await expect(page.locator('#confirmations article[lang="en"] a')).toHaveAttribute(
      'href',
      new URL(href(a, '/en'), host).href
    );
    if (isA11y()) {
      await page.setViewportSize(NARROW);
      await setTextSize(page, '200%');
      await layoutGate(page, 'form confirmation links at 320 px and 200% text', '#confirmations');
      await expectNoAxeViolations(page);
    }
  } finally {
    await asOwner((owner) => closeTenantWork(owner, [id]));
  }
}
