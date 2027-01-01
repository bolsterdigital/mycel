// Every mail a browser run sent fits a phone. Mail on an iPhone shrinks a message that is wider than
// the screen as a whole, to a strip nobody can read, and one address without a place to break is
// enough: the confirmation link has more than 200 characters of it. Runs once, after the specs, over
// the spool, so a new kind of mail is measured without a call in its own flow (playwright.config.ts).
// A subject no flow knows comes from a database test that left its mail waiting on the same database:
// that test closes its work with `closeTenantWork`.
//
// Rejected: a check where a flow reads its mail (nine places today, and the tenth would forget it),
// and looking for the style in a unit test only, which says nothing about the width that results.

import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { NARROW } from '../layout';

export default async function mailsFitAPhone(): Promise<void> {
  const dir = process.env['MAIL_SPOOL_DIR'];
  if (!dir) return;
  const mails = readdirSync(dir)
    .map(
      (f) => JSON.parse(readFileSync(join(dir, f), 'utf8')) as { subject: string; html?: string }
    )
    .filter((m) => m.html);
  if (!mails.length) return;
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: NARROW });
    // The web server is gone or going; an image keeps the width its attributes give it.
    await page.route('**/*', (route) => route.abort());
    const wide: string[] = [];
    for (const { subject, html } of mails) {
      await page.setContent(html!, { waitUntil: 'domcontentloaded' });
      const width = await page.evaluate(() => document.documentElement.scrollWidth);
      if (width > NARROW.width) wide.push(`"${subject}" is ${width} px wide`);
    }
    if (wide.length)
      throw new Error(`mail wider than a phone of ${NARROW.width} px:\n${wide.join('\n')}`);
  } finally {
    await browser.close();
  }
}
