// The invitation of a team member, on the team screen: inviting someone as editor puts one mail in
// the console mailer's spool whose link lands on the admin's login; "Last active" shows a time for
// the admin and "not yet" for the invitation; "Send again" mails once more and is then refused for
// the day. In the a11y project, axe and the UI gate for the row of an open invitation, which has
// three actions, at 320 CSS px and 200% text. Who gets a mail and when it stops is the core
// record (`operators/invite-mail.test.ts`); the Postgres side is `db/src/operators.test.ts`.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Browser, type Page } from '@playwright/test';
import { systemPrincipal, useCases } from '@mycel/core';
import { expectNoAxeViolations } from '../axe';
import { tenantId, withInvoker } from '../invoker';
import { NARROW, TEXT_SIZES, layoutGate, setTextSize } from '../layout';
import { ADMIN, forwarded, login } from '../login';
import { isA11y } from '../project';

/** The invitation mails spooled to `to`. */
const invitations = (to: string): { subject: string; text: string }[] => {
  const dir = process.env['MAIL_SPOOL_DIR'];
  if (!dir) throw new Error('MAIL_SPOOL_DIR is not set; run through scripts/e2e/e2e.mjs');
  return readdirSync(dir)
    .map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')))
    .filter((m) => m.to.email === to && /uitgenodigd/.test(m.subject));
};

export async function exerciseInvitation(page: Page, browser: Browser, project: string) {
  const email = `invite-${project}-${Date.now().toString(36)}@probe.test`;
  const probe = await tenantId();
  await login(page, '/admin/probe/leden', ADMIN, { 'accept-language': 'nl' });
  try {
    await page.getByRole('button', { name: 'Iemand uitnodigen' }).click();
    const dialog = page.getByRole('dialog', { name: 'Iemand uitnodigen' });
    await expect(dialog).toContainText('Er gaat een uitnodiging per mail naar dit adres.');
    await dialog.getByLabel('E-mailadres').fill(email);
    await dialog.getByRole('radio', { name: /^Redacteur/ }).check();
    await dialog.getByRole('button', { name: 'Uitnodigen' }).click();
    await expect(page.getByRole('status')).toContainText(`${email} is uitgenodigd.`);

    // The mail: in the language of the site, naming the role, its link on the admin's login.
    await expect.poll(() => invitations(email).length, { timeout: 15_000 }).toBe(1);
    const [mail] = invitations(email);
    expect(mail!.text).toContain('als redacteur');
    const link = mail!.text.split('\n').find((line) => line.includes('/admin/probe'))!;
    expect(new URL(link).pathname).toBe('/admin/probe');
    const visitor = await browser.newPage({ locale: 'nl-NL', extraHTTPHeaders: forwarded() });
    await visitor.goto(link);
    await expect(visitor.getByRole('heading', { level: 1, name: 'Inloggen' })).toBeVisible();
    await visitor.close();

    const row = () => page.getByRole('row', { name: new RegExp(email) });
    await expect(page.getByRole('columnheader', { name: 'Laatst actief' })).toBeVisible();
    await expect(page.getByRole('row', { name: new RegExp(ADMIN) }).locator('time')).toHaveCount(1);
    await expect(row()).toContainText('nog niet');
    await row().getByRole('button', { name: 'Opnieuw sturen' }).click();
    await expect(page.getByRole('status')).toContainText('De uitnodiging is opnieuw gestuurd.');
    await expect.poll(() => invitations(email).length, { timeout: 15_000 }).toBe(2);
    await row().getByRole('button', { name: 'Opnieuw sturen' }).click();
    await expect(page.getByRole('alert')).toContainText('Er ging vandaag al een uitnodiging');
    expect(invitations(email)).toHaveLength(2);

    if (!isA11y()) return;
    await expectNoAxeViolations(page);
    await page.goto('/admin/probe/leden');
    await page.setViewportSize(NARROW);
    for (const text of TEXT_SIZES) {
      // One menu under the name holds the row's actions here; reloaded, it is closed again.
      await page.reload();
      await setTextSize(page, text);
      await expect(row().getByRole('button', { name: 'Opnieuw sturen' })).toHaveCount(0);
      await row().locator('.ui-row-menu > summary').click();
      await expect(row().getByRole('button', { name: 'Opnieuw sturen' })).toBeVisible();
      // The label starts where its actions start, not in the middle of the stacked row. Within a
      // button's own padding: an action as wide as the row (CI's fonts at 200%) centres in it.
      const starts = await row()
        .locator('.ui-row-menu > summary, .ui-row-menu .ui-button:visible')
        .evaluateAll((all) =>
          all.map((e) => {
            const label = document.createRange();
            label.selectNodeContents(e);
            return label.getBoundingClientRect().left;
          })
        );
      expect(Math.max(...starts) - Math.min(...starts), `left edges ${starts}`).toBeLessThan(8);
      await layoutGate(page, `team with an open invitation at ${text}`, 'main');
    }
    await row().screenshot({ path: '../../.scratch/team-invitation-320-200.png' });
  } finally {
    await withInvoker(async (invoker) => {
      const system = systemPrincipal(probe, 'e2e');
      const { members } = await invoker.run(useCases.listMembers, system, {});
      const found = members.find((m) => m.email === email);
      if (found) await invoker.run(useCases.removeMember, system, { operatorId: found.operatorId });
    });
  }
}
