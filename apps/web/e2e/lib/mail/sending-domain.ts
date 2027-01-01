// A site's sending domain for newsletters in the admin (ADR 010 rule 8), in both
// projects, so the whole path also runs without JavaScript: the Domains screen says where
// newsletters leave from now, the dialog sets a domain up, the card lists the records the mail
// provider asks for with "not found yet", a check finds them (the console mailer pretends, as
// docs/reference/mail.md says), the screen then names the site's own sender and the ceiling of a
// new domain, and removing asks first. In between the newsletter's settings say who it is from: the
// name, the part before the @ of that domain and the reply address, with a refusal at its field. A site of its own per project: a site has one sending
// domain, and a verified one changes where the newsletters of every other test on site probe
// leave from. Which records make a domain verified, what a missing one does and the daily
// ceiling are core records (`mailing/domain/service.test.ts`); the table's RLS and the one owner
// per domain are `mailing/sending-domains.test.ts`.
import { expect, test, type Page } from '@playwright/test';
import { UseCaseError, systemPrincipal, useCases } from '@mycel/core';
import { testTenant } from '@mycel/db/testing';
import { expectNoAxeViolations } from '../axe';
import { asOwner, withInvoker } from '../invoker';
import { NARROW, layoutGate, setTextSize } from '../layout';
import { login } from '../login';
import { flowLanguage, isA11y } from '../project';

const COPY = {
  nl: {
    title: 'Verzenddomein voor nieuwsbrieven',
    setUp: 'Verzenddomein instellen',
    domain: 'Domein',
    submit: 'Instellen',
    added: 'is ingesteld als verzenddomein',
    unverified: 'nog niet geverifieerd',
    intro: 'Zet deze records bij de DNS-provider',
    missing: 'nog niet gevonden',
    found: 'gevonden',
    check: 'DNS controleren',
    verified: 'is geverifieerd',
    from: 'Nieuwsbrieven gaan uit vanaf',
    ceiling: 'hooguit 500 nieuwsbrieven per 24 uur',
    fixed: 'Er gaan hooguit 100 nieuwsbrieven per 24 uur uit vanaf dit domein',
    remove: 'Verwijderen',
    confirm: 'Ja, verwijderen',
    removed: 'is verwijderd',
    settings: 'Instellingen',
    sees: 'Lezers zien als afzender:',
    name: 'Naam',
    address: 'Afzenderadres',
    reply: 'Antwoordadres',
    save: 'Afzender opslaan',
    saved: 'De afzender is opgeslagen',
    wrong: 'Dit adres kan niet',
  },
  en: {
    title: 'Sending domain for newsletters',
    setUp: 'Set up a sending domain',
    domain: 'Domain',
    submit: 'Set up',
    added: 'is set up as the sending domain',
    unverified: 'not verified yet',
    intro: 'Add these records at the DNS provider',
    missing: 'not found yet',
    found: 'found',
    check: 'Check DNS',
    verified: 'is verified',
    from: 'Newsletters go out from',
    ceiling: 'at most 500 newsletters go out per 24 hours',
    fixed: 'At most 100 newsletters go out per 24 hours from this domain',
    remove: 'Remove',
    confirm: 'Yes, remove',
    removed: 'was removed',
    settings: 'Settings',
    sees: 'Readers see this sender:',
    name: 'Name',
    address: 'Sender address',
    reply: 'Reply address',
    save: 'Save sender',
    saved: 'The sender is saved',
    wrong: 'This address is not possible',
  },
} as const;

/** A site of its own with one administrator and no sending domain, whatever an earlier run left. */
async function site(project: string): Promise<{ id: string; slug: string; email: string }> {
  const slug = `verzenddomein-${project}`;
  const email = `verzenddomein-${project}@probe.test`;
  const tenant = await asOwner((owner) =>
    testTenant(owner, slug, {
      name: 'Sending domain',
      locales: ['nl', 'en'],
      platformDomain: process.env['PLATFORM_DOMAIN']!,
      reuse: true,
    })
  );
  const system = systemPrincipal(tenant.id, 'e2e');
  await withInvoker(async (invoker, uow) => {
    try {
      await invoker.run(useCases.inviteMember, system, { email, capabilities: ['tenant:admin'] });
    } catch (e) {
      if (!(e instanceof UseCaseError && e.code === 'conflict')) throw e;
    }
    await uow.run(system, (ctx) => ctx.sendingDomain.remove());
  });
  // The flow's language is the administrator's own choice: the browser's is the spec's.
  await asOwner((owner) =>
    owner
      .updateTable('operators')
      .set({ ui_locale: flowLanguage() })
      .where('email', '=', email)
      .execute()
  );
  await dailyCeiling(tenant.id, null);
  return { id: tenant.id, slug, email };
}

/** The ceiling the hoster gives the site (`mail.bulk_per_day`); null leaves it to the mailer. */
const dailyCeiling = (id: string, n: number | null) =>
  asOwner((owner) =>
    owner
      .updateTable('tenants')
      .set({ entitlements: JSON.stringify(n === null ? {} : { 'mail.bulk_per_day': n }) })
      .where('id', '=', id)
      .execute()
  );

export async function exerciseSendingDomain(page: Page, project: string) {
  const copy = COPY[flowLanguage()];
  const { id, slug, email } = await site(project);
  // A long name, as an organisation's own often is: the card and its actions must hold it.
  const domain = `post-${project}-${Date.now().toString(36)}.een-langere-organisatienaam.example`;
  await login(page, `/admin/${slug}/domeinen`, email);
  const section = page.locator('section', {
    has: page.getByRole('heading', { level: 2, name: copy.title }),
  });
  // Until a domain is verified, newsletters leave from the installation's address.
  await expect(section.getByText(/@example\.org/)).toBeVisible();

  await section.getByRole('button', { name: copy.setUp }).click();
  const dialog = page.getByRole('dialog', { name: copy.setUp });
  await dialog.getByLabel(copy.domain).fill(`https://${domain.toUpperCase()}/`);
  await dialog.getByRole('button', { name: copy.submit }).click();
  await expect(page.getByRole('status')).toContainText(`${domain} ${copy.added}`);

  // The provider's records, none found yet: two DKIM keys, the return path and DMARC.
  const card = section.locator('form', {
    has: page.getByRole('heading', { level: 3, name: domain, exact: true }),
  });
  await expect(card.getByText(copy.unverified)).toBeVisible();
  await expect(card.getByRole('heading', { level: 4 })).toHaveCount(4);
  await expect(card.getByText(copy.missing, { exact: true })).toHaveCount(4);
  await expect(card.getByText(copy.intro)).toBeVisible();
  await expect(card.getByText(`_dmarc.${domain}`, { exact: true })).toBeVisible();
  if (isA11y()) await expectNoAxeViolations(page, { label: 'sending domain, not verified' });

  await card.getByRole('button', { name: copy.check }).click();
  await expect(page.getByRole('status')).toContainText(`${domain} ${copy.verified}`);
  await expect(card.getByText(copy.found, { exact: true })).toHaveCount(4);
  await expect(card.getByText(copy.intro)).toHaveCount(0);
  await expect(section.getByText(new RegExp(`${copy.from} \\S+@${domain}`))).toBeVisible();
  await expect(card.getByText(copy.ceiling)).toBeVisible();

  await chooseSender(page, slug, domain);
  await page.goto(`/admin/${slug}/domeinen`);
  await expect(section.getByText(`${copy.from} ada@${domain}`)).toBeVisible();

  // A ceiling the hoster set does not grow, so the card no longer says until when it holds.
  await dailyCeiling(id, 100);
  await page.reload();
  await expect(card.getByText(copy.fixed)).toBeVisible();
  await expect(card.getByText(copy.ceiling)).toHaveCount(0);

  // The card with both actions and the question open, at 320 CSS px and 200% text.
  await page.setViewportSize(NARROW);
  await setTextSize(page, '200%');
  await card.locator('summary', { hasText: copy.remove }).click();
  // A value broken over lines gets no hyphen: someone who types it over would type that too.
  const values = card.locator('.ui-copy-value');
  await expect(values).toHaveCount(8);
  for (const value of await values.all()) await expect(value).toHaveCSS('hyphens', 'none');
  if (isA11y()) {
    await layoutGate(page, 'sending domain actions', 'main');
    await expectNoAxeViolations(page, { label: 'sending domain, verified' });
    await page.screenshot({
      path: test.info().outputPath('sending-domain-320-200.png'),
      fullPage: true,
    });
  }
  await card.getByRole('button', { name: `${copy.confirm}: ${domain}` }).click();
  await expect(page.getByRole('status')).toContainText(`${domain} ${copy.removed}`);
  await expect(section.getByRole('button', { name: copy.setUp })).toBeVisible();
}

/** Who the newsletter is from: a refused address keeps what was typed, a good one is shown back. */
async function chooseSender(page: Page, slug: string, domain: string) {
  const copy = COPY[flowLanguage()];
  await page.goto(`/admin/${slug}/nieuwsbrief/instellingen`);
  await expect(page.getByRole('heading', { level: 1, name: copy.settings })).toBeVisible();
  const field = (label: string) => page.getByLabel(label, { exact: true });
  await field(copy.name).fill('Ada Lovelace');
  await field(copy.address).fill('ada @');
  await field(copy.reply).fill('ada@example.org');
  await page.getByRole('button', { name: copy.save }).click();
  await expect(page.getByRole('alert')).toContainText(copy.wrong);
  await expect(field(copy.address)).toHaveAttribute('aria-invalid', 'true');
  await expect(field(copy.address)).toHaveValue('ada @');
  await expect(field(copy.name)).toHaveValue('Ada Lovelace');

  // The whole address, as somebody who overlooks the domain beside the field types it.
  await field(copy.address).fill(`Ada@${domain}`);
  await page.getByRole('button', { name: copy.save }).click();
  await expect(page.getByRole('status')).toContainText(copy.saved);
  await expect(field(copy.address)).toHaveValue('ada');
  await expect(
    page.getByText(`${copy.sees} Ada Lovelace <ada@${domain}>.`, { exact: false })
  ).toContainText('ada@example.org');

  if (!isA11y()) return;
  const size = page.viewportSize()!;
  await expectNoAxeViolations(page, { label: 'newsletter settings' });
  await page.screenshot({ path: test.info().outputPath('newsletter-settings.png') });
  await page.setViewportSize(NARROW);
  await setTextSize(page, '200%');
  await layoutGate(page, 'newsletter settings', 'main');
  await expectNoAxeViolations(page, { label: 'newsletter settings, narrow' });
  await page.screenshot({
    path: test.info().outputPath('newsletter-settings-320-200.png'),
    fullPage: true,
  });
  await page.setViewportSize(size);
}
