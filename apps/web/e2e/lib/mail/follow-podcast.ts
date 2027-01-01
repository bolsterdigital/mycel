// Following a podcast by mail, in both projects, so it also runs without JavaScript: the panel on
// the podcast's screen, the form on the podcast's page, a visitor who signs up and confirms, and one
// mail for an episode that stands in a followed section on the same list as well. The panel, the
// form and the announcement are those of a section (`follow.ts`), whose refusals, correction and
// test are proved there; who hears of what is core's (`mailing/follow.test.ts`).
import { expect, type Page } from '@playwright/test';
import { EXAMPLE_IDS, systemPrincipal, useCases } from '@mycel/core';
import { probeForm } from '@mycel/core/testing';
import { pastMinimumFillTime } from '../form';
import { ADMIN, login } from '../login';
import { isA11y } from '../project';
import { tenantId, withInvoker } from '../invoker';
import { narrowGate, spooled } from './follow';

export async function exerciseFollowPodcast(page: Page, project: string) {
  const run = `${project}-${Date.now().toString(36)}`;
  const slug = `volgpod-${run}`;
  const title = `Volgpodcast ${run}`;
  const formId = crypto.randomUUID();
  const system = systemPrincipal(await tenantId(), 'e2e');
  const { podcastId, sectionId } = await withInvoker(async (invoker, uow) => {
    const list = `volgpod-e2e-${run}`;
    await uow.run(system, (ctx) =>
      ctx.forms.insert({ ...probeForm(formId), list, name: { nl: `Volgpod ${run}` } })
    );
    const { id, updatedAt } = await invoker.run(useCases.createPodcast, system, {
      slug,
      title: { nl: title, en: title },
      category: 'News',
    });
    await invoker.run(useCases.publishPodcast, system, { podcastId: id, baseUpdatedAt: updatedAt });
    const section = await invoker.run(useCases.createSection, system, {
      slug,
      title: { nl: `Rubriek ${run}` },
    });
    await invoker.run(useCases.updateFollow, system, {
      sectionId: section.id,
      formId,
      enabled: true,
    });
    return { podcastId: id, sectionId: section.id };
  });

  await login(page, `/admin/probe/podcasts/${podcastId}`, ADMIN, { 'accept-language': 'nl' });
  const panel = page.locator('#follow-by-mail');
  await panel.getByLabel('Aanmeldformulier').selectOption(formId);
  await panel.getByLabel('Volgers mailen bij een nieuwe aflevering').check();
  await panel.getByRole('button', { name: 'Opslaan' }).click();
  await expect(panel).toContainText('een mail bij elke nieuwe aflevering van deze podcast');
  await panel.getByRole('button', { name: 'Volgen per mail aanzetten' }).click();
  await expect(panel).toContainText('Aan sinds');
  if (isA11y()) await narrowGate(page, `follow-podcast-admin-${project}`);

  const visitor = `podvolger-${run}@example.org`;
  await page.goto(`/probe/podcasts/${slug}`);
  const follow = page.getByRole('region', { name: 'Volg per mail' });
  if (isA11y()) await narrowGate(page, `follow-podcast-page-${project}`);
  await follow.getByLabel('E-mailadres').fill(visitor);
  await follow.getByLabel(/Ja, ik wil de nieuwsbrief ontvangen/).check();
  await pastMinimumFillTime(page);
  await follow.getByRole('button', { name: 'Aanmelden' }).click();
  await expect(page).toHaveURL(new RegExp(`/podcasts/${slug}\\?followed$`));
  await expect(page.getByRole('status')).toHaveText(
    'Bedankt! Check je mailbox en bevestig je inschrijving.'
  );
  await expect.poll(() => spooled(visitor).length, { timeout: 15_000 }).toBe(1);
  await page.goto(/https?:\/\/\S+\/confirm\?token=\S+/.exec(spooled(visitor)[0]!.text)![0]);
  await page.getByRole('button', { name: 'Bevestig mijn inschrijving' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Je bent aangemeld' })).toBeVisible();

  const headline = `Eerste aflevering ${run}`;
  await withInvoker(async (invoker) => {
    const { item, revision } = await invoker.run(useCases.createItem, system, {
      slug: `aflevering-${slug}`,
      document: {
        type: 'article',
        defaultLocale: 'nl',
        locales: ['nl'],
        title: { nl: headline },
        lead: { nl: 'Een gesprek aan het water.' },
        sectionIds: [sectionId],
        podcast: { kind: 'episode', podcastId },
        blocks: [{ id: 'film', type: 'video', version: 1, props: { videoId: EXAMPLE_IDS.video } }],
      } as never,
    });
    await invoker.run(useCases.publishItem, system, {
      itemId: item.id,
      revisionId: revision.id,
      locale: 'nl',
    });
  });
  const told = () =>
    spooled(visitor)
      .map((mail) => mail.subject)
      .filter((subject) => subject.endsWith(headline));
  await expect.poll(told, { timeout: 20_000 }).toEqual([`${title}: ${headline}`]);
  // Both announcements were decided in one transaction, so the panel's line says no second follows.
  await page.goto(`/admin/probe/podcasts/${podcastId}`);
  await expect(panel).toContainText(`Laatste aankondiging: ${headline}`);
  await expect(panel).toContainText('1 bevestigde volger');
}
