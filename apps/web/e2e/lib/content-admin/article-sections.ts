// An article in several sections (ADR 012 rule 1, MY-430): the editor picks the one a card names
// and ticks the others, with and without JavaScript, and the published article links them all.
// Long names, because a line of five is where a narrow screen and large text go wrong.

import { expect, type APIRequestContext, type Page } from '@playwright/test';
import { systemPrincipal, useCases } from '@mycel/core';
import { test } from '../evidence/page';
import { callApi } from '../api';
import { expectNoAxeViolations } from '../axe';
import { editorReady, reloadsEditor } from '../editor';
import { tenantId, withInvoker } from '../invoker';
import { NARROW, layoutGate, setTextSize } from '../layout';
import { isA11y } from '../project';

const NAMES = [
  ['Achtergrond en onderzoek', 'Background and research'],
  ['Klimaat, water en biodiversiteit', 'Climate, water and biodiversity'],
  ['Opinie', 'Opinion'],
  ['Gemeenschapsontwikkeling in de wijk', 'Community development in the district'],
  ['Verenigingsnieuws', 'News from the association'],
  ['Zesde', 'Sixth'],
] as const;

export async function exerciseArticleSections(
  page: Page,
  request: APIRequestContext,
  run: string
): Promise<void> {
  // Short enough to leave the names their own length, and no other run's.
  const mark = run.slice(-4);
  const sections: { id: string; slug: string; nl: string; en: string }[] = [];
  for (const [i, [nl, en]] of NAMES.entries()) {
    const slug = `${run}-s${i}`;
    const title = { nl: `${nl} ${mark}`, en: `${en} ${mark}` };
    const { id } = await callApi<{ id: string }>(request, 'content.section.create', {
      slug,
      title,
    });
    sections.push({ id, slug, ...title });
  }
  const { item } = await callApi<{ item: { id: string } }>(request, 'content.item.create', {
    slug: `${run}-stuk`,
    document: {
      type: 'article',
      title: { nl: `Rubriekenstuk ${run}`, en: `Sections piece ${run}` },
      lead: { nl: 'Een stuk in meer rubrieken.', en: 'A piece in several sections.' },
      defaultLocale: 'nl',
      locales: ['nl', 'en'],
      blocks: [],
    },
  });
  const stored = async () =>
    (
      await callApi<{ revision: { id: string; document: { sectionIds: string[] } } }>(
        request,
        'content.item.get',
        { itemId: item.id }
      )
    ).revision;
  const publish = async () => {
    const principal = systemPrincipal(await tenantId(), 'e2e');
    const revisionId = (await stored()).id;
    for (const locale of ['nl', 'en'])
      await withInvoker((invoker) =>
        invoker.run(useCases.publishItem, principal, { itemId: item.id, revisionId, locale })
      );
  };
  const edit = `/admin/probe/content/${item.id}?locale=nl`;
  const save = () =>
    reloadsEditor(page, () => page.getByRole('button', { name: 'Opslaan' }).click());
  const also = page.getByRole('group', { name: 'Ook in deze rubrieken' });
  const box = (i: number) => also.getByLabel(sections[i]!.nl, { exact: true });
  const ids = (...of: number[]) => of.map((i) => sections[i]!.id);
  const shot = (name: string) =>
    page.screenshot({
      path: test.info().outputPath(`sections-${name}-${test.info().project.name}.png`),
      fullPage: true,
    });

  await page.goto(edit);
  await editorReady(page);
  await page.locator('#sectionId').selectOption(sections[1]!.id);
  for (const i of [0, 2]) await box(i).check();
  await save();
  const [first, ...rest] = (await stored()).document.sectionIds;
  expect(first).toBe(sections[1]!.id);
  expect(rest.sort()).toEqual(ids(0, 2).sort());
  await expect(page.locator('#sectionId')).toHaveValue(first!);
  for (const i of [0, 2]) await expect(box(i)).toBeChecked();
  await publish();

  // The article links all three, the first in front; a search result names the first only.
  const links = page.locator('.page-meta .section-link');
  await page.goto(`/probe/articles/${run}-stuk`);
  await expect(links).toHaveCount(3);
  await expect(links.first()).toHaveText(sections[1]!.nl);
  for (const i of [0, 1, 2])
    await expect(links.getByText(sections[i]!.nl, { exact: true })).toHaveAttribute(
      'href',
      `/probe/sections/${sections[i]!.slug}`
    );
  await page.goto(`/probe/search?q=${encodeURIComponent(`Rubriekenstuk ${run}`)}`);
  const main = page.locator('main');
  await expect(main.getByRole('link', { name: sections[1]!.nl })).toBeVisible();
  await expect(main.getByRole('link', { name: sections[0]!.nl })).toHaveCount(0);

  // A sixth is refused at the boxes and keeps every tick; without it the save goes through.
  await page.goto(edit);
  await editorReady(page);
  for (const i of [3, 4, 5]) await box(i).check();
  await save();
  const alert = page.getByRole('alert');
  await expect(alert).toContainText('hooguit vijf rubrieken');
  await expect(alert.locator('a[href="#alsoSections"]')).toBeVisible();
  for (const i of [0, 2, 3, 4, 5]) await expect(box(i)).toBeChecked();
  await expectNoAxeViolations(page);
  await box(5).uncheck();
  await save();
  expect((await stored()).document.sectionIds.slice().sort()).toEqual(ids(0, 1, 2, 3, 4).sort());

  await publish();
  if (isA11y()) {
    await also.scrollIntoViewIfNeeded();
    await shot('edit-1280');
  }
  for (const locale of ['nl', 'en'] as const) {
    // Another address than the visit above, which the browser may still hold.
    await page.goto(`/probe/${locale === 'en' ? 'en/' : ''}articles/${run}-stuk?five`);
    await expect(links).toHaveCount(5);
    await expect(links.first()).toHaveText(sections[1]![locale]);
    if (isA11y()) await shot(`${locale}-1280`);
    const before = page.viewportSize()!;
    await page.setViewportSize(NARROW);
    await expectNoAxeViolations(page);
    if (isA11y()) await shot(`${locale}-320`);
    await setTextSize(page, '200%');
    await layoutGate(page, `five sections in ${locale} at 200%`, '.page-meta');
    if (isA11y()) await shot(`${locale}-320-200`);
    await page.setViewportSize(before);
  }
  await page.setViewportSize(NARROW);
  await page.goto(edit);
  await setTextSize(page, '200%');
  await layoutGate(page, 'the section boxes at 320 px and 200%', '#alsoSections');
  if (isA11y()) await shot('edit-320-200');
}
