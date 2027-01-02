// The native mail authoring controls and the public submission share a real worker and spool.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { useCases, type Principal } from '@mycel/core';
import { outlineProblems } from '../admin/outline';
import { expectNoAxeViolations } from '../axe';
import { withInvoker } from '../invoker';
import { layoutGate, NARROW, setTextSize } from '../layout';
import { readIn, writeBoth } from './panel';

export type MailFixture = ReturnType<typeof mailFixture>;
export function mailFixture(slug: string) {
  return {
    team: [`team-${slug}@probe.test`, `backup-${slug}@probe.test`],
    matched: `sighting-${slug}@probe.test`,
    unmatched: `question-${slug}@probe.test`,
    notification: 'Waarneming',
    receipt: 'Bedankt voor je bericht',
    /** What the visitor ticks, and how the mail, the list and the file say it. */
    places: ['In de stad', 'Langs de rivier'],
  };
}

export async function authorMail(
  page: Page,
  locale: string,
  fixture: MailFixture,
  operatorEmail: string
) {
  const panel = page.locator('#form-notifications');
  const off = panel.getByText(locale === 'nl' ? 'Er gaat geen mail uit' : 'No mail goes out');
  await expect(off).toBeVisible();
  await panel.locator('a[href*="editMail=receipt"]').click();
  const receipt = panel.locator('form:has(#mail-receipt-enabled)');
  await receipt.locator('[name="enabled"]').check();
  await receipt.locator('[name="subject.nl"]').fill(fixture.receipt);
  await receipt.locator('[name="subject.en"]').fill('Thanks for getting in touch');
  const body = receipt.locator('[name="text.nl"]');
  await body.fill('Dag !');
  const tokenPicker = receipt.locator('details.tokens').nth(2);
  await tokenPicker.locator('summary').click();
  if (test.info().project.use.javaScriptEnabled === false) {
    await expect(tokenPicker.locator('code').filter({ hasText: '{{field:naam}}' })).toBeVisible();
    await body.fill('Dag {{field:naam}}!');
  } else {
    await body.evaluate((input) => (input as HTMLTextAreaElement).setSelectionRange(4, 4));
    await tokenPicker.getByRole('button', { name: locale === 'nl' ? 'Naam' : 'Name' }).click();
    await expect(body).toHaveValue('Dag {{field:naam}}!');
  }
  await receipt.locator('.ui-actions button[type="submit"]').click();
  await expect(page.locator('[role="alert"]')).toHaveCount(0);

  await panel.locator('#mail-new a').click();
  // A notification has a page of its own, under the same tabs.
  const own = page.locator('#form-notification');
  const all = page.locator('button[name="leave"][value="notifications"]');
  const save = own.locator('#settings-editor .ui-actions button:not([formaction])').first();
  await expect(page.locator('main .ui-subnav [aria-current="page"]')).toHaveText(
    locale === 'nl' ? 'Meldingen' : 'Notifications'
  );
  for (const [index, address] of fixture.team.entries()) {
    await own.locator('[name="recipient"]').nth(index).fill(address);
  }
  const condition = own.locator('details:has([name="when.mode"])');
  await expect(condition.locator('summary')).toContainText(locale === 'nl' ? 'Altijd' : 'Always');
  await condition.locator('summary').click();
  await own.locator('[name="when.mode"]').selectOption('atom');
  await own.locator('[name="when.0.field"]').selectOption({
    label: locale === 'nl' ? 'Onderwerp' : 'Subject',
  });
  await own.locator('[name="when.0.optionValue"]').selectOption({
    label: locale === 'nl' ? 'Waarneming' : 'Sighting',
  });
  // An empty text says in grey what the mail gets instead, in its own language.
  await readIn(own, 'en');
  await expect(own.locator('[name="subject.en"]')).toHaveAttribute(
    'placeholder',
    'New form submission'
  );
  await writeBoth(own, 'subject', fixture.notification, 'Sighting');
  await own.locator('[name="text.nl"]').fill('Van {{field:naam}}\n{{answers}}');
  // Leaving asks about it, and what was typed is still there.
  await all.click();
  await page.locator('#settings-leave [value="stay"]').click();
  await expect(own.locator('[name="recipient"]').nth(1)).toHaveValue(fixture.team[1]!);
  await save.click();
  await expect(page).toHaveURL(/\/notifications\/notification-[a-f0-9-]+\?(.*&)?saved=1/);
  await expect(page.locator('[role="alert"]')).toHaveCount(0);
  await all.click();

  await panel.screenshot({ path: test.info().outputPath(`form-mail-off-${locale}.png`) });
  // The notification is switched on, and the row still says that nothing leaves.
  await expect(panel.locator('li[id^="mail-notification-"]')).toContainText(
    locale === 'nl' ? 'Uit, want formuliermail staat uit' : 'Off, because form mail is off'
  );
  await panel.locator('a[href*="editMail=delivery"]').click();
  const enabled = panel.locator('#mail-enabled');
  await expect(enabled).not.toBeChecked();
  await enabled.check();
  await panel.locator('form:has(#mail-enabled) button').click();
  await expect(enabled).toHaveCount(0);
  await expect(off).toHaveCount(0);
  await panel.locator('a[href*="editMail=delivery"]').click();
  await expect(enabled).toBeChecked();
  await panel.locator('form:has(#mail-enabled) button').click();
  // At rest the row says who gets it and when, so nobody opens it only to look.
  const saved = panel.locator('li[id^="mail-notification-"]');
  await expect(saved).toContainText(fixture.team[1]!);
  await expect(saved).toContainText(
    locale === 'nl' ? 'Aan · Onderwerp gelijk aan Waarneming' : 'On · Subject equals Sighting'
  );
  await page.setViewportSize(NARROW);
  await panel.screenshot({ path: test.info().outputPath(`form-mail-rest-${locale}-320.png`) });
  await setTextSize(page, '200%');
  await layoutGate(page, 'form mail at rest at 320px / 200%', '#form-notifications');
  await setTextSize(page, '100%');
  await saved.locator('a').click();
  await expect(own.locator('[name="recipient"]').nth(1)).toHaveValue(fixture.team[1]!);
  await expect(own.locator('[name="subject.en"]')).toHaveValue('Sighting');

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.screenshot({
    path: test.info().outputPath(`form-mail-${locale}-1280.png`),
    fullPage: true,
  });
  await page.setViewportSize(NARROW);
  await setTextSize(page, '200%');
  await layoutGate(page, 'a notification at 320px / 200%', 'main');
  expect(await outlineProblems(page)).toEqual([]);
  await expectNoAxeViolations(page);
  const shot = test.info().outputPath(`form-mail-${locale}-320-200.png`);
  await own.screenshot({ path: shot });
  await test.info().attach('form-mail-320-200', { path: shot, contentType: 'image/png' });

  const sample = page.locator('#form-mail-preview');
  const text = own.locator('[name="text.nl"]');
  const stored = await text.inputValue();
  await text.fill('Nog niet opgeslagen: {{field:naam}}');
  await sample.locator('[name="sample.email"]').fill(fixture.matched);
  await sample.locator('[name="sample.naam"]').fill('Ada');
  await sample.locator('[name="sample.onderwerp"]').selectOption('waarneming');
  await sample.locator('[name="sample.wat_zag_je"]').fill('Een otter in de stad');
  const tryIt = sample.getByRole('button', {
    name: locale === 'nl' ? 'Proef zonder verzending' : 'Test without sending',
    exact: true,
  });
  await tryIt.click();
  // The words as typed, which the page still holds.
  await expect(sample.locator('article')).toContainText('Nog niet opgeslagen: Ada');
  await expect(text).toHaveValue('Nog niet opgeslagen: {{field:naam}}');
  await text.fill(stored);
  await tryIt.click();
  await expect(sample.locator('article')).toContainText('Van Ada');
  // Everything is as stored again, so leaving asks nothing.
  await all.click();
  await expect(saved).toBeInViewport();
  await saved.locator('a').click();
  await sample.locator('[name="sample.email"]').fill(fixture.matched);
  await sample.locator('[name="sample.naam"]').fill('Ada');
  await sample.locator('[name="sample.onderwerp"]').selectOption('waarneming');
  await sample.locator('[name="sample.wat_zag_je"]').fill('Een otter in de stad');

  await setTextSize(page, '200%');
  const controls = sample.locator('.ui-actions').last();
  await layoutGate(page, 'preview and test mail at 320px / 200%', '#form-mail-preview');
  expect(await controls.locator('.ui-button').allTextContents()).toEqual(
    locale === 'nl'
      ? ['Proef zonder verzending', 'Stuur mij een testmail']
      : ['Test without sending', 'Send a test mail to myself']
  );
  for (const control of await controls.locator('.ui-button').all()) {
    const box = await control.boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(44);
    expect(box?.height).toBeGreaterThanOrEqual(44);
    expect(await control.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  }
  await expectNoAxeViolations(page);
  const testShot = test.info().outputPath(`form-test-mail-${locale}-320-200.png`);
  await controls.screenshot({ path: testShot });
  await test.info().attach('form-test-mail-320-200', { path: testShot, contentType: 'image/png' });

  await controls.locator('[formaction^="?/sendTest"]').focus();
  await page.keyboard.press('Enter');
  await expect(sample).toContainText(
    locale === 'nl' ? 'Testmail staat in de wachtrij.' : 'Test mail queued.'
  );
  expect(await mailTo(operatorEmail, /^\[Test\] Waarneming$/)).toMatchObject({
    text: expect.stringMatching(/^Van Ada\s+Naam: Ada\s[^]*Een otter in de stad/),
  });
}

export async function expectMailDelivery(
  principal: Principal,
  formId: string,
  fixture: MailFixture
) {
  const list = await withInvoker((invoker) =>
    invoker.run(useCases.listFormSubmissions, principal, { formId, limit: 10 })
  );
  expect(list.total).toBe(2);
  const matched = list.submissions.find((item) => item.email === fixture.matched);
  const unmatched = list.submissions.find((item) => item.email === fixture.unmatched);
  expect(matched).toBeDefined();
  expect(unmatched).toBeDefined();
  for (const [id, count] of [
    [matched!.id, 3],
    [unmatched!.id, 1],
  ] as const) {
    await expect
      .poll(
        async () =>
          (
            await withInvoker((invoker) =>
              invoker.run(useCases.getFormMailStatus, principal, { submissionId: id })
            )
          ).actions.map((action) => action.state),
        { timeout: 20_000 }
      )
      .toEqual(Array(count).fill('sent'));
  }
  const expected = new Map<string, { subject: string; text: string }>([
    ...fixture.team.map((to) => [to, { subject: fixture.notification, text: 'Van Ada' }] as const),
    [fixture.matched, { subject: fixture.receipt, text: 'Dag Ada!' }] as const,
    [fixture.unmatched, { subject: fixture.receipt, text: 'Dag Bob!' }] as const,
  ]);
  const spool = process.env['MAIL_SPOOL_DIR']!;
  const messages = readdirSync(spool)
    .filter((file) => file.endsWith('.json'))
    .flatMap((file) => {
      const raw = readFileSync(join(spool, file), 'utf8');
      // Other shards write concurrently to the same spool. Decode only this fixture's messages.
      return [...expected.keys()].some((address) => raw.includes(address)) &&
        raw.trimEnd().endsWith('}')
        ? [JSON.parse(raw) as { to: { email: string }; subject: string; text: string }]
        : [];
    })
    .filter((message) => expected.has(message.to.email));
  expect(messages).toHaveLength(4);
  const toTeam = messages.find((message) => message.to.email === fixture.team[0])!;
  expect(toTeam.text).toContain(`Waar was het? ${fixture.places.join(', ')}`);
  expect(toTeam.text).toMatch(new RegExp(`/forms/${formId}/submissions/${matched!.id}$`));
  for (const [to, copy] of expected) {
    const delivered = messages.filter((message) => message.to.email === to);
    expect(delivered).toHaveLength(1);
    expect(delivered[0]).toMatchObject({
      subject: copy.subject,
      text: expect.stringContaining(copy.text),
    });
  }
}

/** A spooled message to one fixture recipient. Other workers can be writing their own mail. */
export async function mailTo(
  to: string,
  subject: RegExp
): Promise<{ text: string; subject: string }> {
  const dir = process.env['MAIL_SPOOL_DIR'];
  if (!dir) throw new Error('MAIL_SPOOL_DIR is not set; run through scripts/e2e/e2e.mjs');
  const find = () =>
    readdirSync(dir)
      .filter((file) => file.endsWith('.json'))
      .map((file) => readFileSync(join(dir, file), 'utf8'))
      .filter((raw) => raw.includes(to) && raw.trimEnd().endsWith('}'))
      .map((raw) => JSON.parse(raw) as { to: { email: string }; subject: string; text: string })
      .find((message) => message.to.email === to && subject.test(message.subject));
  await expect.poll(find, { timeout: 15_000, message: `mail ${subject} to ${to}` }).toBeDefined();
  return find()!;
}
