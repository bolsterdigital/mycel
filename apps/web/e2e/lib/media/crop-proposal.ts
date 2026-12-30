// A crop asked for, looked at and taken, for the card image of an article and for a person's
// portrait: against the real server, worker and fake detector. Part of the alt-text flow of the
// assist spec, which already has a site with an image; a flow of its own would cost a run.
import { expect, test, type Page } from '@playwright/test';
import { useCases, type Invoker, type Principal } from '@mycel/core';
import { expectNoAxeViolations } from '../axe';
import { NARROW, layoutGate, setTextSize } from '../layout';

type InSite = <T>(action: (invoker: Invoker, principal: Principal) => Promise<T>) => Promise<T>;

const LINK = { name: /^(Uitsnede laten voorstellen|Suggest a crop)$/ };
const REQUEST = { name: /^(Suggestie vragen|Request suggestion)$/ };
const ACCEPT = { name: /^(Uitsnede overnemen|Accept crop)$/ };

/** Opens the crop fold of one picker and gives the link in it. */
async function openFold(page: Page, picker: string) {
  const fold = page.locator(`[data-image-placement][data-picker="${picker}"]`);
  // The fold sits in the panel of its picker, which a script may keep in a tab of its own.
  await expect(fold).toBeAttached();
  await fold.evaluate((el: HTMLDetailsElement) => (el.open = true));
  return fold.getByRole('link', { ...LINK, includeHidden: true });
}

export async function exerciseCropProposal(
  page: Page,
  { base, mediaId, inSite }: { base: string; mediaId: string; inSite: InSite }
) {
  test.setTimeout(75_000);
  const { itemId, personId } = await inSite(async (invoker, principal) => {
    const created = await invoker.run(
      useCases.createItem,
      principal,
      useCases.createItem.input.parse({
        slug: 'uitsnede',
        document: {
          type: 'article',
          defaultLocale: 'nl',
          locales: ['nl'],
          title: { nl: 'Een portret op de kaart' },
          heroImageId: mediaId,
          blocks: [],
        },
      })
    );
    const person = await invoker.run(useCases.createPerson, principal, {
      slug: 'portret',
      name: 'Synthetic profile',
      imageId: mediaId,
    });
    return { itemId: created.item.id, personId: person.id };
  });
  const edit = `${base}/content/${itemId}`;
  const profile = `${base}/people/${personId}`;

  // The consent for texts, which this site gave, offers no crop.
  await page.goto(profile);
  await expect(await openFold(page, 'imageId')).toHaveCount(0);
  await page.goto(`${base}/site?section=assist`);
  const images = page.locator('form[action*="assistImages"]');
  await images.getByRole('checkbox').check();
  await images.getByRole('button', { name: /afbeeldingen opslaan|choice for images/ }).click();
  await expect(page).toHaveURL(/saved=images$/);

  await page.goto(edit);
  const link = await openFold(page, 'featuredImageId');
  await expect(link).toHaveAttribute('href', `${edit}/assist/crop?place=featured`);
  await page.goto(`${edit}/assist/crop?place=featured`);
  // What goes to whom stands there before anything is sent.
  await expect(page.locator('main')).toContainText('Fake vision');
  await expectNoAxeViolations(page);
  await page.getByRole('button', REQUEST).click();
  const accept = page.getByRole('button', ACCEPT);
  // The page refreshes itself until the worker answered.
  await expect(accept).toBeVisible();
  const proposed = page.locator('#crop-proposal [data-frame-preview="wide"] img');
  await expect(proposed).toHaveCSS('object-fit', 'cover');
  await expectNoAxeViolations(page);
  await page.screenshot({ path: test.info().outputPath('crop-proposal.png'), fullPage: true });
  const size = page.viewportSize()!;
  for (const zoom of ['100%', '200%']) {
    await page.setViewportSize(NARROW);
    await setTextSize(page, zoom);
    await layoutGate(page, `crop proposal ${zoom}`, 'main');
    await page.screenshot({
      path: test.info().outputPath(`crop-proposal-320-${zoom.replace('%', '')}.png`),
      fullPage: true,
    });
  }
  await page.setViewportSize(size);
  await setTextSize(page, '100%');
  await accept.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(`${edit}?saved=1`);
  const { revision } = await inSite((invoker, principal) =>
    invoker.run(useCases.getItem, principal, { itemId })
  );
  expect(revision.document.featuredPlacement).toMatchObject({
    mediaId,
    narrow: { mode: 'manual' },
    wide: { mode: 'manual' },
  });
  expect(revision.document.heroPlacement).toBeUndefined();

  // A portrait has no draft: the page says so, and the profile has the crop after one click.
  await page.goto(profile);
  await (await openFold(page, 'imageId')).click();
  await expect(page).toHaveURL(`${profile}/crop`);
  await page.getByRole('button', REQUEST).click();
  await expect(accept).toBeVisible();
  await expect(page.locator('main')).toContainText(/meteen op de site|on the site at once/);
  await accept.click();
  await expect(page).toHaveURL(`${profile}?saved=1`);
  const person = await inSite((invoker, principal) =>
    invoker.run(useCases.getPerson, principal, { personId })
  );
  expect(person.imagePlacement).toMatchObject({ mediaId, wide: { mode: 'manual' } });
}
