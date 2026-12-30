// The announcement bar in the admin, in both projects, so also without JavaScript: from an empty
// list to a bar visitors see, by choosing where it leads and nothing more; a second one from the
// button on a campaign, which takes over later; the box on a page; and off the site again. With
// JavaScript the preview and the sentences follow what is filled in, without it they are right
// after each save. The form and the list are measured here as they are in use, at 320 CSS px in both
// text sizes; empty they are routes of the UI gate.
// Which bar shows when is core's (`announcements/service.test.ts`), what the admin says about it
// `src/lib/admin/announcements/words.test.ts`, and the bar on the site is `bar.ts`.
// Rejected: a click per use case, refusals included, which the registry's conformance suites and
// `src/lib/server/announcements/admin.test.ts` prove without a browser.
import { expect, test, type Page } from '@playwright/test';
import { useCases } from '@mycel/core';
import { expectNoAxeViolations } from '../axe';
import { editorReady, reloadsEditor, showEditorTab } from '../editor';
import { tabStops } from '../focus/tab-stops';
import { asOwner, withInvoker } from '../invoker';
import { NARROW, TEXT_SIZES, layoutGate, setTextSize } from '../layout';
import { login } from '../login';
import { flowLanguage, isA11y } from '../project';
import { seed } from './bar';

const COPY = {
  nl: {
    empty: 'Nog geen balk',
    make: 'Nieuwe balk',
    target: 'Waar leidt de balk heen?',
    text: 'Tekst',
    begin: 'Begin',
    petition: 'Actie petitie',
    fallback: 'Standaard: de titel, “Actie petitie”',
    now: 'Te zien zodra je hem op de site zet, zolang de petitie loopt.',
    words: 'Teken vóór de raad beslist',
    drafted: 'Opgeslagen als concept. De balk staat nog niet op de site.',
    publish: 'Zet op de site',
    keep: 'Opslaan als concept',
    cancel: 'Annuleren',
    on: 'De balk is aangezet.',
    showing: 'Nu te zien',
    fromCampaign: 'Maak een balk',
    others: 'Op de site staat nu “Teken vóór de raad beslist”, zolang de petitie loopt.',
    period: 'vanaf 1 mrt 2099, 09:00, zolang de inschrijving loopt',
    aside: 'Die gaat opzij vanaf zondag 1 maart 2099 om 09:00.',
    later: 'Neemt het over',
    settings: 'Instellingen',
    box: 'Geen balk op deze pagina',
    save: 'Opslaan',
    unpublish: 'Haal van de site',
    draft: 'Concept',
    remove: 'Verwijderen',
    confirm: 'Ja, verwijderen',
    gone: 'De balk is verwijderd.',
  },
  en: {
    empty: 'No bar yet',
    make: 'New bar',
    target: 'Where does the bar lead?',
    text: 'Text',
    begin: 'Begins',
    petition: 'Actie petitie',
    fallback: 'Default: the title, “Actie petitie”',
    now: 'Shows as soon as you put it on the site, while the petition is open.',
    words: 'Sign before the council decides',
    drafted: 'Saved as a draft. The bar is not on the site yet.',
    publish: 'Put on the site',
    keep: 'Save as draft',
    cancel: 'Cancel',
    on: 'The bar is on.',
    showing: 'Showing now',
    fromCampaign: 'Make a bar',
    others: 'The site now shows “Sign before the council decides”, while the petition is open.',
    period: 'from Mar 1, 2099, 9:00 AM, while the signup is open',
    aside: 'It steps aside from Sunday, March 1, 2099 at 9:00 AM.',
    later: 'Takes over',
    settings: 'Settings',
    box: 'No announcement bar on this page',
    save: 'Save',
    unpublish: 'Take off the site',
    draft: 'Draft',
    remove: 'Delete',
    confirm: 'Yes, delete',
    gone: 'The bar is deleted.',
  },
} as const;

async function measure(page: Page, label: string) {
  const wide = page.viewportSize()!;
  const shot = (size: string) =>
    page.screenshot({ path: test.info().outputPath(`${label}-${size}.png`), fullPage: true });
  if (isA11y()) await expectNoAxeViolations(page, { label, dark: true });
  await layoutGate(page, label, 'main');
  await shot('1280');
  await page.setViewportSize(NARROW);
  for (const size of TEXT_SIZES) {
    await setTextSize(page, size);
    await layoutGate(page, `${label} at 320px / ${size}`, 'main');
    await shot(`320-${size}`);
  }
  await setTextSize(page, '16px');
  await page.setViewportSize(wide);
}

/** The last stops of the keyboard on a screen, in order; every stop shows a ring around its words. */
async function lastStops(page: Page, count: number) {
  const stops = await tabStops(page, 'main');
  expect(stops.filter(({ ring, hidden, struck }) => !ring || hidden || struck)).toEqual([]);
  return stops.slice(-count).map(({ name }) => name);
}

export async function exerciseAnnouncementAdmin(page: Page) {
  test.setTimeout(90_000); // a site is made, and every screen is measured in two widths
  const lang = flowLanguage();
  const copy = COPY[lang];
  const { slug, by, petition, signup, silent } = await seed();
  const email = `${slug}@probe.test`;
  await withInvoker((invoker) =>
    invoker.run(useCases.inviteMember, by, { email, capabilities: ['tenant:admin'] })
  );
  await asOwner((owner) =>
    owner.updateTable('operators').set({ ui_locale: lang }).where('email', '=', email).execute()
  );
  const list = `/admin/${slug}/announcements`;
  /** What a visitor of an ordinary page reads in the bar, or null. */
  const onSite = async () => {
    const html = await (await page.request.get(`/${slug}/over`)).text();
    return /class="sa-text[^"]*"[^>]*>([^<]*)</.exec(html)?.[1]?.trim() ?? null;
  };
  const inPreview = (part: string) =>
    page.locator('iframe[data-bar-preview]').first().contentFrame().locator(`.sa-${part}`);
  const fact = (name: string) => page.locator(`main [data-fact="${name}"]`);

  await login(page, list, email);
  await expect(page.getByRole('heading', { name: copy.empty })).toBeVisible();

  // A target is all it takes. The rest is said under each field, and shown on top.
  await page.getByRole('link', { name: copy.make }).click();
  if (isA11y()) {
    await page.getByRole('combobox', { name: copy.target }).fill('petitie');
    await page.getByRole('option', { name: copy.petition }).click();
    await expect(inPreview('text')).toHaveText(copy.petition);
    await expect(fact('text')).toHaveText(copy.fallback);
    await expect(fact('when')).toHaveText(copy.now);
  } else await page.locator('#bar-target').selectOption(petition);
  const text = page.getByRole('textbox', { name: copy.text, exact: true });
  await text.fill(copy.words);
  if (isA11y()) await expect(inPreview('text')).toHaveText(copy.words);

  // Enter keeps it a draft; only the button puts it on the site.
  await text.press('Enter');
  await expect(page.getByText(copy.drafted)).toBeVisible();
  await expect(inPreview('text')).toHaveText(copy.words);
  await expect(fact('text')).toHaveText(copy.fallback);
  await expect(fact('when')).toHaveText(copy.now);
  expect(await onSite()).toBeNull();
  await measure(page, `draft-${lang}`);
  await page.getByRole('button', { name: copy.publish }).click();
  await expect(page.getByText(copy.on)).toBeVisible();
  const row = (words: string) => page.getByRole('row').filter({ hasText: words });
  await expect(row(copy.words)).toContainText(copy.showing);
  expect(await onSite()).toBe(copy.words);

  // From a campaign: filled in, and it says which bar is on the site now.
  await page.goto(`/admin/${slug}/content/${signup}`);
  await editorReady(page);
  await page.getByRole('link', { name: copy.fromCampaign }).click();
  await expect(page.locator('#bar-target')).toHaveValue(signup);
  await expect(fact('others')).toContainText(copy.others);
  await page.getByLabel(copy.begin, { exact: true }).fill('2099-03-01T09:00');
  if (isA11y()) await expect(fact('others')).toContainText(copy.aside);
  await measure(page, `campaign-${lang}`);
  if (isA11y())
    expect(await lastStops(page, 4)).toEqual(['endsAt', copy.publish, copy.keep, copy.cancel]);
  await page.getByRole('button', { name: copy.publish }).click();
  await expect(row('Actie aanmelden')).toContainText(copy.later);
  await expect(row('Actie aanmelden')).toContainText(copy.period);
  await expect(row(copy.words)).toContainText(copy.showing);
  await measure(page, `list-${lang}`);
  if (isA11y())
    expect(await lastStops(page, 4)).toEqual([
      'Actie aanmelden',
      copy.unpublish,
      copy.words,
      copy.unpublish,
    ]);

  // The box on a page: this one was seeded without a bar.
  await page.goto(`/admin/${slug}/content/${silent}`);
  await editorReady(page);
  await showEditorTab(page, copy.settings);
  // Closed, the fold says what is ticked in it.
  await page.locator('summary', { hasText: copy.box }).click();
  const box = page.getByRole('checkbox', { name: copy.box });
  await expect(box).toBeChecked();
  await box.uncheck();
  await reloadsEditor(page, () =>
    page.getByRole('button', { name: copy.save, exact: true }).first().click()
  );
  await expect(page.locator('#noAnnouncement')).not.toBeChecked();

  // Off the site, and then gone.
  await page.goto(list);
  await row(copy.words).getByRole('button', { name: copy.unpublish }).click();
  await expect(row(copy.words)).toContainText(copy.draft);
  expect(await onSite()).toBeNull();
  await page.getByRole('link', { name: copy.words }).click();
  await page.getByText(copy.remove, { exact: true }).click();
  await page.getByRole('button', { name: copy.confirm }).click();
  await expect(page.getByText(copy.gone)).toBeVisible();
  await expect(row(copy.words)).toHaveCount(0);
}
