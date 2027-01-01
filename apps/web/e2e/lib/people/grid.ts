// A visitor sees exactly the authored team, with the same policy in both languages. The generic
// block suite covers the two forms; this task proves real references, links and contacts, a group
// that mixes a person with an organisation, and that a photo of any shape fills its square.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { systemPrincipal, useCases } from '@mycel/core';
import { withInvoker, tenantId } from '../invoker';
import { callApi } from '../api';
import { isA11y } from '../project';
import { login } from '../login';
import { editorReady, reloadsEditor } from '../editor';
import { expectNoAxeViolations } from '../axe';
import { NARROW, layoutGate, setTextSize } from '../layout';

/** Every photo here is this one colour, so another colour in its square is a bar. */
const PHOTO = [170, 40, 110] as const;
const SHAPES = { square: [900, 900], standing: [600, 900], lying: [900, 600] } as const;

/** The photo reaches all four sides of a square; measured halfway each, clear of the corners. */
async function expectFilledSquare(photo: Locator) {
  await expect
    .poll(() => photo.locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);
  const box = (await photo.boundingBox())!;
  expect(Math.abs(box.width - box.height)).toBeLessThan(1);
  const { data, info } = await sharp(await photo.screenshot({ scale: 'css' }))
    .raw()
    .toBuffer({ resolveWithObject: true });
  for (const [x, y] of [
    [0.5, 0.04],
    [0.5, 0.96],
    [0.04, 0.5],
    [0.96, 0.5],
  ] as const) {
    const at = Math.floor(y * info.height) * info.width + Math.floor(x * info.width);
    const pixel = data.subarray(at * info.channels, at * info.channels + 3);
    for (const [i, value] of PHOTO.entries())
      expect(Math.abs(pixel[i]! - value), `the photo at ${x} ${y}`).toBeLessThan(16);
  }
}

/** A square, a standing and a lying portrait, as rows with a bio and as a compact grid. */
async function expectPortraitsFill(page: Page) {
  const slug = `portraits-${randomUUID().slice(0, 8)}`;
  const principal = systemPrincipal(await tenantId(), 'e2e');
  const people: { personId: string }[] = [];
  for (const [shape, [width, height]] of Object.entries(SHAPES)) {
    const [r, g, b] = PHOTO;
    const bytes = await sharp({ create: { width, height, channels: 3, background: { r, g, b } } })
      .png()
      .toBuffer();
    const media = await callApi(page.request, 'media.upload', {
      filename: `${slug}-${shape}.png`,
      contentType: 'image/png',
      bytes: bytes.toString('base64'),
    });
    const { id } = await callApi(page.request, 'content.person.create', {
      slug: `${slug}-${shape}`,
      name: `Vera ${shape}`,
      imageId: media.id,
      role: { nl: 'Redacteur' },
      bio: { nl: 'Schrijft over het water in de stad en over wie er langs woont.' },
    });
    people.push({ personId: id });
  }
  await withInvoker(async (invoker) => {
    const { item, revision } = await invoker.run(
      useCases.createItem,
      principal,
      useCases.createItem.input.parse({
        slug,
        document: {
          type: 'page',
          defaultLocale: 'nl',
          locales: ['nl'],
          title: { nl: 'Drie portretten' },
          blocks: [true, false].map((showBio) => ({
            type: 'people-grid',
            version: 2,
            props: { source: 'selection', people, showBio },
          })),
        },
      })
    );
    await invoker.run(useCases.publishItem, principal, {
      itemId: item.id,
      revisionId: revision.id,
      locale: 'nl',
    });
  });
  for (const width of [1280, 320]) {
    await page.setViewportSize({ width, height: 900 });
    expect((await page.goto(`/probe/${slug}`))?.status()).toBe(200);
    if (width === 320) await setTextSize(page, '200%');
    const photos = page.locator('.person-photo');
    await expect(photos).toHaveCount(6);
    for (const photo of await photos.all()) await expectFilledSquare(photo);
    for (const row of await page.locator('.people-rows .person-card').all()) {
      const photo = (await row.locator('.person-photo').boundingBox())!;
      const bio = (await row.locator('.person-bio').boundingBox())!;
      expect(bio.x - photo.x - photo.width, 'between photo and bio').toBeGreaterThanOrEqual(12);
    }
    const compact = page.locator('.people-grid:not(.people-rows) .person-card').first();
    const photo = (await compact.locator('.person-photo').boundingBox())!;
    const name = (await compact.locator('h2').boundingBox())!;
    // Beside each other the name stands under the photo; on a narrow page beside it, as in a row.
    if (width === 1280) expect(name.y - photo.y - photo.height).toBeCloseTo(12, 0);
    else expect(name.x).toBeGreaterThan(photo.x + photo.width);
  }
  await setTextSize(page, '100%');
  await page.setViewportSize({ width: 1280, height: 900 });
}

export async function exercisePeopleGrid(page: Page) {
  if (isA11y()) await expectPortraitsFill(page);
  const suffix = randomUUID().slice(0, 8);
  const principal = systemPrincipal(await tenantId(), 'e2e');
  await withInvoker(async (invoker) => {
    const person = await invoker.run(useCases.createPerson, principal, {
      slug: `team-${suffix}`,
      name: 'Team member with a long name',
      email: `internal-${suffix}@private.test`,
      publicEmail: `contact-${suffix}@example.org`,
      bio: { nl: 'Een teamlid zonder artikelen.', en: 'A team member without articles.' },
      role: { nl: 'Bestuurslid', en: 'Board member' },
      links: [{ label: 'More about our work together', url: 'https://example.org/team' }],
    });
    // A mixed group: an organisation shows its logo whole and links to its website.
    // Through the API: the e2e invoker has no image processor.
    const logo = await callApi(page.request, 'media.upload', {
      ...useCases.uploadMedia.examples[0]!.input,
      filename: `partner-${suffix}.png`,
    });
    const partner = await invoker.run(useCases.createPerson, principal, {
      slug: `partner-${suffix}`,
      kind: 'organisation',
      name: 'Partner foundation',
      imageId: logo.id,
      bio: { nl: 'Steunt buurtinitiatieven.', en: 'Supports local initiatives.' },
      links: [{ label: 'Website', url: 'https://partner.example/', kind: 'website' }],
    });
    const group = await invoker.run(useCases.createPersonGroup, principal, {
      name: { nl: 'Bestuur', en: 'Board' },
      personIds: [person.id, partner.id],
    });
    const created = await invoker.run(useCases.createItem, principal, {
      slug: `team-${suffix}`,
      document: {
        type: 'page',
        defaultLocale: 'nl',
        locales: ['nl', 'en'],
        title: { nl: 'Ons team', en: 'Our team' },
        blocks: [
          {
            type: 'people-grid',
            version: 2,
            props: { source: 'group', groupId: group.id, showBio: true, showContact: true },
          },
        ],
      },
    });
    for (const locale of ['nl', 'en']) {
      await invoker.run(useCases.publishItem, principal, {
        itemId: created.item.id,
        revisionId: created.revision.id,
        locale,
      });
      const response = await page.goto(
        `/probe/${locale === 'en' ? 'en/' : ''}${created.item.slug}`
      );
      expect(response?.status()).toBe(200);
      const org = page.locator('.person-card-organisation');
      await expect(org.locator('h2 a')).toHaveAttribute('href', 'https://partner.example/');
      await expect(org.locator('h2')).toHaveText(partner.name);
      await expect(org.locator('img')).toHaveCSS('object-fit', 'contain');
      // The name's link covers the logo and leaves the contact links their own.
      await org.locator('.person-contact a').click({ trial: true });
      await expect(org).toContainText(
        locale === 'nl' ? 'Steunt buurtinitiatieven.' : 'Supports local initiatives.'
      );
      expect((await page.request.get(`/probe/people/${partner.slug}`)).status()).toBe(404);
      const card = page.locator('.person-card:not(.person-card-organisation)');
      await expect(card).toHaveCount(1);
      await expect(card.locator('h2')).toHaveText(person.name);
      await expect(card.locator('h2 a')).toHaveCount(0);
      await expect(card.locator('img')).toHaveCount(0);
      await expect(card.locator('.person-photo')).toHaveText('TN');
      await expect(card).toContainText(locale === 'nl' ? 'Bestuurslid' : 'Board member');
      await expect(card.locator('a[href^="mailto:"]')).toHaveText(person.publicEmail!);
      expect(await response!.text()).not.toContain(person.email);
      expect((await page.request.get(`/probe/people/${person.slug}`)).status()).toBe(404);
      if (isA11y()) {
        await page.setViewportSize(NARROW);
        await setTextSize(page, '200%');
        await layoutGate(page, `people-grid-${locale}-320-200`, 'main');
        await expectNoAxeViolations(page);
        await page.screenshot({
          path: test.info().outputPath(`people-grid-${locale}-320-200.png`),
          fullPage: true,
        });
        await setTextSize(page, '100%');
        await page.setViewportSize({ width: 1280, height: 900 });
      }
    }
    await invoker.run(useCases.updatePerson, principal, {
      personId: person.id,
      baseUpdatedAt: person.updatedAt,
      name: person.name,
      pagePolicy: 'always',
    });
    await page.reload();
    await expect(page.locator('.person-card:not(.person-card-organisation) h2 a')).toHaveAttribute(
      'href',
      `/probe/en/people/${person.slug}`
    );
    await page.locator('.person-card:not(.person-card-organisation) .person-photo').click({
      force: true,
    });
    await expect(page).toHaveURL(new RegExp(`/people/${person.slug}$`));
    const blockId = created.revision.document.blocks[0]!.id;
    await login(page, `/admin/probe/content/${created.item.id}?block=${blockId}`);
    await editorReady(page);
    const prefix = `b.${blockId}.p.`;
    await page.locator(`[name="${prefix}source"]`).selectOption('selection');
    await page.locator(`[name="${prefix}groupId"]`).selectOption('');
    await page.locator(`[name="${prefix}people.0.personId"]`).selectOption(person.id);
    await page
      .locator(`#block-${blockId} summary`)
      .filter({ hasText: /^Display$/ })
      .click();
    await page.locator(`input[type="checkbox"][name="${prefix}showBio"]`).uncheck();
    await reloadsEditor(page, () =>
      page.getByRole('button', { name: 'Save', exact: true }).click()
    );
    const saved = await invoker.run(useCases.getItem, principal, { itemId: created.item.id });
    expect(saved.revision.document.blocks[0]?.props).toMatchObject({
      source: 'selection',
      groupId: null,
      people: [{ personId: person.id }],
      showBio: false,
      showContact: true,
    });
    if (isA11y()) {
      await page.goto(`/admin/probe/content/${created.item.id}?block=${blockId}`);
      await editorReady(page);
      await page.setViewportSize(NARROW);
      await setTextSize(page, '200%');
      await layoutGate(page, 'people-grid-editor-320-200', 'main');
      await expectNoAxeViolations(page);
      await page.screenshot({
        path: test.info().outputPath('people-grid-editor-320-200.png'),
        fullPage: true,
      });
    }
  });
}
