// The message on an open article (ADR 050), on a site of its own so no other flow meets it: the
// same page for everyone, cached and with a validator, and what one browser then makes of it. Both
// values of `opensWith` are walked, each with the mark that opens and the one that does not, and
// each form is looked at wide, at 320 CSS px and with the largest text. Without JavaScript the
// message stands after the text and the newsletter has a page of its own. Under every form the
// closed text stays out of the HTML and the Markdown.
// What the record keeps and where the boundary falls are unit tests (`paywall-record.test.ts`);
// who may read what is core's matrix (`content/access/projection.test.ts`).

import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { systemPrincipal, useCases, type Paywall } from '@mycel/core';
import { testTenant } from '@mycel/db/testing';
import { signInHere } from '../access/reader-signin';
import { expectNoAxeViolations } from '../axe';
import { asOwner, withInvoker } from '../invoker';
import { NARROW, layoutGate, setTextSize } from '../layout';
import { forwarded } from '../login';
import { isA11y } from '../project';
import { shareCardOf } from '../published/share-cards';

const PUBLIC_CACHE = 'public, max-age=60, stale-while-revalidate=600';
const CLOSED = 'SENTINEL-CLOSED';
const SENTENCE =
  'De waterstand in de polder zakte die zomer sneller dan de boeren gewend waren, en niemand wist waarom. ';

const paragraph = (t: string) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] });
const prose = (...paragraphs: string[]) => ({
  type: 'rich-text',
  version: 1,
  props: { content: { nl: { type: 'doc', content: paragraphs.map(paragraph) } } },
});

async function site(project: string) {
  const slug = `muur-${project}-${Date.now().toString(36)}`;
  const tenant = await asOwner((owner) =>
    testTenant(owner, slug, {
      name: 'De Polderkrant',
      locales: ['nl'],
      platformDomain: process.env['PLATFORM_DOMAIN']!,
    })
  );
  const principal = systemPrincipal(tenant.id, 'e2e-paywall');
  const made = await withInvoker(async (invoker) => {
    const publish = async (slug: string, document: Record<string, unknown>) => {
      const { item, revision } = await invoker.run(useCases.createItem, principal, {
        slug,
        document: { defaultLocale: 'nl', locales: ['nl'], ...document } as never,
      });
      await invoker.run(useCases.publishItem, principal, {
        itemId: item.id,
        revisionId: revision.id,
        locale: 'nl',
      });
      return item.id;
    };
    const tier = await invoker.run(useCases.createAccessTier, principal, {
      slug: 'vrienden',
      name: { nl: 'Vrienden' },
      kind: 'paid',
      prices: { month: 500, year: 5000 },
      signupPath: '/word-lid',
    });
    await publish('word-lid', { type: 'page', title: { nl: 'Word lid' }, blocks: [] });
    for (const name of ['een', 'twee', 'drie'])
      await publish(name, {
        type: 'article',
        title: { nl: `Artikel ${name}` },
        lead: { nl: 'Waarom het water deze zomer verdween.' },
        blocks: [
          prose(
            ...Array.from({ length: 9 }, (_, i) => `Alinea ${i + 1}. ${SENTENCE.repeat(4)}`),
            `SLOT van ${name}.`
          ),
        ],
      });
    await publish('besloten', {
      type: 'article',
      title: { nl: 'Besloten artikel' },
      lead: { nl: 'De lead mag iedereen lezen.' },
      blocks: [
        prose(...Array.from({ length: 3 }, () => `Open alinea. ${SENTENCE.repeat(4)}`)),
        { type: 'heading', version: 1, props: { text: { nl: 'Verder' } } },
        prose(CLOSED),
      ],
      access: { level: 'tier', tierIds: [tier.id], teaser: { blocks: 1 } },
    });
    const form = await invoker.run(useCases.createForm, principal, { kind: 'signup' });
    return { tier, form };
  });
  const set = (paywall: Partial<Paywall>) =>
    withInvoker(async (invoker) => {
      const { version } = await invoker.run(useCases.getPaywall, principal, {});
      await invoker.run(useCases.updatePaywall, principal, {
        baseVersion: version,
        paywall: {
          freeArticles: 1,
          newsletterFormId: made.form.id,
          ...paywall,
        } as never,
      });
    });
  const grantTier = (email: string) =>
    withInvoker(async (invoker) => {
      const supporter = await invoker.run(useCases.getSupporter, principal, { email });
      await invoker.run(useCases.createAccessGrant, principal, {
        supporterId: supporter.id,
        tierId: made.tier.id,
        kind: 'comp',
        reason: 'e2e',
      });
    });
  return { origin: `http://${slug}.localhost:4173`, set, grantTier, formId: made.form.id };
}

const mailsTo = (address: string) => {
  const dir = process.env['MAIL_SPOOL_DIR']!;
  return readdirSync(dir)
    .map((file) => JSON.parse(readFileSync(join(dir, file), 'utf8')))
    .filter((mail) => mail.to.email === address).length;
};

interface Walk {
  at: (name: string) => string;
  set: (paywall: Partial<Paywall>) => Promise<void>;
  email: string;
  origin: string;
  formId: string;
}

/** Axe and the layout at three sizes, with a picture of each. */
async function look(page: Page, label: string) {
  const picture = async (size: string) => {
    // A resize repaints in pieces; the picture waits for the whole.
    await page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => setTimeout(done, 250)))
    );
    await page.screenshot({
      path: test.info().outputPath(`paywall-${label.replaceAll(' ', '-')}-${size}.png`),
    });
  };
  const wall = page.locator('.wall');
  await expectNoAxeViolations(page, { label });
  await picture('1280');
  const wide = page.viewportSize()!;
  await page.setViewportSize(NARROW);
  for (const size of ['200%', '16px']) {
    await setTextSize(page, size);
    await wall.scrollIntoViewIfNeeded();
    await layoutGate(page, `${label} at 320px / ${size}`, '.wall');
    await picture(size === '200%' ? '320-200' : '320');
  }
  await page.setViewportSize(wide);
}

/** Reads down to the end of the text, as a person scrolls: in steps, each with its event. */
async function readOn(page: Page) {
  for (let i = 0; i < 12; i++) {
    await page.mouse.wheel(0, 250);
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => done(null))));
  }
}

/**
 * The last readable lines stand at full contrast when a reader gets to them and darken once they
 * are passed; with reduced motion the band has no dark at all.
 */
async function duskFollowsReading(page: Page) {
  const band = page.locator('.wall-band');
  const dusk = (share: number) =>
    band.evaluate(async (el, at) => {
      scrollBy({ top: el.getBoundingClientRect().top - innerHeight * at, behavior: 'instant' });
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      return Number(getComputedStyle(el, '::before').opacity);
    }, share);
  expect(await dusk(0.9)).toBe(0);
  expect(await dusk(0.55)).toBe(0);
  expect(await dusk(0.1)).toBe(1);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(await band.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(
    'rgba(0, 0, 0, 0)'
  );
  await page.emulateMedia({ reducedMotion: null });
}

/**
 * In the light and the dark palette, what stands around the card is no lighter than the page was:
 * the dark behind the sheet over that page, or the band and with it the end of the dusk. Painted
 * on a canvas, so the browser does the mixing and any notation of a colour will do. A picture of
 * both, because axe and a contrast table only see the text in the card.
 */
async function darkensThePage(page: Page, label: string) {
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    const [before, after] = await page.locator('.wall').evaluate((wall) => {
      const ink = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
      const paint = (colour: string, opacity = 1) => {
        ink.globalAlpha = opacity;
        ink.fillStyle = colour;
        ink.fillRect(0, 0, 1, 1);
        return [...ink.getImageData(0, 0, 1, 1).data].slice(0, 3);
      };
      const body = paint(getComputedStyle(document.body).backgroundColor);
      const dark = wall.matches(':popover-open')
        ? getComputedStyle(wall, '::backdrop')
        : getComputedStyle(wall.closest('.wall-band')!);
      return [body, paint(dark.backgroundColor, Number(dark.opacity))];
    });
    const light = (rgb: number[]) => Math.max(...rgb);
    expect(
      light(after!),
      `${label}, ${colorScheme}: ${after} around the card on a page of ${before}`
    ).toBeLessThanOrEqual(light(before!));
    await page.evaluate(() => new Promise((done) => setTimeout(done, 250)));
    await page.screenshot({
      path: test.info().outputPath(`paywall-${label}-${colorScheme}.png`),
    });
  }
  await page.emulateMedia({ colorScheme: null });
}

/** Tabs on until `target` has the focus, and sees to it that the focus shows there. */
async function tabTo(page: Page, target: Locator, most = 40) {
  for (let i = 0; i < most; i++) {
    await page.keyboard.press('Tab');
    const ring = await target.evaluate(
      (el) => {
        if (el !== document.activeElement) return null;
        const { outlineStyle, outlineWidth } = getComputedStyle(el);
        return (
          el.matches(':focus-visible') && outlineStyle !== 'none' && parseFloat(outlineWidth) > 0
        );
      },
      undefined,
      { timeout: 3_000 }
    );
    if (ring === null) continue;
    expect(ring, `a visible focus on ${target}`).toBe(true);
    return;
  }
  throw new Error(`Tab never reached ${target}`);
}

/** Reads on with the keyboard alone, until `done`. */
async function pageDown(page: Page, done: () => Promise<boolean>) {
  for (let i = 0; i < 12 && !(await done()); i++) {
    await page.keyboard.press('PageDown');
    await page.evaluate(
      () => new Promise((next) => requestAnimationFrame(() => setTimeout(next, 50)))
    );
  }
}

/**
 * Each form with the keyboard alone, in a browser that asks for less motion: the sheet is there or
 * not, no form has a moving dark, and every offer and every way out is reached with Tab.
 */
async function byKeyboard(
  page: Page,
  { at, set, email }: Pick<Walk, 'at' | 'set' | 'email'>
): Promise<void> {
  const wall = page.locator('.wall');
  const close = wall.getByRole('button', { name: 'Verder lezen' });
  const login = wall.getByRole('link', { name: 'Log in' });
  const noDark = async () => {
    const band = page.locator('.wall-band');
    expect(
      await band.evaluate((el) => [
        getComputedStyle(el).backgroundColor,
        getComputedStyle(el, '::before').animationName,
      ])
    ).toEqual(['rgba(0, 0, 0, 0)', 'none']);
  };
  await page.emulateMedia({ reducedMotion: 'reduce' });

  await set({ form: 'closable' });
  const sheet = async (name: string) => {
    await forget(page);
    await page.goto(at(name));
    await pageDown(page, () => wall.isVisible());
    await expect(wall).toBeVisible();
    await expect(wall).toHaveAttribute('popover', 'manual');
  };
  await sheet('een');
  const durations = await wall.evaluate((el) => [
    getComputedStyle(el).transitionDuration,
    getComputedStyle(el, '::backdrop').transitionDuration,
  ]);
  expect(durations).toEqual(['0s', '0s']);
  // The first Tab of someone who only scrolled goes into the message, not to the top of the page.
  await tabTo(page, close, 1);
  await page.keyboard.press('Enter');
  await expect(wall).toBeHidden();
  await expect(page.locator('p:focus')).toHaveText(/^Alinea \d/);
  // Through every offer, and past the last one it is gone.
  await sheet('twee');
  await tabTo(page, close, 1);
  await tabTo(page, wall.getByLabel('E-mailadres'), 1);
  await tabTo(page, wall.getByRole('button', { name: 'Aanmelden' }), 1);
  await tabTo(page, wall.getByRole('checkbox'), 1);
  await tabTo(page, wall.getByRole('link', { name: /^(Word lid|Bekijk het)/ }), 1);
  await tabTo(page, login, 1);
  await page.keyboard.press('Tab');
  await expect(wall).toBeHidden();
  await sheet('drie');
  await tabTo(page, close, 1);
  await page.keyboard.press('Escape');
  await expect(wall).toBeHidden();

  // At the limit: the way in, and a signup without a pointer.
  await forget(page);
  await set({ form: 'metered', opensWith: 'newsletter' });
  await page.goto(at('een'));
  const counted = () =>
    page.evaluate(() => Object.values(localStorage).some((kept) => /"read":\[".+?"\]/.test(kept)));
  await pageDown(page, counted);
  await page.goto(at('twee'));
  await expect(wall).toBeVisible();
  await noDark();
  await tabTo(page, login);
  await tabTo(page, wall.getByLabel('E-mailadres'), 1);
  await page.keyboard.type(email);
  await tabTo(page, wall.getByRole('checkbox'), 2);
  await page.keyboard.press('Space');
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Enter');
  await expect(wall.getByRole('heading', { name: 'Kijk in je mailbox' })).toBeFocused();
  await expect(page.getByText('SLOT van twee.')).toBeVisible();

  // On a closed article, whatever the form.
  await set({ form: 'hard', newArticles: { level: 'members', teaser: 'lead' } });
  await page.goto(at('besloten'));
  await noDark();
  await tabTo(page, login);
  await tabTo(page, wall.getByRole('link', { name: /^(Word lid|Bekijk het)/ }), 1);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/word-lid$/);
  await page.emulateMedia({ reducedMotion: null });
  await forget(page);
}

const forget = (page: Page) => page.evaluate(() => localStorage.clear());

export async function exercisePaywallMessage(page: Page, project: string): Promise<void> {
  // A site is made, five cards are measured at three sizes, and it runs after the membership flows.
  test.setTimeout(90_000);
  const { origin, set: save, grantTier, formId } = await site(project);
  // A page a reader has open or cached keeps the old form for at most a minute.
  const cdp = await page.context().newCDPSession(page);
  const set = async (paywall: Partial<Paywall>) => {
    await save(paywall);
    await cdp.send('Network.clearBrowserCache');
  };
  const at = (name: string) => `${origin}/articles/${name}`;
  const wall = page.locator('.wall');
  const end = (name: string) => page.getByText(`SLOT van ${name}.`);
  await page.context().setExtraHTTPHeaders(forwarded());
  await page.setViewportSize({ width: 1280, height: 900 });

  // The worker draws the card of a new article in its own time, and the card moves the ETag.
  await shareCardOf(page.request, at('een'));

  // One page for everyone, in the shared cache, whatever the form; closed text is in none.
  for (const paywall of [
    { form: 'none' },
    { form: 'closable' },
    { form: 'metered' },
    { form: 'hard', newArticles: { level: 'members', teaser: 'lead' } },
  ] satisfies Partial<Paywall>[]) {
    await set(paywall);
    const open = await page.request.get(at('een'));
    expect(open.headers()['cache-control']).toBe(PUBLIC_CACHE);
    const etag = open.headers()['etag']!;
    const again = await page.request.get(at('een'), { headers: { 'if-none-match': etag } });
    expect([paywall.form, again.status()]).toEqual([paywall.form, 304]);
    const soft = paywall.form === 'closable' || paywall.form === 'metered';
    expect((await open.text()).includes('data-paywall=')).toBe(soft);
    for (const suffix of ['', '?format=md']) {
      const closed = await (await page.request.get(at('besloten') + suffix)).text();
      expect(closed).toContain('Open alinea.');
      expect(closed).not.toContain(CLOSED);
    }
  }

  const email = `muur-${project}-${Date.now()}@example.org`;
  if (!isA11y()) return withoutScript(page, { at, set, email, origin, formId });

  // `closable`: nothing on load, a sheet once the reader gets there, and no focus taken.
  await set({ form: 'closable' });
  await page.goto(at('een'));
  await expect(wall).toBeHidden();
  await readOn(page);
  await expect(wall.getByRole('heading', { name: 'Fijn dat je leest' })).toBeVisible();
  await expect(wall).toHaveAttribute('popover', 'manual');
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
  await page.waitForTimeout(600);
  await darkensThePage(page, 'sheet');
  await look(page, 'closable');
  await page.goto(at('een'));
  await readOn(page);
  await expect(wall).toBeVisible();
  // Every way out, and the article is whole behind it; for thirty days it stays away.
  await wall.getByRole('button', { name: 'Verder lezen' }).focus();
  await page.keyboard.press('Escape');
  await expect(wall).toBeHidden();
  await expect(page.locator('p:focus')).toHaveText(/^Alinea \d/);
  await expect(end('een')).toBeVisible();
  await page.goto(at('twee'));
  await readOn(page);
  await expect(wall).toBeHidden();
  await forget(page);
  await page.goto(at('twee'));
  await readOn(page);
  await wall.getByRole('button', { name: 'Verder lezen' }).click();
  await expect(wall).toBeHidden();
  // With everything a site can offer it is still a sheet in Safari on the smallest iPhone in use.
  await forget(page);
  // The fonts come late here, and the fallback makes it a few lines higher: that is not measured.
  // Nor in Safari, which says `ready` before a font has begun to load; this browser says it too now.
  const early = await page.addInitScript(() => {
    Object.defineProperty(document.fonts, 'ready', { get: () => Promise.resolve(document.fonts) });
    const show = HTMLElement.prototype.showPopover;
    HTMLElement.prototype.showPopover = function (...args) {
      this.dataset.fonts ??= document.fonts.status;
      show.apply(this, args);
    };
  });
  await page.setViewportSize({ width: 375, height: 629 });
  await page.route('**/*.woff2', async (route) => {
    await new Promise((done) => setTimeout(done, 800));
    await route.continue();
  });
  await cdp.send('Network.clearBrowserCache');
  await page.goto(at('drie'));
  // Its button is there from the moment the message is measured.
  await expect(wall.locator('.wall-close')).not.toHaveAttribute('hidden');
  await expect(wall).toHaveAttribute('data-fonts', 'loaded');
  await readOn(page);
  await expect(wall).toBeVisible();
  await expect(wall).toHaveAttribute('popover', 'manual');
  await expect(wall.getByRole('link')).toHaveText([/^(Word lid|Bekijk het)/, 'Log in']);
  await page.waitForTimeout(600);
  await page.screenshot({ path: test.info().outputPath('paywall-closable-phone.png') });
  await page.unroute('**/*.woff2');
  await early.dispose();
  await page.setViewportSize({ width: 1280, height: 900 });

  // `metered`, opened by the newsletter: the free article, then the limit.
  await forget(page);
  await set({ form: 'metered', opensWith: 'newsletter' });
  await page.goto(at('een'));
  await readOn(page);
  await expect(wall).toBeHidden();
  await page.goto(at('twee'));
  const limit = wall.getByRole('heading', { name: 'Je 1 gratis artikel van deze maand is op' });
  await expect(limit).toBeVisible();
  await expect(end('twee')).toBeHidden();
  await duskFollowsReading(page);
  await wall.scrollIntoViewIfNeeded();
  await darkensThePage(page, 'limit');
  await look(page, 'metered newsletter');
  // Another tab of the article read for free stays open.
  await page.goto(at('een'));
  await expect(end('een')).toBeVisible();
  await expect(wall).toBeHidden();

  // Signing up at once: the script holds the post until the core takes it from a person.
  await page.goto(at('twee'));
  await wall.getByLabel('E-mailadres').fill(email);
  await wall.getByRole('checkbox').check();
  await wall.getByRole('button', { name: 'Aanmelden' }).click();
  await expect(wall.getByRole('heading', { name: 'Kijk in je mailbox' })).toBeFocused({
    timeout: 15_000,
  });
  await expect(end('twee')).toBeVisible();
  await look(page, 'metered thanks');
  await expect.poll(() => mailsTo(email), { timeout: 15_000 }).toBe(1);
  await page.goto(at('drie'));
  await readOn(page);
  await expect(wall).toBeHidden();

  // `metered`, opened by a subscription, from the next page on: the newsletter's mark opens
  // nothing now, and neither does a free account.
  await set({ form: 'metered', opensWith: 'subscription' });
  await page.goto(at('twee'));
  await expect(end('twee')).toBeHidden();
  await expect(wall.getByText('De nieuwsbrief opent dit artikel niet.')).toBeVisible();
  await look(page, 'metered subscription');
  await wall.getByRole('link', { name: 'Log in' }).click();
  await signInHere(page, email);
  await page.getByRole('link', { name: 'Lees verder in het artikel' }).click();
  await expect(page).toHaveURL(at('twee'));
  await expect(end('twee')).toBeHidden();
  // With the paid tier the reader's own page marks this browser, and the article opens.
  await grantTier(email);
  await page.goto(`${origin}/reader`);
  await page.goto(at('twee'));
  await expect(end('twee')).toBeVisible();
  await expect(wall).toBeHidden();

  // The wall on the closed article, as a visitor sees it, whatever the form.
  await page.context().clearCookies();
  await page.goto(at('besloten'));
  await expect(wall.getByRole('link', { name: /^(Word lid|Bekijk het)/ })).toBeVisible();
  await wall.scrollIntoViewIfNeeded();
  await darkensThePage(page, 'closed');
  await look(page, 'wall');

  await byKeyboard(page, { at, set, email: `toets-${email}` });

  // A browser that keeps nothing: every article is the first one.
  await page.addInitScript(() =>
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('denied', 'SecurityError');
      },
    })
  );
  await page.goto(at('drie'));
  await readOn(page);
  await expect(end('drie')).toBeVisible();
  await expect(wall).toBeHidden();
}

/** Without JavaScript: nothing is counted or covered, and the newsletter is a page of its own. */
async function withoutScript(page: Page, { at, set, email, origin, formId }: Walk) {
  await set({ form: 'metered' });
  await page.goto(at('een'));
  await page.goto(at('twee'));
  await expect(page.getByText('SLOT van twee.')).toBeVisible();
  const wall = page.locator('.wall');
  await expect(wall.getByRole('heading', { name: 'Fijn dat je leest' })).toBeVisible();
  await expect(wall.locator('form')).toBeHidden();
  await expect(wall.getByRole('button')).toHaveCount(0);
  await wall.getByRole('link', { name: 'Ontvang de nieuwsbrief' }).click();
  await expect(page).toHaveURL(`${origin}/_forms/${formId}?from=%2Farticles%2Ftwee`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Ontvang de nieuwsbrief');
  await page.getByLabel('E-mailadres').fill(email);
  await page.getByRole('checkbox').check();
  await page.waitForTimeout(3200);
  await page.getByRole('button', { name: 'Aanmelden' }).click();
  await expect(page).toHaveURL(/followed/);
  await page.getByRole('link', { name: 'Lees verder in het artikel' }).click();
  await expect(page).toHaveURL(at('twee'));
  await expect.poll(() => mailsTo(email), { timeout: 15_000 }).toBe(1);
}
