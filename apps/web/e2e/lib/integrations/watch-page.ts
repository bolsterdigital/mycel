// The watch page of a recording (MY-306 step 3; ADR 039 rule 6): per language an editor chooses
// the one published Video/audio article with the recording on top that search engines will be
// told about, and sees the choice again after a reload. A page that places the same recording in
// its body is listed as not choosable, with its reason. Each project works in its own language,
// so the two never overwrite each other's choice for the shared recording. A plain form, so the
// no-JS project proves it works without a script; the a11y project measures it at 320 and 200%.
// Then the public side (step 3 D): the chosen page describes its recording to search as a
// `VideoObject` under the NewsArticle, without a file address; the other placement describes none.
import { randomUUID } from 'node:crypto';
import { EXAMPLE_IDS, systemPrincipal, useCases } from '@mycel/core';
import { expect, test, type Page } from '@playwright/test';
import { expectNoAxeViolations } from '../axe';
import { tenantId, withInvoker } from '../invoker';
import { layoutGate, NARROW, setTextSize } from '../layout';
import { login } from '../login';
import { isA11y } from '../project';

export async function exerciseWatchPage(page: Page) {
  const language = isA11y() ? 'en' : 'nl';
  const tag = randomUUID().slice(0, 8);
  const watch = `Watch ${tag}`;
  const body = `Body ${tag}`;
  const principal = systemPrincipal(await tenantId(), 'e2e');
  const film = {
    id: 'film',
    type: 'video' as const,
    version: 1 as const,
    props: { videoId: EXAMPLE_IDS.video },
  };
  await withInvoker(async (invoker) => {
    const placed = [
      { slug: `watch-${tag}`, title: watch, media: true },
      { slug: `body-${tag}`, title: body, media: false },
    ];
    for (const { slug, title, media } of placed) {
      const { item, revision } = await invoker.run(useCases.createItem, principal, {
        slug,
        document: {
          type: 'article',
          defaultLocale: language,
          locales: [language],
          title: { [language]: title },
          presentation: { profile: media ? 'media' : 'post' },
          blocks: [film],
        },
      });
      await invoker.run(useCases.publishItem, principal, {
        itemId: item.id,
        revisionId: revision.id,
        locale: language,
      });
    }
  });

  const path = `/admin/probe/media/video?recording=${EXAMPLE_IDS.video}&language=${language}`;
  await login(page, path);
  const section = page.locator('#watch-page');
  await expect(section.getByRole('listitem').filter({ hasText: body })).toContainText(
    'de video staat er niet bovenaan'
  );
  await section.getByLabel(watch, { exact: true }).check();
  await section.getByRole('button', { name: 'Kijkpagina opslaan' }).click();
  await expect(section.getByRole('status')).toHaveText('Kijkpagina opgeslagen.');
  await page.goto(path);
  await expect(section.getByLabel(watch, { exact: true })).toBeChecked();
  if (isA11y()) {
    await page.setViewportSize(NARROW);
    await setTextSize(page, '200%');
    await layoutGate(page, 'watch page choice at 320 and 200%', '#watch-page');
    await expectNoAxeViolations(page, { label: 'watch page choice at 320 and 200%' });
    await page.screenshot({
      path: test.info().outputPath('watch-page-320-200-nl.png'),
      fullPage: true,
    });
  }

  const prefix = `/probe/${language === 'nl' ? '' : `${language}/`}articles`;
  const schema = async (slug: string) => {
    await page.goto(`${prefix}/${slug}`);
    return JSON.parse(await page.locator('script[type="application/ld+json"]').innerHTML());
  };
  const chosen = await schema(`watch-${tag}`);
  expect(chosen).toMatchObject({
    '@type': 'NewsArticle',
    video: { '@type': 'VideoObject', inLanguage: language, uploadDate: expect.any(String) },
  });
  expect(chosen.video.thumbnailUrl).toMatch(/^https?:\/\//);
  expect(chosen.video).not.toHaveProperty('contentUrl');
  expect(chosen.video).not.toHaveProperty('embedUrl');
  for (const clip of chosen.video.hasPart ?? [])
    expect(clip.url).toMatch(new RegExp(`/articles/watch-${tag}\\?t=\\d+$`));
  expect(await schema(`body-${tag}`)).not.toHaveProperty('video');
}
