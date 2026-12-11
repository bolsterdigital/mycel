// Configure the closed list through the same form that an editor without JavaScript uses.
// Registry fixtures supply both vacancies before the browser visits either list.
import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { systemPrincipal, useCases } from '@mycel/core';
import { tenantId, withInvoker } from '../invoker';
import { editorReady, reloadsEditor } from '../editor';
import { NARROW, layoutGate, setTextSize } from '../layout';
import { login } from '../login';
import { isA11y } from '../project';
import { expectNoAxeViolations } from '../axe';

export async function exerciseVacancyIndex(page: Page) {
  const slug = 'vacatures-' + randomUUID();
  const principal = systemPrincipal(await tenantId(), 'e2e');
  await withInvoker(async (invoker) => {
    const { item, revision } = await invoker.run(useCases.createItem, principal, {
      slug,
      document: {
        type: 'page',
        defaultLocale: 'nl',
        locales: ['nl'],
        title: { nl: 'Vacatures' },
        blocks: [
          {
            type: 'overview',
            version: 1,
            props: { source: 'vacancy', limit: '24', order: 'oldest' },
          },
          { type: 'overview', version: 1, props: { layout: 'list', limit: '24' } },
        ],
      },
    });
    const id = revision.document.blocks[1]!.id;
    await login(page, `/admin/probe/content/${item.id}?block=${id}`);
    await editorReady(page);
    const field = (key: string) => page.locator(`[name="b.${id}.p.${key}"]`);
    await field('source').selectOption('vacancy');
    await field('vacancyState').selectOption('closed');
    if (isA11y()) {
      await page.setViewportSize(NARROW);
      await setTextSize(page, '200%');
      await layoutGate(page, 'vacancy-index-editor', 'main');
      await page.screenshot({
        path: test.info().outputPath('vacancy-index-editor-320-200.png'),
        fullPage: true,
      });
      await page.setViewportSize({ width: 1280, height: 900 });
    }
    await reloadsEditor(page, () =>
      page.getByRole('button', { name: 'Save', exact: true }).click()
    );
    const saved = await invoker.run(useCases.getItem, principal, { itemId: item.id });
    await invoker.run(useCases.publishItem, principal, {
      itemId: item.id,
      revisionId: saved.revision.id,
      locale: 'nl',
    });
    await page.goto('/probe/' + slug);
    const open = page.locator('.overview-cards');
    const closed = page.locator('.overview-list');
    const editor = open
      .locator('.overview-item')
      .filter({ has: page.getByRole('link', { name: 'Veldredacteur', exact: true }) });
    await expect(editor).toContainText('Otterdam');
    await expect(editor).toContainText('24–32');
    await expect(editor).toContainText('4 januari 2099');
    await expect(open.getByRole('link', { name: 'Oeveronderzoeker', exact: true })).toHaveCount(0);
    await expect(closed.getByRole('link', { name: 'Oeveronderzoeker', exact: true })).toBeVisible();
    await expect(closed.getByRole('link', { name: 'Veldredacteur', exact: true })).toHaveCount(0);
    if (isA11y()) {
      await expectNoAxeViolations(page);
      await page.setViewportSize(NARROW);
      await setTextSize(page, '200%');
      await layoutGate(page, 'vacancy-index', 'main');
      await page.screenshot({
        path: test.info().outputPath('vacancy-index-320-200.png'),
        fullPage: true,
      });
    }
  });
}
