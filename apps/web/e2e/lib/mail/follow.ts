// Following a section by mail (MY-318 PR 2), in both projects, so the whole path also runs
// without JavaScript: the admin names a signup form for a section and switches it on (asked once
// more, naming the list); the section page then shows that form under its subscription links; a
// visitor signs up and confirms from the console mailer's spool; an article first published in
// the section reaches the visitor once; a correction published after it sends nothing. Its own
// section, form and list per run (`volg-e2e-<project>-<time>`), so no other test's subscriber is
// mailed. Which publication announces and how often are core records (`mailing/follow.test.ts`);
// the tables' RLS is `mail-follows.test.ts`.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { systemPrincipal, useCases } from '@mycel/core';
import { probeForm } from '@mycel/core/testing';
import { expectNoAxeViolations } from '../axe';
import { pastMinimumFillTime } from '../form';
import { NARROW, layoutGate, setTextSize } from '../layout';
import { ADMIN, login } from '../login';
import { isA11y } from '../project';
import { tenantId, withInvoker } from '../invoker';

/** The spooled mails to `to` whose subject is `subject`, or all mails to `to`. */
export const spooled = (to: string, subject?: string): { subject: string; text: string }[] => {
  const dir = process.env['MAIL_SPOOL_DIR'];
  if (!dir) throw new Error('MAIL_SPOOL_DIR is not set; run through scripts/e2e/e2e.mjs');
  return readdirSync(dir)
    .map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')))
    .filter((m) => m.to.email === to && (subject === undefined || m.subject === subject));
};

/** At 320 px and 200 % text: the layout gate and axe, with a screenshot for the PR. */
export async function narrowGate(page: Page, label: string) {
  await page.setViewportSize(NARROW);
  await setTextSize(page, '200%');
  await layoutGate(page, label, 'main');
  await expectNoAxeViolations(page, { label });
  await page.screenshot({ path: test.info().outputPath(`${label}.png`), fullPage: true });
  await setTextSize(page, '');
  await page.setViewportSize({ width: 1280, height: 900 });
}

export async function exerciseFollowByMail(page: Page, project: string) {
  const run = `${project}-${Date.now().toString(36)}`;
  const slug = `volg-${run}`;
  const list = `volg-e2e-${run}`;
  const title = `Volgprogramma ${run}`;
  const formId = crypto.randomUUID();
  const system = systemPrincipal(await tenantId(), 'e2e');
  const sectionId = await withInvoker(async (invoker, uow) => {
    await uow.run(system, (ctx) =>
      ctx.forms.insert({
        ...probeForm(formId),
        list,
        name: { nl: `Volg ${run}`, en: `Follow ${run}` },
      })
    );
    const section = await invoker.run(useCases.createSection, system, {
      slug,
      title: { nl: title, en: `Followed show ${run}` },
    });
    return section.id;
  });

  // The admin: choose the form, switch on, confirm once more.
  const admin = `/admin/probe/sections/${sectionId}`;
  await login(page, admin, ADMIN, { 'accept-language': 'nl' });
  const panel = page.locator('#follow-by-mail');
  await expect(panel.getByRole('heading', { name: 'Volgen per mail' })).toBeVisible();
  await expect(panel).toContainText('Nog niet ingesteld.');
  await panel.getByLabel('Aanmeldformulier').selectOption(formId);
  await panel.getByLabel('Volgers mailen bij een nieuw artikel').check();
  await panel.getByRole('button', { name: 'Opslaan' }).click();
  await expect(page.getByText(`Vanaf nu krijgt de lijst Volg ${run} (${list})`)).toBeVisible();
  await page.getByRole('button', { name: 'Volgen per mail aanzetten' }).click();
  await expect(page.getByText('Volgen per mail opgeslagen.')).toBeVisible();
  await expect(panel).toContainText('Aan sinds');
  await expect(panel).toContainText('0 bevestigde volgers');
  if (isA11y()) await narrowGate(page, `follow-admin-${project}`);

  // The section page offers the form below the subscription links; a post that comes too soon
  // is refused on the page, the next one thanks on the same page.
  const visitor = `volger-${run}@example.org`;
  await page.goto(`/probe/sections/${slug}`);
  const follow = page.getByRole('region', { name: 'Volg per mail' });
  await expect(follow).toBeVisible();
  if (isA11y()) await narrowGate(page, `follow-section-${project}`);
  await follow.getByLabel('E-mailadres').fill(visitor);
  await follow.getByLabel(/Ja, ik wil de nieuwsbrief ontvangen/).check();
  await pastMinimumFillTime(page);
  await follow.getByRole('button', { name: 'Aanmelden' }).click();
  await expect(page).toHaveURL(new RegExp(`/sections/${slug}\\?followed$`));
  await expect(page.getByRole('status')).toHaveText(
    'Bedankt! Check je mailbox en bevestig je inschrijving.'
  );

  // Double opt-in: the confirmation link from the spool, one deliberate press.
  await expect
    .poll(() => spooled(visitor).length, { timeout: 15_000, message: 'confirmation mail' })
    .toBe(1);
  const link = /https?:\/\/\S+\/confirm\?token=\S+/.exec(spooled(visitor)[0]!.text)![0];
  await page.goto(link);
  await page.getByRole('button', { name: 'Bevestig mijn inschrijving' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Je bent aangemeld' })).toBeVisible();

  // An article first published in the section: one announcement to the visitor.
  const headline = `Nieuwe aflevering ${run}`;
  const subject = `${title}: ${headline}`;
  const { itemId, publish } = await withInvoker(async (invoker) => {
    const { item, revision } = await invoker.run(useCases.createItem, system, {
      slug: `aflevering-${run}`,
      document: {
        type: 'article',
        defaultLocale: 'nl',
        locales: ['nl'],
        title: { nl: headline },
        lead: { nl: 'Over de macht en wie haar tegenspreekt.' },
        access: { level: 'public' },
        sectionIds: [sectionId],
        blocks: [],
      },
    });
    await invoker.run(useCases.publishItem, system, {
      itemId: item.id,
      revisionId: revision.id,
      locale: 'nl',
    });
    return { itemId: item.id, publish: revision.id };
  });
  await expect
    .poll(() => spooled(visitor, subject).length, { timeout: 20_000, message: 'announcement' })
    .toBe(1);
  expect(spooled(visitor, subject)[0]!.text).toContain('Over de macht');

  // A correction, published: nothing more. The panel names the announcement.
  await withInvoker(async (invoker) => {
    const corrected = await invoker.run(useCases.updateItem, system, {
      itemId,
      baseRevisionId: publish,
      document: {
        type: 'article',
        defaultLocale: 'nl',
        locales: ['nl'],
        title: { nl: `${headline} (gecorrigeerd)` },
        lead: { nl: 'Over de macht en wie haar tegenspreekt.' },
        access: { level: 'public' },
        sectionIds: [sectionId],
        blocks: [],
      },
    });
    await invoker.run(useCases.publishItem, system, {
      itemId,
      revisionId: corrected.revision.id,
      locale: 'nl',
    });
  });
  await page.goto(admin);
  await expect(panel).toContainText('1 bevestigde volger');
  await expect(panel).toContainText(`Laatste aankondiging: ${headline}`);
  // The correction's trigger has had its turn when the worker is idle again; a second mail
  // would have arrived by then.
  await new Promise((resolve) => setTimeout(resolve, 3_000));
  expect(spooled(visitor).filter((m) => m.subject.startsWith(title))).toHaveLength(1);

  // The test to oneself, marked as a test.
  await panel.getByRole('button', { name: 'Test naar mij sturen' }).click();
  await expect(page.getByText('Test verstuurd naar je eigen adres.')).toBeVisible();
  await expect
    .poll(() => spooled(ADMIN, `[Test] ${title}: ${headline} (gecorrigeerd)`).length, {
      timeout: 15_000,
    })
    .toBe(1);
}
