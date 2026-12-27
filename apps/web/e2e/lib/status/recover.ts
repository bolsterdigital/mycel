// The status page without JavaScript (admin.spec.ts, which stands at its size budget): the verdict,
// a stuck task tried again and another closed, mail that was given up offered again, and all of it
// in the log. What the pieces are is in the comment on that suite.
import { expect, test, type Page } from '@playwright/test';
import { expectNoAxeViolations } from '../axe';
import { finishJobs, stuckJob } from '../invoker';
import { login } from '../login';
import { offerAgain, openWithRefusedMail } from './refused-mail';

/** A task's row; its technical type is in the folded details, so the row is found by it. */
export const row = (page: Page, type: string) => page.locator('#jobs li.ui-row', { hasText: type });
export const verdict = (page: Page) =>
  page.getByRole('region', { name: /aandacht|Alles loopt|onbekend/ });

export async function recoverStuckWork(page: Page): Promise<void> {
  const run = `${test.info().project.name}-${Date.now()}`;
  const retried = `e2e.status.${run}.retry`;
  const closed = `e2e.status.${run}.close`;
  const ids = [await stuckJob(retried), await stuckJob(closed)];
  let settleMail = async () => {};
  try {
    await login(page, '/admin/probe');
    await page
      .locator('.ui-navgroup-disclosure > summary')
      .filter({ hasText: /^Beheer$/ })
      .click();
    await page.getByRole('link', { name: 'Beheer', exact: true }).click();
    await page.getByRole('main').getByRole('link', { name: 'Status', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Status' })).toBeVisible();

    // The verdict first, with its moment and a link to where the task can be recovered.
    await expect(verdict(page)).toHaveClass(/attention/);
    await expect(verdict(page)).toContainText('Gecontroleerd');
    await expect(
      verdict(page).getByRole('link', { name: /mislukten? bij elke poging/ })
    ).toHaveAttribute('href', '#jobs');

    // In words first; the type and the attempts only behind "Technische details".
    await expect(row(page, retried).getByRole('heading', { level: 3 })).toHaveText('Andere taak');
    await expect(row(page, retried)).toContainText('10 keer mislukt');
    await expect(row(page, retried)).toContainText('delivery failed for [email]');
    await expect(row(page, retried).getByText(retried).first()).toBeHidden();
    await row(page, retried).getByText('Technische details').click();
    await expect(row(page, retried)).toContainText('10 van 10');
    await expect(page.locator('main')).not.toContainText('e2e-payload');
    await expectNoAxeViolations(page);

    // The diagnosis is on the page, folded and redacted, before anyone shares it.
    await page.getByText('Toon de diagnose').click();
    const diagnosis = page.locator('pre.diagnosis');
    await expect(diagnosis).toContainText('site: probe');
    await expect(diagnosis).toContainText(`- ${retried} `);
    await expect(diagnosis).not.toContainText('@');
    await expect(page.getByLabel('Diagnose, om te selecteren en kopiëren')).toHaveValue(
      /site: probe/
    );

    await row(page, retried).getByRole('button', { name: 'Opnieuw proberen' }).click();
    await expect(page.locator('.ui-notice[role="status"]')).toContainText('De taak draait opnieuw');
    await expect(row(page, retried)).toHaveCount(0);

    // Closing asks first, in the row; a disclosure, so it works without JS too.
    await row(page, closed).getByText('Afsluiten', { exact: true }).click();
    await expect(row(page, closed)).toContainText('De taak draait niet meer');
    await expectNoAxeViolations(page);
    await row(page, closed)
      .getByRole('button', { name: /Ja, sluit deze taak af/ })
      .click();
    await expect(page.locator('.ui-notice[role="status"]')).toContainText('De taak is afgesloten.');
    await expect(row(page, closed)).toHaveCount(0);

    // Mail the provider refuses waits by itself; what was given up goes out on request.
    settleMail = await openWithRefusedMail(page);
    await offerAgain(page).click();
    await expect(page.locator('.ui-notice[role="status"]')).toContainText(
      'De opgegeven mail wordt opnieuw aangeboden.'
    );

    // All three recoveries are in the latest actions.
    const actions = page.getByRole('region', { name: 'Laatste acties' });
    await expect(actions).toContainText('Vastgelopen taak afgesloten');
    await expect(actions).toContainText('Vastgelopen taak opnieuw geprobeerd');
    await expect(actions).toContainText('Opgegeven mail opnieuw aangeboden');

    // The log has them too, by the member's name, and its filter is a GET form without JS.
    await actions.getByRole('link', { name: 'Alle acties in het logboek' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Logboek' })).toBeVisible();
    await page.getByLabel('Handeling').selectOption({ label: 'Vastgelopen taak afgesloten' });
    await page.getByRole('button', { name: 'Filteren' }).click();
    await expect(page).toHaveURL(/operation=ops\.job\.close/);
    const log = page.locator('#audit-table tbody tr');
    await expect(log.first()).toContainText('Vastgelopen taak afgesloten');
    await expect(log.first()).toContainText('Gelukt');
    await expect(log.first()).not.toContainText('Een teamlid');
    await expect(page.locator('#audit-table')).not.toContainText('opnieuw geprobeerd');
    await expectNoAxeViolations(page);
  } finally {
    await settleMail();
    await finishJobs(ids);
  }
}
