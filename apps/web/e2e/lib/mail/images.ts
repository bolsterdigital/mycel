// A chart in a mail, from the preview to the address the image keeps (ADR 042 rule 2 as amended), in
// both projects: the preview's frame draws both charts of the article, the test mail names one image
// per chart on the site itself, and `/_mail` serves it to anyone with an ETag. The same 404 answers for
// another site and while the article is in the trash or restricted. Which mail gets which image is
// in the core suites (`mailing/edition.test.ts`, `mailing/images.test.ts`); this proves the real
// drawing, the worker and the route.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, request, type Page } from '@playwright/test';
import { BLOCK_DEFINITIONS, systemPrincipal, useCases } from '@mycel/core';
import { testTenant } from '@mycel/db/testing';
import { expectNoAxeViolations } from '../axe';
import { NARROW, TEXT_SIZES, layoutGate, setTextSize } from '../layout';
import { login } from '../login';
import { isA11y } from '../project';
import { asOwner, tenantId, withInvoker } from '../invoker';

const chart = (name: string) => ({
  type: 'chart',
  version: BLOCK_DEFINITIONS.chart.version,
  props: BLOCK_DEFINITIONS.chart.examples.find((e) => e.name === name)!.props,
});

/** The widest table a phone of 320 px holds: three series, each named by a long word. */
const threeSeries = {
  ...chart('chart-line'),
  props: {
    ...chart('chart-line').props,
    table: {
      columns: [
        { nl: 'Jaar', en: 'Year' },
        { nl: 'Energiebesparing', en: 'Energy saving' },
        { nl: 'Woningbouw', en: 'Housing' },
        { nl: 'Handtekeningen', en: 'Signatures' },
      ],
      rows: [
        [{ nl: '2024', en: '2024' }, 2568, 3852, 5136],
        [{ nl: '2025', en: '2025' }, 5136, 7704, 10272],
        [{ nl: '2026', en: '2026' }, 7704, 11556, 15408],
      ],
    },
  },
};

async function testMail(subject: string): Promise<{ html: string; text: string }> {
  const dir = process.env['MAIL_SPOOL_DIR'];
  if (!dir) throw new Error('MAIL_SPOOL_DIR is not set; run through scripts/e2e/e2e.mjs');
  const found = () =>
    readdirSync(dir)
      .map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')))
      .filter((m) => m.subject === subject);
  await expect.poll(() => found().length, { timeout: 30_000, message: subject }).toBe(1);
  return found()[0];
}

export async function exerciseMailImages(page: Page, project: string) {
  const stamp = `${project}-${Date.now().toString(36)}`;
  const system = systemPrincipal(await tenantId(), 'e2e');
  const subject = `Grafieken ${stamp}`;
  const document = {
    type: 'article' as const,
    defaultLocale: 'nl',
    locales: ['nl', 'en'],
    // A word, an address and a table wider than a phone: `fits-a-phone.ts` measures the test mail.
    title: { nl: `Gemeenteraadsverkiezingen ${stamp}`, en: subject },
    lead: {
      nl: `Twee grafieken, zie https://example.org/${'a1b2c3d4'.repeat(8)}`,
      en: 'Two charts.',
    },
    blocks: [threeSeries, chart('chart-bars')],
    delivery: { web: true, email: { listId: 'newsletter', subject: { nl: subject, en: subject } } },
  };
  const id = await withInvoker(async (invoker) => {
    const { item, revision } = await invoker.run(useCases.createItem, system, {
      slug: `grafieken-${stamp}`,
      document: document as never,
    });
    await invoker.run(useCases.publishItem, system, {
      itemId: item.id,
      revisionId: revision.id,
      locale: 'nl',
    });
    return item.id;
  });

  // The preview draws both, each above its table, and fits a phone at 200% text.
  await login(page, `/admin/probe/content/${id}/email`);
  const frame = page.frameLocator('iframe');
  const drawn = frame.getByRole('img');
  await expect(drawn).toHaveCount(2);
  for (const img of await drawn.all()) {
    await expect.poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBe(1200);
    await expect(img).toHaveAttribute('alt', /Bron: /);
  }
  if (isA11y()) await expectNoAxeViolations(page, { label: 'e-mail preview with charts' });
  for (const size of TEXT_SIZES) {
    await page.setViewportSize(NARROW);
    await setTextSize(page, size);
    await layoutGate(page, `e-mail preview with charts at 320px, ${size}`, 'main');
  }

  // The test mail: an address on the site per chart, the table and the link still under it.
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/admin/probe/content/${id}?locale=nl`);
  await page.getByRole('button', { name: 'Test naar mij sturen' }).click();
  const mail = await testMail(`[Test] ${subject}`);
  const images = [...mail.html.matchAll(/<img src="([^"]+)" alt="([^"]+)"/g)];
  expect(images).toHaveLength(2);
  expect(new Set(images.map((m) => m[1])).size).toBe(2);
  const [src] = images.map((m) => m[1]!);
  expect(src).toMatch(/^https?:\/\/[^"]+\/_mail\/[0-9a-f-]{36}\.png$/);
  expect(mail.html.match(/<th scope="col"/g)?.length).toBeGreaterThan(3);
  expect(mail.html.match(/#block-[^"]+"/g)).toHaveLength(2);
  expect(mail.text).not.toContain('_mail');

  // The image, as a mail client without a session asks for it.
  const client = await request.newContext();
  const get = async (url: string, headers: Record<string, string> = {}) => {
    const answer = await client.get(url, { headers });
    return { status: answer.status(), headers: answer.headers(), bytes: await answer.body() };
  };
  const res = await get(src!);
  expect(res.status).toBe(200);
  expect(res.headers['content-type']).toBe('image/png');
  expect(res.headers['cache-control']).toBe('public, max-age=86400');
  expect([...res.bytes.subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
  expect((await get(src!, { 'if-none-match': res.headers['etag']! })).status).toBe(304);

  const gone = async (url: string, why: string) => {
    const answer = await get(url);
    expect(answer.status, why).toBe(404);
    expect(answer.headers['cache-control'], why).toBe('no-store');
    expect(answer.bytes.length, why).toBe(0);
  };
  const other = await asOwner((owner) => testTenant(owner, `mail-${stamp}`));
  // The same path on another site's own hostname.
  const elsewhere = src!.replace('//probe.', `//${other.slug}.`);
  expect(elsewhere).not.toBe(src);
  await gone(elsewhere, 'another site');

  await withInvoker((invoker) => invoker.run(useCases.deleteItem, system, { itemId: id }));
  await gone(src!, 'in the trash');
  await withInvoker((invoker) => invoker.run(useCases.restoreItem, system, { itemId: id }));
  const restored = await get(src!);
  expect(restored.status).toBe(200);
  expect(restored.bytes.equals(res.bytes)).toBe(true);

  await withInvoker(async (invoker) => {
    const { item } = await invoker.run(useCases.getItem, system, { itemId: id });
    const { revision } = await invoker.run(useCases.updateItem, system, {
      itemId: id,
      baseRevisionId: item.latestRevisionId,
      document: { ...document, access: { level: 'members', teaser: 'lead' } } as never,
    });
    await invoker.run(useCases.publishItem, system, {
      itemId: id,
      revisionId: revision.id,
      locale: 'nl',
    });
  });
  await gone(src!, 'restricted');
  await client.dispose();
}
