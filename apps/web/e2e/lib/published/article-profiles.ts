// The same compact frame must fit an ordinary landscape photo and a focused portrait. Use
// the licensed demo photos through real uploads so the browser exercises responsive sources.
import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { systemPrincipal, useCases } from '@mycel/core';
import { callApi } from '../api';
import { expectNoAxeViolations } from '../axe';
import { editorReady, postDraftPreview, reloadsEditor } from '../editor';
import { tenantId, withInvoker } from '../invoker';
import { layoutGate, NARROW, setTextSize } from '../layout';
import { openPublication } from '../publication';
import { login } from '../login';
import { isA11y } from '../project';

async function upload(page: Page, name: string) {
  const bytes = await readFile(
    new URL(`../../../../../packages/api/demo-sites/otterdam/${name}.jpg`, import.meta.url)
  );
  return (
    await callApi(page.request, 'media.upload', {
      filename: name + '.jpg',
      contentType: 'image/jpeg',
      bytes: bytes.toString('base64'),
    })
  ).id as string;
}
export async function exerciseArticleProfiles(page: Page) {
  test.setTimeout(120_000);
  const slug = 'profile-' + randomUUID().slice(0, 8);
  const photos = [await upload(page, 'otters-drijven'), await upload(page, 'otter-sporen')];
  const createAuthor = (suffix: string, fields: Record<string, string>) =>
    callApi(page.request, 'content.person.create', { slug: slug + suffix, ...fields });
  const first = await createAuthor('-a', {
    name: 'Sam de Vries',
    imageId: photos[1]!,
    pagePolicy: 'always',
  });
  const second = await createAuthor('-b', {
    name: 'Noor van den Berg van Oosterwijk',
    pagePolicy: 'never',
  });
  const names = {
    nl: 'Architectuur en stedenbouw in de Rotterdamse wijken',
    en: 'Architecture and urban planning in the neighbourhoods',
  };
  const section = await callApi<{ id: string }>(page.request, 'content.section.create', {
    slug,
    title: names,
  });
  const principal = systemPrincipal(await tenantId(), 'e2e');
  for (const [index, photo] of photos.entries()) {
    await callApi(page.request, 'media.update', {
      id: photo,
      credit: { work: null, photographer: 'Ada Vermeer' },
    });
    const story = await callApi(page.request, 'content.item.create', {
      slug: slug + index,
      document: {
        type: 'article',
        defaultLocale: 'nl',
        locales: ['nl', 'en'],
        title: { nl: 'Otters in het water', en: 'Otters in the water' },
        lead: { nl: 'Twee otters rusten uit.', en: 'Two otters resting.' },
        heroImageId: photo,
        heroPlacement: {
          mediaId: photo,
          framing: { mode: 'manual', point: { x: 0.5, y: index ? 0.3 : 0.5 } },
        },
        sectionIds: [section.id],
        authorIds: index ? [second.id, first.id] : [first.id, second.id],
        blocks: [],
        presentation: { profile: 'longread', overrides: { longread: { header: 'standard' } } },
      },
    });
    for (const locale of ['nl', 'en'])
      await withInvoker((invoker) =>
        invoker.run(useCases.publishItem, principal, {
          itemId: story.item.id,
          revisionId: story.revision.id,
          locale,
        })
      );
    for (const [width, height] of [
      [1024, 740],
      [1440, 900],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.goto(
        '/probe/' + (width === 1024 ? '' : 'en/') + 'articles/' + slug + index + '?edition=compact'
      );
      const img = page.locator('.article-compact img');
      await expect(img).toBeVisible();
      await expect
        .poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth))
        .toBeGreaterThan(0);
      const box = await img.boundingBox();
      expect(box!.height).toBeCloseTo(height * 0.45, 0);
      expect(box!.width / box!.height).toBeCloseTo(1.5, 2);
      await expect(page.locator('.article-meta')).toContainText(
        width === 1024 ? '1 min lezen' : '1 min read'
      );
      const authors = page.locator('.article-author');
      await expect(authors.locator('img')).toHaveCount(1);
      await expect(authors.locator('a')).toHaveText('Sam de Vries');
      const tops = await authors.evaluateAll((els) =>
        els.map((el) => {
          const range = document.createRange();
          range.selectNodeContents(el.lastElementChild!);
          return range.getBoundingClientRect().top;
        })
      );
      expect(Math.abs(tops[0]! - tops[1]!)).toBeLessThanOrEqual(1);
      if (isA11y())
        await page.screenshot({ path: test.info().outputPath(`profile-${index}-${width}.png`) });
    }
    const locale = index ? 'nl' : 'en';
    await page.setViewportSize(NARROW);
    await setTextSize(page, '200%');
    await layoutGate(page, 'article byline at 200%', '.article-meta');

    const edit = '/admin/probe/content/' + story.item.id;
    if (index) await page.context().clearCookies();
    const email = `${slug}-${locale}@probe.test`;
    await withInvoker((invoker) =>
      invoker.run(useCases.inviteMember, principal, { email, capabilities: ['tenant:admin'] })
    );
    await login(page, '/admin/probe/profiel', email);
    const preference = page.locator('form').filter({ has: page.locator('[name="uiLocale"]') });
    await preference.locator('[name="uiLocale"]').selectOption(locale);
    await preference.locator('button[type="submit"]').click();
    await expect(page).toHaveURL(/profiel\?saved=1$/);
    await page.goto(edit + '?locale=' + locale);
    await editorReady(page);
    await expect(page.locator('html')).toHaveAttribute('lang', locale);
    const post = page.locator('#articleProfile-post');
    const long = page.locator('#articleProfile-longread');
    await long.focus();
    await page.keyboard.press('ArrowUp');
    await expect(post).toBeChecked();
    await page.keyboard.press('ArrowDown');
    await expect(long).toBeChecked();
    const advanced = page.locator('details.longread');
    await advanced.locator('summary').focus();
    await page.keyboard.press('Enter');
    const header = advanced.locator('[name="profile.longread.header"]');
    await expect(
      advanced.locator('[name="profile.longread.header"][value="standard"]')
    ).toBeChecked();
    // Resetting the override previews the profile default, while switching to Post
    // restores its own compact presentation and byline on publication.
    await header.first().press('Space');
    await postDraftPreview(page, story.item.id, 'probe', locale);
    await expect(page.locator('.page-cover')).toBeVisible();
    await page.goto(edit + '?locale=' + locale);
    await editorReady(page);
    await post.press('Space');
    await saveProfile(page);
    await expect(post).toBeChecked();
    const compact = await page.locator(`[data-preview-link="${locale}"]`).getAttribute('href');
    expect(await (await page.request.get(compact!)).text()).toContain('article-compact');
    await publishProfile(page, locale);
    await page.goto(
      '/probe/' + (locale === 'en' ? 'en/' : '') + 'articles/' + slug + index + '?edition=published'
    );
    await expect(page.locator('.article-meta.expanded')).toHaveCount(0);
    await expect(page.locator('.article-compact img')).toBeVisible();
    await page.goto(edit + '?locale=' + locale);
    await editorReady(page);
    await long.press('Space');
    await advanced.locator('summary').press('Enter');
    const wide = advanced.locator('[name="profile.longread.header"][value="wide"]');
    const crop = page.locator('[data-image-placement][data-picker="heroImageId"]');
    await expect(crop).toBeVisible();
    await header.first().focus();
    await page.keyboard.press('ArrowUp');
    await expect(wide).toBeChecked();
    await expect(wide).toBeFocused();
    await expect(crop).toBeHidden();
    const wideLabel = advanced.locator('label').filter({ hasText: /^(Wide image|Breed beeld)$/ });
    await expect(wideLabel).toBeVisible();
    await page.setViewportSize(NARROW);
    await setTextSize(page, '200%');
    await layoutGate(
      page,
      'article presentation controls at 320 and 200%',
      '.article-profile-fields'
    );
    for (const label of await advanced.locator('.ui-choice label').all()) {
      await expect
        .poll(
          async () => {
            const box = await label.boundingBox();
            return box ? Math.min(box.width, box.height) : 0;
          },
          { message: 'whole label target: ' + (await label.textContent()) }
        )
        .toBeGreaterThanOrEqual(44);
    }
    if (isA11y())
      await advanced.screenshot({
        path: test.info().outputPath('article-profile-controls-' + locale + '.png'),
      });
    await setTextSize(page, '100%');
    await postDraftPreview(page, story.item.id, 'probe', locale);
    await expect(page.locator('.wide-article-image img')).toBeVisible();
    await expect(page.locator('.wide-article-heading a')).toHaveText(names[locale]);
    await page.goto(edit + '?locale=' + locale);
    await editorReady(page);
    await long.press('Space');
    await advanced.locator('summary').press('Enter');
    await wide.check();
    const series = locale === 'nl' ? '' : 'Walking the city';
    await page.locator(`[name="series.${locale}"]`).fill(series);
    await saveProfile(page);
    await expect(long).toBeChecked();
    const savedPreview = await page.locator(`[data-preview-link="${locale}"]`).getAttribute('href');
    const saved = await page.request.get(savedPreview!);
    expect(saved.ok()).toBe(true);
    expect(await saved.text()).toContain('wide-article-image');
    await publishProfile(page, locale);
    const prefix = locale === 'en' ? '/probe/en' : '/probe';
    const archive = `${prefix}/sections/${slug}`;
    const article = `${prefix}/articles/${slug}${index}`;
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(archive);
    // A public card opens the edition as a new visitor, without reusing the compact cached page.
    await page.locator(`main a[href="${article}"]`).first().click();
    await expect(page.locator('main h1')).toHaveCount(1);
    const heading = page.locator('.wide-article-heading');
    const link = heading.getByRole('link', { name: names[locale], exact: true });
    await expect(link).toHaveAttribute('href', archive);
    await expect(page.locator('.article-meta .section-link')).toHaveCount(0);
    await expect(heading.getByRole('link')).toHaveCount(1);
    if (series) await expect(heading.locator('.wide-article-series')).toHaveText(series);
    else await expect(heading.locator('.wide-article-series')).toHaveCount(0);
    const figure = page.locator('.wide-article-image');
    await expect(figure.locator('figcaption')).toContainText('Ada Vermeer');
    await expect(page.locator('.article-authors')).toContainText('Sam de Vries');
    await expect(page.locator('.article-authors')).not.toContainText('Ada Vermeer');
    const image = figure.locator('img');
    await expect
      .poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBeGreaterThan(0);
    const size = await image.evaluate((img: HTMLImageElement) => ({
      ratio: img.width / img.height,
      intrinsic: Number(img.getAttribute('width')) / Number(img.getAttribute('height')),
    }));
    expect(size.ratio).toBeCloseTo(size.intrinsic, 2);
    expect((await figure.boundingBox())!.width < (await heading.boundingBox())!.width).toBe(
      !!index
    );

    await page.setViewportSize(NARROW);
    await setTextSize(page, '200%');
    await layoutGate(page, 'wide article at 320 and 200%', '.wide-article-heading');
    await expectNoAxeViolations(page, { label: 'wide article ' + locale, dark: true });
    for (
      let tab = 0;
      tab < 30 && !(await link.evaluate((el) => el === document.activeElement));
      tab++
    )
      await page.keyboard.press('Tab');
    await expect(link).toBeFocused();
    await expect(link).toHaveCSS('outline-style', 'solid');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`${archive}$`));
  }
}

async function saveProfile(page: Page) {
  await reloadsEditor(page, () =>
    page
      .getByRole('button', { name: /^(Save|Opslaan)$/ })
      .first()
      .press('Enter')
  );
}

async function publishProfile(page: Page, locale: string) {
  await openPublication(page);
  await page
    .locator('#publication-' + locale)
    .getByRole('button', { name: /^(Publish changes|Wijzigingen publiceren)$/i })
    .press('Enter');
  await expect(
    page
      .getByRole('status')
      .filter({ hasText: /Published in|Gepubliceerd in/ })
      .first()
  ).toBeVisible();
}
