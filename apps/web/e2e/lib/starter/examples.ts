// The examples of a new site in the admin, in both projects, so also without JavaScript: the
// label is on what nobody saved, an administrator changes one page, and the question before the
// site goes public leads to the screen that shows what goes and what stays. After it that page and
// the home page are left, with a menu and links that all lead somewhere. A site of its own.
// Each screen of this flow is measured here, at 320 CSS px in both text sizes, because site
// `probe` of the UI gate has no examples. What stays for which reason, and what happens to menu,
// home page and petition, is core's `starter/examples.test.ts`.
import { expect, test, type Page } from '@playwright/test';
import { systemPrincipal, useCases } from '@mycel/core';
import { expectNoAxeViolations } from '../axe';
import { editorReady, reloadsEditor } from '../editor';
import { asOwner, withInvoker } from '../invoker';
import { NARROW, TEXT_SIZES, layoutGate, setTextSize } from '../layout';
import { login } from '../login';
import { flowLanguage, isA11y } from '../project';
import { newSite, walk } from './new-site';

const COPY = {
  nl: {
    left: '7 voorbeelden op deze site heb je nog niet aangepast.',
    clearLink: 'Voorbeelden opruimen',
    save: 'Opslaan',
    open: 'Zet de site openbaar',
    question: 'Mogen de voorbeelden eerst weg?',
    keep: 'Zet openbaar met de voorbeelden erbij',
    clearFirst: 'Eerst voorbeelden opruimen',
    goes: 'Dit gaat naar de prullenbak',
    stays: 'Dit blijft staan',
    clear: 'Zet 5 voorbeelden in de prullenbak',
    done: 'De voorbeelden staan in de prullenbak.',
    isOpen: 'De site is openbaar.',
  },
  en: {
    left: 'You have not changed 7 examples on this site yet.',
    clearLink: 'Clear the examples',
    save: 'Save',
    open: 'Make the site public',
    question: 'May the examples go first?',
    keep: 'Make it public with the examples',
    clearFirst: 'Clear the examples first',
    goes: 'This goes to the trash',
    stays: 'This stays',
    clear: 'Move 5 examples to the trash',
    done: 'The examples are in the trash.',
    isOpen: 'The site is public.',
  },
} as const;

/** The titles of the open list and whether each is labelled an example, in order of title. */
const rows = (page: Page) =>
  page
    .locator('#content-table tbody th > a')
    .evaluateAll((links) =>
      links
        .map(
          (a) => `${a.firstElementChild!.textContent}${a.querySelector('.ui-badge') ? ' *' : ''}`
        )
        .sort()
    );

async function measure(page: Page, label: string, within = 'main') {
  const wide = page.viewportSize()!;
  const shot = (size: string) =>
    page.screenshot({ path: test.info().outputPath(`${label}-${size}.png`), fullPage: true });
  if (isA11y()) await expectNoAxeViolations(page, { label, dark: true });
  await layoutGate(page, label, within);
  await shot('1280');
  await page.setViewportSize(NARROW);
  for (const size of TEXT_SIZES) {
    await setTextSize(page, size);
    await layoutGate(page, `${label} at 320px / ${size}`, within);
    await shot(`320-${size}`);
  }
  await setTextSize(page, '16px');
  await page.setViewportSize(wide);
}

export async function exerciseExamples(page: Page) {
  test.setTimeout(90_000); // a site is made, and every page of it is walked at the end
  const lang = flowLanguage();
  const copy = COPY[lang];
  const site = await newSite(`voorbeeld-${lang}`, { topic: 'nature_climate' });
  const system = systemPrincipal(site.id, 'e2e');
  const email = `${site.slug}@probe.test`;
  const close = () =>
    withInvoker((invoker) =>
      invoker.run(useCases.updateSiteVisibility, system, { visibility: 'closed' })
    );
  await withInvoker((invoker) =>
    invoker.run(useCases.inviteMember, system, { email, capabilities: ['tenant:admin'] })
  );
  await asOwner(async (owner) => {
    await owner
      .updateTable('operators')
      .set({ ui_locale: lang })
      .where('email', '=', email)
      .execute();
    await owner
      .updateTable('tenants')
      .set({ entitlements: JSON.stringify({ public_site: true }) })
      .where('id', '=', site.id)
      .execute();
  });
  await close();

  const list = `/admin/${site.slug}/content?type=page`;
  const domains = `/admin/${site.slug}/domeinen`;
  await login(page, list, email);
  expect(await rows(page)).toEqual([
    'Bewonerscomité Wilgenpark en omgeving *',
    'Meer groen in de buurt *',
    'Nieuws *',
    'Nieuwsbrief',
    'Over ons *',
  ]);
  const line = page.locator('.ui-action-line');
  await expect(line).toContainText(copy.left);
  await measure(page, `list-${lang}`);
  // Only where an example stands; a new site has no vacancies.
  await page.goto(`${list}&profile=vacancy`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(line).toHaveCount(0);
  await page.goto(list);

  // One page becomes the site's own.
  await page.getByRole('link', { name: /^Over ons/ }).click();
  await editorReady(page);
  await page.locator('#title\\.nl').fill('Over het comité');
  await reloadsEditor(page, () =>
    page.getByRole('button', { name: copy.save, exact: true }).click()
  );
  await page.goto(list);
  expect(await rows(page)).toEqual([
    'Bewonerscomité Wilgenpark en omgeving *',
    'Meer groen in de buurt *',
    'Nieuws *',
    'Nieuwsbrief',
    'Over het comité',
  ]);

  // Going public asks about the rest, and leaves it to the administrator.
  const ask = async () => {
    await page.goto(domains);
    await page.getByRole('button', { name: copy.open }).click();
    await expect(page.getByRole('heading', { name: copy.question })).toBeVisible();
  };
  await ask();
  await measure(page, `question-${lang}`, 'dialog[open]');
  await page.getByRole('button', { name: copy.keep }).click();
  await expect(page.getByText(copy.isOpen, { exact: true })).toBeVisible();
  await close();
  await ask();
  await page.getByRole('link', { name: copy.clearFirst }).click();

  // What goes and what stays, then one button.
  const names = (part: string) =>
    page.getByRole('region', { name: part }).locator('.ui-row a').allTextContents();
  expect(await names(copy.goes)).toEqual([
    'Meer groen in de buurt',
    'Nieuws',
    'Zo maak je deze site van jullie',
    'Drie dingen die je vandaag kunt doen',
    'We zijn begonnen',
  ]);
  // The home page, and the form of the petition that closes.
  expect(await names(copy.stays)).toEqual([
    'Bewonerscomité Wilgenpark en omgeving',
    'Meer groen in de buurt',
  ]);
  // An address under `content/` that is no editor, so the menu does not start as a rail.
  if (isA11y()) await expect(page.locator('html')).toHaveAttribute('data-admin-nav', 'full');
  await measure(page, `examples-${lang}`);
  await page.getByRole('button', { name: copy.clear }).click();
  await expect(page.getByText(copy.done)).toBeVisible();
  await page.getByRole('button', { name: copy.open }).click();
  await expect(page.getByText(copy.isOpen, { exact: true })).toBeVisible();

  await page.goto(list);
  expect(await rows(page)).toEqual([
    'Bewonerscomité Wilgenpark en omgeving *',
    'Nieuwsbrief',
    'Over het comité',
  ]);
  await expect(line).toHaveCount(0);
  if (isA11y()) expect(await walk(page, site.origin)).toEqual(['/', '/over-ons', '/search']);
}
