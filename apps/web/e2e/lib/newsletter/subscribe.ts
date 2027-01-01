// From a shared edition to subscriber and back to reading, as a visitor walks it: the
// button at the top, the form under the text, the mail, the confirmation and the newest edition.
// Every page on the way passes at 320 px and 200% text. Both browser projects walk it, so also
// without JavaScript.
import { expect, test, type Page } from '@playwright/test';
import { expectNoAxeViolations } from '../axe';
import { pastMinimumFillTime } from '../form';
import { layoutGate, setTextSize } from '../layout';
import { spooled } from '../mail/follow';
import { isA11y } from '../project';

const COPY = {
  nl: {
    get: 'Ontvang de volgende editie',
    email: 'E-mailadres',
    send: 'Aanmelden',
    mailed: 'Kijk in je mailbox',
    back: 'Terug naar de editie',
    confirm: 'Bevestig mijn inschrijving',
    done: 'Je bent aangemeld',
    again: 'Al bevestigd',
    latest: 'Lees de laatste editie: ',
    all: 'Alle edities',
  },
  en: {
    get: 'Get the next edition',
    email: 'Email',
    send: 'Sign up',
    mailed: 'Check your inbox',
    back: 'Back to the edition',
    confirm: 'Confirm my subscription',
    done: 'You are subscribed',
    again: 'Already confirmed',
    latest: 'Read the latest edition: ',
    all: 'All editions',
  },
};

/** One of the pages that say what happened: one edge for title and text, and links that work. */
async function moment(page: Page, title: string, links: string[], label: string) {
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
  await setTextSize(page, '200%');
  await layoutGate(page, label, 'main');
  await expectNoAxeViolations(page, { label });
  if (isA11y())
    await page.screenshot({ path: test.info().outputPath(`${label}-320-200.png`), fullPage: true });
  const edges = await page
    .locator('main > *')
    .evaluateAll((all) => all.map((el) => Math.round(el.getBoundingClientRect().left)));
  expect(new Set(edges).size, `${label}: one left edge`).toBe(1);
  expect(
    await page.locator('main h1').evaluate((h1) => getComputedStyle(h1).textAlign),
    `${label}: the title starts where the text starts`
  ).toBe('start');
  await expect(page.locator('main a')).toHaveText(links);
  // Resolved by the page: the mail leads to the site's own hostname.
  const targets = await page
    .locator('main a')
    .evaluateAll((all) => all.map((a) => (a as HTMLAnchorElement).href));
  for (const target of targets) expect((await page.request.get(target)).status()).toBe(200);
}

export async function subscribeFromEdition(
  page: Page,
  {
    locale,
    list,
    edition,
    latest,
    name,
    promise,
  }: {
    locale: 'nl' | 'en';
    list: string;
    /** The address of the shared edition. */
    edition: string;
    /** The newest edition: its title and the end of its address. */
    latest: { title: string; path: string };
    /** The title of the archive page, which names the newsletter. */
    name: string;
    /** What the archive page promises, above the form under the edition. */
    promise: string;
  }
) {
  const t = COPY[locale];
  const email = `lezer-${list}-${locale}@example.org`;
  await page.goto(edition);
  const get = page.getByRole('link', { name: t.get });
  expect((await get.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  expect(await get.evaluate((a) => getComputedStyle(a).hyphens)).toBe('none');
  await get.focus();
  await page.keyboard.press('Enter');
  const address = page.getByLabel(t.email);
  await expect(address).toBeInViewport();
  await expect(page.locator('main .form-intro')).toHaveText(promise);
  await page.keyboard.press('Tab');
  await expect(address).toBeFocused();
  await address.fill(email);
  await page.locator('main form input[type=checkbox]').check();
  await pastMinimumFillTime(page);
  await page.getByRole('button', { name: t.send }).click();

  await expect(page).toHaveURL(/\/thanks\?back=/);
  await moment(page, t.mailed, [t.back, t.all], `subscribe-mailed-${locale}`);
  await expect(page.getByRole('link', { name: t.back })).toHaveAttribute('href', edition);

  await expect.poll(() => spooled(email).length, { timeout: 15_000 }).toBe(1);
  const link = /https?:\/\/\S+\/confirm\?token=\S+/.exec(spooled(email)[0]!.text)![0];
  await page.goto(link);
  await page.getByRole('button', { name: t.confirm }).click();
  // The address says which newsletter, never who: no token, address or person.
  await expect(page).toHaveURL(new RegExp(`/confirm/confirmed\\?locale=${locale}&list=${list}$`));
  const reading = [t.latest + latest.title, t.all];
  await moment(page, t.done, reading, `subscribe-done-${locale}`);
  await expect(page.locator('main')).toContainText(name);

  await page.goto(link);
  await moment(page, t.again, reading, `subscribe-again-${locale}`);
  await page.getByRole('link', { name: t.latest }).click();
  await expect(page).toHaveURL(new RegExp(`${latest.path}$`));
  await expect(page.getByRole('heading', { level: 1, name: latest.title })).toBeVisible();
}
