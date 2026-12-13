// Exercise the normal editor and both public states with the same published page.
import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { systemPrincipal, useCases } from '@mycel/core';
import { testTenant } from '@mycel/db/testing';
import { asOwner, withInvoker } from '../invoker';
import { login } from '../login';
import { editorReady, reloadsEditor } from '../editor';
import { openPublication } from '../publication';
import { NARROW, layoutGate, setTextSize } from '../layout';
import { expectNoAxeViolations } from '../axe';
import { isA11y } from '../project';

export async function exerciseVacancy(page: Page) {
  const title = 'Redacteur ' + randomUUID().slice(0, 8);
  const tenantSlug = 'vacancy-' + randomUUID().slice(0, 8);
  const tenant = await asOwner((owner) =>
    testTenant(owner, tenantSlug, {
      name: 'Vacancies',
      locales: ['nl', 'en'],
      platformDomain: process.env['PLATFORM_DOMAIN']!,
    })
  );
  const principal = systemPrincipal(tenant.id, 'e2e');
  const email = tenantSlug + '@probe.test';
  await withInvoker((invoker) =>
    invoker.run(useCases.inviteMember, principal, { email, capabilities: ['tenant:admin'] })
  );
  const org = await withInvoker((invoker) =>
    invoker.run(useCases.createPerson, principal, {
      kind: 'organisation',
      slug: 'employer-' + randomUUID(),
      name: 'A vacancy newsroom',
      bio: { nl: 'Een lokale redactie.' },
      links: [{ kind: 'website', label: 'Website', url: 'https://example.org/newsroom' }],
    })
  );
  await login(page, '/admin/' + tenantSlug + '/site', email, {
    'accept-language': 'en',
  });
  const settings = page.locator('section[aria-labelledby="site-vacancy-facets-title"]');
  await settings.locator('[name="sectors"]').fill('news');
  await settings.locator('[name="sectors.0.nl"]').fill('Journalistiek');
  await settings.locator('[name="regions"]').fill('west');
  await settings.locator('[name="regions.0.nl"]').fill('West');
  await settings.getByRole('button', { name: 'Save', exact: false }).click();
  await expect(settings.locator('[name="sectors"]').first()).toHaveValue('news');
  if (isA11y()) {
    await page.setViewportSize(NARROW);
    await setTextSize(page, '200%');
    await layoutGate(
      page,
      'vacancy-facet-settings',
      'section[aria-labelledby="site-vacancy-facets-title"]'
    );
    await page.screenshot({
      path: test.info().outputPath('vacancy-settings-320-200.png'),
      fullPage: true,
    });
    await page.setViewportSize({ width: 1280, height: 900 });
  }
  await page.goto('/admin/' + tenantSlug + '/content?type=page&profile=vacancy');
  await page.getByRole('button', { name: 'New vacancy', exact: true }).first().click();
  await editorReady(page);
  const editor = page.url();
  await page.locator('[name="title.nl"]').fill(title);
  await page.locator('[name="lead.nl"]').fill('Schrijf over de Rotterdamse gemeenteraad.');
  await page.locator('[name="vacancy.location.nl"]').fill('Rotterdam');
  await page.locator('[name="vacancy.country"]').fill('NL');
  await page.locator('[name="vacancy.organisationId"]').selectOption(org.id);
  await page.locator('[name="vacancy.sector0"]').selectOption('news');
  await page.locator('[name="vacancy.region"]').selectOption('west');
  await page.locator('[name="vacancy.education"]').selectOption('hbo');
  await page.locator('[name="vacancy.contract"]').selectOption('fixed-term');
  await page.locator('[name="vacancy.salaryMin"]').fill('3000');
  await page.locator('[name="vacancy.salaryMax"]').fill('3750.50');
  await page.locator('[name="vacancy.period"]').selectOption('month');
  await page.locator('[name="vacancy.applyEmail"]').fill('vacature@example.org');
  if (isA11y()) {
    await page.setViewportSize(NARROW);
    await setTextSize(page, '200%');
    await layoutGate(page, 'vacancy-fields', 'fieldset:has([name="vacancy.country"])');
    await page.screenshot({
      path: test.info().outputPath('vacancy-fields-320-200.png'),
      fullPage: true,
    });
    await page.setViewportSize({ width: 1280, height: 900 });
  }
  const publish = async () => {
    await reloadsEditor(page, () =>
      page.getByRole('button', { name: 'Save', exact: true }).first().click()
    );
    await openPublication(page);
    await reloadsEditor(page, () =>
      page
        .locator('#publication-nl')
        .getByRole('button', { name: /^Publish(?: changes)?$/ })
        .click()
    );
  };
  await publish();
  const path = '/' + tenantSlug + '/' + title.toLowerCase().replace(' ', '-');
  await page.goto(path);
  const salary = '€\u00a03.000,00–€\u00a03.750,50 Per maand';
  await expect(page.getByRole('heading', { name: 'Over A vacancy newsroom' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Website A vacancy newsroom' })).toHaveAttribute(
    'href',
    'https://example.org/newsroom'
  );
  await expect(page.locator('main')).toContainText('Journalistiek');
  await expect(page.locator('main')).toContainText('West');
  await expect(page.locator('main')).toContainText('HBO');
  await expect(page.locator('main')).toContainText(salary);
  const apply = page.getByRole('link', { name: 'Solliciteer', exact: true });
  await expect(apply).toHaveAttribute('href', 'mailto:vacature@example.org');
  const centeredApply = async () => {
    const facts = (await page.locator('.page-event').boundingBox())!;
    const button = (await apply.boundingBox())!;
    expect(Math.abs(button.x + button.width / 2 - (facts.x + facts.width / 2))).toBeLessThan(2);
    expect(button.width).toBeGreaterThanOrEqual(44);
    expect(button.height).toBeGreaterThanOrEqual(44);
  };
  await centeredApply();
  expect(
    JSON.parse(await page.locator('script[type="application/ld+json"]').innerText())
  ).toMatchObject({
    '@type': 'JobPosting',
    title,
    jobLocation: { address: { addressCountry: 'NL' } },
    baseSalary: {
      currency: 'EUR',
      value: { minValue: 3000, maxValue: 3750.5, unitText: 'MONTH' },
    },
  });
  if (isA11y()) {
    await expectNoAxeViolations(page);
    await page.setViewportSize(NARROW);
    await setTextSize(page, '200%');
    await centeredApply();
    await layoutGate(page, 'vacancy-facts', 'main');
    await page.screenshot({
      path: test.info().outputPath('vacancy-facts-320-200.png'),
      fullPage: true,
    });
  }
  const markdown = await (await page.request.get(path + '?format=md')).text();
  expect(markdown).toContain('Rotterdam');
  expect(markdown).toContain(salary);
  const llms = await (await page.request.get('/' + tenantSlug + '/llms.txt')).text();
  const entry = llms.split('\n- [').find((item) => item.startsWith(`${title}](`));
  expect(entry).toContain(`Salaris: ${salary}`);
  await page.goto(editor);
  await page.locator('[name="vacancy.closesOn"]').fill('2020-01-04');
  await publish();
  await page.goto(path);
  await expect(page.locator('main')).toContainText('5 januari 2020');
  await expect(page.getByRole('link', { name: 'Solliciteer', exact: true })).toHaveCount(0);
  await expect(page.locator('meta[name=robots]')).toHaveAttribute('content', /noindex/);
  await expect(
    page.locator('script[type="application/ld+json"]').filter({ hasText: 'JobPosting' })
  ).toHaveCount(0);
}
