// A reader signs in as a person does (ADR 016 rule 1): the form on the reader page, the mail, the
// one button. The console mailer spools each message as JSON (scripts/e2e/e2e.mjs sets
// MAIL_SPOOL_DIR). It leaves the page on the reader's account, on the site's own hostname, which
// is where the cookie lives; the origin it returns is the one to open further pages on.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page } from '@playwright/test';
import { SIGNIN_MIN_FILL_SECONDS } from '@mycel/core';

const SITE = 'http://probe.localhost:4173';
/** An address may have had other mail, such as the confirmation of a signup. */
const SIGNIN_LINK = /https?:\/\/\S+\/reader\/signin\?token=\S+/;

function mailTo(address: string): { text: string } | undefined {
  const dir = process.env['MAIL_SPOOL_DIR'];
  if (!dir) throw new Error('MAIL_SPOOL_DIR is not set; run through scripts/e2e/e2e.mjs');
  return readdirSync(dir)
    .map((file) => JSON.parse(readFileSync(join(dir, file), 'utf8')))
    .find((mail) => mail.to.email === address && SIGNIN_LINK.test(mail.text));
}

/** Sign `address` in on the probe site, in Dutch; returns the site's origin. */
export async function signInReader(page: Page, address: string): Promise<string> {
  await page.goto(`${SITE}/reader`);
  await signInHere(page, address);
  return SITE;
}

/** The same from the sign-in form the page is on, of any Dutch site. */
export async function signInHere(page: Page, address: string): Promise<void> {
  await page.getByLabel('E-mailadres').fill(address);
  // The form refuses a post that came faster than a person types.
  await page.waitForTimeout(SIGNIN_MIN_FILL_SECONDS * 1000 + 300);
  await page.getByRole('button', { name: 'Stuur mij een inloglink' }).click();
  await expect
    .poll(() => !!mailTo(address), { timeout: 15_000, message: `sign-in mail to ${address}` })
    .toBe(true);
  await page.goto(SIGNIN_LINK.exec(mailTo(address)!.text)![0]);
  await page.getByRole('button', { name: 'Inloggen' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Mijn account' })).toBeVisible();
}
