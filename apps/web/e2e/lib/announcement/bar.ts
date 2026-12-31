// The announcement bar above the site header (ADR 045) as a visitor meets it, on a site of its own.
// Switching a bar on or off moves the validator of every page that shows it, and the page without
// one has the validator it had before. The bar is one link whose name holds the rounded count or the
// date once, in words; it is absent on its own target, on any campaign's page and thank-you page, on
// a page that says so and on a route without a locale. At 320 px and 200% text the longest words an
// editor can enter fit in both languages.
// Which bar shows when is proven in core (`announcements/service.test.ts`), its words and digits in
// `src/lib/public/announcement.test.ts`, the fifteen seconds in `announcement/tally-memory.test.ts`.
// Rejected: a spec of its own (the e2e budget), and a bar on `probe`, which would stand on every
// public page the other tests measure.
import { expect, test, type Page } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import {
  ANNOUNCEMENT_LIMITS,
  systemPrincipal,
  useCases,
  type Invoker,
  type Principal,
} from '@mycel/core';
import { testTenant } from '@mycel/db/testing';
import { expectNoAxeViolations } from '../axe';
import { asOwner, withInvoker } from '../invoker';
import { tabStops } from '../focus/tab-stops';
import { NARROW, forcedColorsProblems, layoutGate, setTextSize } from '../layout';
import { isA11y } from '../project';
import { shareCardOf } from '../published/share-cards';
import { exerciseLiveTally } from './live';

const LOCALES = ['nl', 'en'] as const;
type Locale = (typeof LOCALES)[number];
const LANDMARK = { nl: 'Aankondiging', en: 'Announcement' };

/** The longest words the bar accepts, with a word no narrow line can hold at 200% text. */
const WORDS = {
  label: { nl: 'Handtekeningenactie 2027', en: 'Signature campaign: 2027' },
  text: {
    nl: 'Woningbouwverenigingen en huurdersorganisaties willen isolatie voor ieder gezin.',
    en: 'Housing associations and tenants demand proper insulation for every family home.',
  },
  action: { nl: 'Zet ook je handtekening!', en: 'Please add your name now' },
};
const COUNT = { nl: 'ruim 1.200.000 handtekeningen', en: 'more than 1,200,000 signatures' };
/** The same count once the script asked for it. */
const EXACT = { nl: '1.299.999 handtekeningen', en: '1,299,999 signatures' };
const EVENT = {
  startsAt: '2099-03-14T19:30',
  title: { nl: 'Bewonersavond', en: 'Neighbours evening' },
  name: {
    nl: 'Agenda Bewonersavond Kom ook zaterdag 14 maart, 19:30 uur',
    // `Intl` puts a narrow space of its own before PM.
    en: /^Event Neighbours evening Join us Saturday, March 14, 7:30\sPM$/,
  },
};

type Document = { title: Record<string, string> } & Record<string, unknown>;

async function publish(invoker: Invoker, by: Principal, itemId: string, revisionId: string) {
  for (const locale of LOCALES)
    await invoker.run(useCases.publishItem, by, { itemId, revisionId, locale });
}

async function page(invoker: Invoker, by: Principal, slug: string, document: Document) {
  const { item, revision } = await invoker.run(useCases.createItem, by, {
    slug,
    document: {
      type: 'page' as const,
      defaultLocale: 'nl',
      locales: [...LOCALES],
      blocks: [],
      ...document,
    } as never,
  });
  await publish(invoker, by, item.id, revision.id);
  return item.id;
}

/** An open campaign with its page published; returns that page. */
async function campaign(
  invoker: Invoker,
  by: Principal,
  slug: string,
  kind: 'petition' | 'signup',
  startingCount: number
) {
  const { id, landingItemId } = await invoker.run(useCases.composeCampaign, by, {
    kind,
    slug,
    title: { nl: `Actie ${slug}`, en: `Campaign ${slug}` },
    defaultLocale: 'nl',
    locales: [...LOCALES],
  });
  const { item } = await invoker.run(useCases.getItem, by, { itemId: landingItemId });
  await publish(invoker, by, landingItemId, item.latestRevisionId);
  const { updatedAt } = await invoker.run(useCases.getCampaign, by, { campaignId: id });
  const counted = await invoker.run(useCases.updateCampaign, by, {
    campaignId: id,
    baseUpdatedAt: updatedAt,
    startingCount,
  });
  await invoker.run(useCases.openCampaign, by, {
    campaignId: id,
    baseUpdatedAt: counted.updatedAt,
  });
  return landingItemId;
}

/** A site with an open petition and an open signup, an event, and a page with and without a bar. */
export async function seed() {
  const slug = `balk-${randomBytes(4).toString('hex')}`;
  const { id } = await asOwner((owner) =>
    testTenant(owner, slug, {
      name: 'Balk',
      locales: [...LOCALES],
      platformDomain: process.env['PLATFORM_DOMAIN']!,
    })
  );
  const by = systemPrincipal(id, 'e2e');
  const made = await withInvoker(async (invoker) => {
    await page(invoker, by, 'over', { title: { nl: 'Over ons', en: 'About us' } });
    return {
      silent: await page(invoker, by, 'stil', {
        title: { nl: 'Zonder balk', en: 'Without the bar' },
        announcement: false,
      }),
      signup: await campaign(invoker, by, 'aanmelden', 'signup', 0),
      petition: await campaign(invoker, by, 'petitie', 'petition', 1_299_999),
      event: await page(invoker, by, 'bewonersavond', {
        profile: 'event',
        title: EVENT.title,
        event: { startsAt: EVENT.startsAt, location: { nl: 'Buurthuis', en: 'Community centre' } },
      }),
    };
  });
  return { slug, by, ...made };
}

/** Makes a bar and switches it on; the returned function switches it off. */
async function switchOn(by: Principal, itemId: string, words: object = {}) {
  const live = await withInvoker(async (invoker) => {
    const draft = await invoker.run(useCases.createAnnouncement, by, {
      target: { kind: 'content', itemId },
      ...words,
    });
    return invoker.run(useCases.publishAnnouncement, by, {
      announcementId: draft.id,
      baseVersion: draft.version,
    });
  });
  return () =>
    withInvoker((invoker) =>
      invoker.run(useCases.unpublishAnnouncement, by, {
        announcementId: live.id,
        baseVersion: live.version,
      })
    );
}

/** The bar on the current page, by what a screen reader hears: its landmark and its one link. */
const barLink = (visitor: Page, locale: Locale, name: string | RegExp) =>
  visitor
    .getByRole('complementary', { name: LANDMARK[locale], exact: true })
    .getByRole('link', { name, exact: true });

/** The link, and the button that pauses a live count: rings that stand inside the bar. */
async function focusRing(visitor: Page, label: string) {
  const stops = await tabStops(visitor, '.site-announcement');
  const ring = { ring: true, hidden: false, struck: false };
  const live = await visitor.locator('.sa-pause').count();
  expect(stops, `the focus ring of ${label}`).toMatchObject(live ? [ring, ring] : [ring]);
}

/** Contrast in both schemes, focus, forced colours, and the narrow gate with enlarged text. */
async function measure(visitor: Page, label: string) {
  if (!isA11y()) return;
  const wide = visitor.viewportSize()!;
  await expectNoAxeViolations(visitor, { label, dark: true });
  await focusRing(visitor, `${label} at ${wide.width} px`);
  await visitor.emulateMedia({ forcedColors: 'active' });
  expect(await forcedColorsProblems(visitor, '.site-announcement'), label).toEqual([]);
  await visitor.emulateMedia({ forcedColors: null });
  await visitor.setViewportSize({ ...NARROW, width: 390 });
  await focusRing(visitor, `${label} at 390 px`);
  await visitor.setViewportSize(NARROW);
  for (const size of ['100%', '200%'] as const) {
    await setTextSize(visitor, size);
    await focusRing(visitor, `${label} at 320 px and ${size} text`);
    await layoutGate(visitor, `${label} at 320 px and ${size} text`, '.site-announcement');
    await visitor.screenshot({
      path: test.info().outputPath(`${label.replaceAll(' ', '-')}-320-${parseInt(size)}.png`),
    });
  }
  await setTextSize(visitor, '');
  await visitor.setViewportSize(wide);
}

/** An opening cover leaves the bar's height free, so its arrow stays on the first screen. */
async function reservesItsHeight(visitor: Page) {
  const { own, reserved } = await visitor.evaluate(() => {
    const probe = document.body.appendChild(document.createElement('div'));
    probe.className = 'announcement-height-probe';
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(
      '.announcement-height-probe { height: var(--site-announcement-height); display: block; }'
    );
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    const reserved = probe.getBoundingClientRect().height;
    probe.remove();
    return {
      own: document.querySelector('.site-announcement')!.getBoundingClientRect().height,
      reserved,
    };
  });
  expect(own, 'one row on a wide page').toBeLessThanOrEqual(49);
  expect(Math.abs(own - reserved), `bar ${own}, reserved ${reserved}`).toBeLessThanOrEqual(1);
}

export async function exerciseAnnouncementBar(visitor: Page) {
  const { slug, by, petition, event } = await seed();
  const at = (path: string, locale: Locale = 'nl') =>
    `/${slug}/${locale === 'nl' ? '' : 'en/'}${path}`;
  const status = async (locale: Locale, etag?: string) => {
    const answer = await visitor.request.get(at('over', locale), {
      headers: etag ? { 'if-none-match': etag } : {},
    });
    expect(answer.headers()['cache-control']).toBe(
      'public, max-age=60, stale-while-revalidate=600'
    );
    const tag = answer.headers()['etag'];
    expect(tag).toMatch(/^"[^"\\]+"$/);
    return { status: answer.status(), etag: tag! };
  };

  // The head names the share card, and the head is in the validator: wait for the worker's.
  for (const locale of LOCALES) await shareCardOf(visitor.request, at('over', locale));
  const without = { nl: await status('nl'), en: await status('en') };
  for (const locale of LOCALES)
    expect((await status(locale, without[locale].etag)).status).toBe(304);

  const petitionOff = await switchOn(by, petition, WORDS);
  for (const [part, limit] of Object.entries(ANNOUNCEMENT_LIMITS))
    for (const words of Object.values(WORDS[part as keyof typeof WORDS]))
      expect([...words].length, `the longest ${part}: ${words}`).toBe(limit);
  for (const locale of LOCALES) {
    const answer = await status(locale, without[locale].etag);
    expect(answer.status, 'the validator of a page without a bar is over').toBe(200);
    expect((await status(locale, answer.etag)).status).toBe(304);
    await visitor.goto(at('over', locale));
    const { label, text, action } = WORDS;
    const count = (isA11y() ? EXACT : COUNT)[locale];
    const name = `${label[locale]} ${text[locale]} ${action[locale]} ${count}`;
    await expect(barLink(visitor, locale, name)).toBeVisible();
    // Above the header and under the skip link, which stays the first stop on the page.
    await expect(visitor.locator('.public-skip + .site-announcement + .site-header')).toHaveCount(
      1
    );
    await measure(visitor, `announcement petition ${locale}`);
  }

  await exerciseLiveTally(visitor, at('over'));

  const bar = visitor.locator('.site-announcement');
  await visitor.goto(at('search'));
  await expect(bar).toHaveCount(1);
  for (const path of ['petitie', 'petitie/thanks', 'aanmelden', 'stil', '_consent']) {
    const answer = await visitor.goto(at(path));
    expect(answer!.status(), path).toBe(200);
    await expect(bar, path).toHaveCount(0);
  }
  await visitor.goto(at('over'));
  await visitor.emulateMedia({ media: 'print' });
  await expect(bar).toBeHidden();
  await visitor.emulateMedia({ media: null });
  await bar.getByRole('link').click();
  await expect(visitor).toHaveURL(new RegExp(`${at('petitie')}$`));

  // The bar that began last goes first: an event, whose date is one phrase in the page's language.
  // Reloaded, because the visitor's own browser keeps a page it just read for a minute.
  const eventOff = await switchOn(by, event);
  for (const locale of LOCALES) {
    await visitor.goto(at('over', locale));
    await visitor.reload();
    await expect(barLink(visitor, locale, EVENT.name[locale])).toBeVisible();
    await expect(bar.locator('time')).toHaveAttribute('datetime', EVENT.startsAt);
  }
  if (isA11y()) await reservesItsHeight(visitor);
  await measure(visitor, 'announcement event en');
  await visitor.goto(at('bewonersavond'));
  await expect(bar).toHaveCount(0);

  // Off again: the page and its validator are the ones from before there was a bar.
  await eventOff();
  await petitionOff();
  for (const locale of LOCALES)
    expect((await status(locale, without[locale].etag)).status, 'no bar, no change').toBe(304);
}
