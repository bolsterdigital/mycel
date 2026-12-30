// Boxes ticked while the edit screen is still starting: a dossier, an access tier, the newsletter
// and an author far down the list. Hydration takes over what was ticked, and a save keeps it next
// to what the article already had. The author keeps its row and the focus, because a list that
// sorts itself again at that moment takes the row away from under the pointer. All scripts are
// held, so every tick lands on the HTML the server sent.
// Rejected: a unit test of `earlyInput` alone, which cannot see that the screen hands its answer to
// a list, and a run of its own, which the run budget (scripts/e2e/shards.mjs) has no room for.
import { randomUUID } from 'node:crypto';
import { expect, type APIRequestContext, type Page } from '@playwright/test';
import { systemPrincipal, useCases } from '@mycel/core';
import { callApi } from '../api';
import { editorReady, openUnscripted, reloadsEditor } from '../editor';
import { tenantId, withInvoker } from '../invoker';

/** Far enough down that the row is out of the box until someone scrolls to it. */
const FAR = 60;

/** An article with one dossier and one tier, and a second of each to tick. */
async function seed(run: string) {
  const principal = systemPrincipal(await tenantId(), 'e2e-early-lists');
  return withInvoker(async (invoker) => {
    const create = async (slug: string, document: object) =>
      (
        await invoker.run(useCases.createItem, principal, {
          slug: `${slug}-${run}`,
          document: { defaultLocale: 'nl', locales: ['nl'], blocks: [], ...document } as never,
        })
      ).item.id;
    const dossier = (name: string) =>
      create(`vroeg-dossier-${name}`, {
        type: 'page',
        profile: 'dossier',
        title: { nl: `Dossier ${name} ${run}` },
      });
    const tier = async (name: string) =>
      (
        await invoker.run(useCases.createAccessTier, principal, {
          slug: `vroeg-${name}-${run}`,
          name: { nl: `Niveau ${name} ${run}` },
          kind: 'free',
          order: 1,
        })
      ).id;
    const dossiers = [await dossier('oud'), await dossier('nieuw')] as const;
    const tiers = [await tier('oud'), await tier('nieuw')] as const;
    const itemId = await create('vroeg-artikel', {
      type: 'article',
      title: { nl: `Vroeg aangevinkt ${run}` },
      dossiers: [{ itemId: dossiers[0] }],
      access: { level: 'tier', tierIds: [tiers[0]], teaser: 'lead' },
    });
    return { principal, itemId, dossiers, tiers };
  });
}

export async function exerciseEarlyLists(page: Page, request: APIRequestContext) {
  const { principal, itemId, dossiers, tiers } = await seed(randomUUID().slice(0, 8));
  const release = await openUnscripted(page, `/admin/probe/content/${itemId}`);
  // The tier sits in the closed Settings section, and is set without following the link there: the
  // browser returns to a followed fragment once the page has loaded, which takes the focus along.
  await page
    .locator(`#tierIds-${tiers[1]}`)
    .evaluate((box: HTMLInputElement) => (box.checked = true));
  await page.locator(`#dossier-${dossiers[1]}`).check();
  await page.locator('#emailOn').check();
  const rows = page.locator('#authors [data-choice-list] input');
  const author = rows.nth(FAR);
  const authorId = await author.inputValue();
  await author.check();
  release();
  await editorReady(page);

  // Soft, so one run names every list that lost something.
  const now = expect.configure({ soft: true, timeout: 2000 });
  for (const id of dossiers) await now(page.locator(`#dossier-${id}`)).toBeChecked();
  for (const id of tiers) await now(page.locator(`#tierIds-${id}`)).toBeChecked();
  await now(page.locator('#emailOn')).toBeChecked();
  await now(author).toHaveValue(authorId);
  await now(author).toBeChecked();
  await now(author).toBeFocused();
  await now(author).toBeInViewport();
  await reloadsEditor(page, () =>
    page.getByRole('button', { name: 'Opslaan', exact: true }).click()
  );
  await expect(page).toHaveURL(/\?saved/);
  const { revision } = await callApi(request, 'content.item.get', { itemId });
  const { document } = revision;
  expect(document.dossiers.map((d: { itemId: string }) => d.itemId).sort()).toEqual(
    [...dossiers].sort()
  );
  expect([...document.access.tierIds].sort()).toEqual([...tiers].sort());
  expect(document.authorIds).toEqual([authorId]);
  expect(document.delivery.email).toBeDefined();
  // Past eight dossiers every edit screen of the site gets a search with a status line of its own.
  await withInvoker(async (invoker) => {
    for (const id of dossiers) await invoker.run(useCases.deleteItem, principal, { itemId: id });
  });
}
