// The result of a campaign: from the campaign list to the count against the goal, the
// course with its people without a date, how they arrived, another period by link, and the
// numbers behind the fold.
// Links and a native fold, so both projects walk it. An author, who reads no supporters, gets the
// total and a sentence instead of the course. Core (`campaigns/result.test.ts`) proves the
// counting and `packages/mcp/src/campaign-result.test.ts` that every surface shows this number;
// this proves the screen hands it over. The fixture is this flow's own campaign.
import { expect, type Page } from '@playwright/test';
import { SupporterEvent, ingest, systemPrincipal, useCases } from '@mycel/core';
import { expectNoAxeViolations } from '../axe';
import { tenantId, withInvoker } from '../invoker';
import { NARROW, TEXT_SIZES, layoutGate, setTextSize } from '../layout';
import { login } from '../login';
import { isA11y } from '../project';

const DAY = 86_400_000;

export async function exerciseCampaignResult(page: Page, dutchEditor: string, author: string) {
  const stamp = crypto.randomUUID().slice(0, 8);
  const title = `Resultaatpetitie ${stamp}`;
  const campaignId = await withInvoker(async (invoker, uow) => {
    const principal = systemPrincipal(await tenantId(), 'e2e');
    const campaign = await invoker.run(useCases.composeCampaign, principal, {
      kind: 'petition',
      title: { nl: title, en: title },
      defaultLocale: 'nl',
      locales: ['nl', 'en'],
      slug: `result-${stamp}`,
      goal: { target: 500, milestones: [] },
    });
    await invoker.run(useCases.updateCampaign, principal, {
      campaignId: campaign.id,
      baseUpdatedAt: campaign.updatedAt,
      startingCount: 92,
    });
    // Two in the last month and nine long before it: only the whole campaign holds those. Ten of
    // the eleven arrived from somewhere known, enough to show how.
    for (const [i, daysAgo] of [2, 3, ...Array<number>(9).fill(60)].entries()) {
      const ref = crypto.randomUUID();
      await uow.run(principal, (ctx) =>
        ingest(
          ctx,
          SupporterEvent.parse({
            schema: 'wings.supporter-event.v1',
            id: `result-${ref}`,
            type: 'petition.signed',
            email: `resultaat-${stamp}-${i}@deelname.example`,
            occurred_at: new Date(Date.now() - daysAgo * DAY).toISOString(),
            source: 'mycel',
            source_site: 'urn:mycel:e2e',
            source_ref: `submission:${ref}`,
            props: {
              campaign_id: campaign.id,
              ...(i ? { arrival: { class: i < 8 ? 'search' : 'social' } } : {}),
            },
          })
        )
      );
    }
    return campaign.id;
  });
  const address = `/admin/probe/campaigns/${campaignId}/result`;

  await page.setViewportSize(NARROW);
  await login(page, '/admin/probe/campaigns');
  await page
    .getByRole('row')
    .filter({ hasText: title })
    .getByRole('link', { name: '103 of 500', exact: true })
    .click();
  await expect(page).toHaveURL(new RegExp(`${address}$`));

  const total = page.getByRole('region', { name: 'Count now' });
  await expect(total.locator('.figure')).toHaveText(/^\s*103\s+/);
  await expect(total.getByRole('progressbar')).toHaveJSProperty('value', 103);
  await expect(total.locator('#result-goal')).toHaveText('20% of the goal of 500');
  const course = page.getByRole('region', { name: 'Over time' });
  const inPeriod = course.getByRole('definition');
  await expect(inPeriod).toHaveText('11');
  await expect(course.getByText('92 participants in the count have no date')).toBeVisible();
  // The probe site records none now; what it has is shown, and adds up to the count.
  const arrival = page.getByRole('region', { name: 'Arrival', exact: true });
  await expect(arrival.getByText('This site does not record arrivals now.')).toBeVisible();
  await expect(arrival.getByRole('row')).toHaveText([
    /Arrival\s*Participants\s*Share/,
    /Search engine\s*7\s*7%/,
    /Social network\s*3\s*3%/,
    /Unknown\s*93\s*90%/,
  ]);

  if (isA11y()) {
    await course.locator('summary').click();
    await expectNoAxeViolations(page, { label: 'campaign result' });
    for (const text of TEXT_SIZES) {
      await setTextSize(page, text);
      await layoutGate(page, `campaign result at ${text}`, 'main');
    }
    await setTextSize(page, '100%');
  }

  await course.getByRole('link', { name: '30 days', exact: true }).click();
  await expect(page).toHaveURL(/\?period=30$/);
  await expect(course.getByRole('link', { name: '30 days', exact: true })).toHaveAttribute(
    'aria-current',
    'page'
  );
  await expect(inPeriod).toHaveText('2');
  await expect(total.locator('.figure')).toHaveText(/^\s*103\s+/);
  await course.locator('summary').click();
  await expect(course.getByRole('row')).toHaveCount(31);

  // The Dutch words are other lengths; the same screen at every text size, in a browser that asks
  // for Dutch, which is what an operator's first sign-in keeps.
  if (isA11y()) {
    const context = await page.context().browser()!.newContext({ locale: 'nl', viewport: NARROW });
    const dutch = await context.newPage();
    await login(dutch, address, dutchEditor, { 'accept-language': 'nl' });
    await expect(dutch.getByRole('link', { name: 'Hele campagne', exact: true })).toBeVisible();
    for (const text of TEXT_SIZES) {
      await setTextSize(dutch, text);
      await layoutGate(dutch, `campagneresultaat at ${text}`, 'main');
    }
    await context.close();
  }

  await page.context().clearCookies();
  await login(page, address, author);
  await expect(total.locator('.figure')).toHaveText(/^\s*103\s+/);
  await expect(course.getByText('Only someone who may view supporters')).toBeVisible();
  await expect(course.locator('svg, table')).toHaveCount(0);
  await expect(arrival).toHaveCount(0);
}
