// Everything about one supporter as a file: an administrator downloads it from the
// supporter's page with a plain form post, so both projects walk it; an editor reads the page and
// gets neither the button nor the file. `packages/db/src/supporters/records.test.ts` proves what
// is in the file; this proves the screen offers it to who may and the browser receives it.
// Rejected: comparing the whole file here, which repeats that scenario through a browser.
import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { expectNoAxeViolations } from '../axe';
import { NARROW, TEXT_SIZES, layoutGate, setTextSize } from '../layout';
import { login } from '../login';
import { isA11y } from '../project';

export async function exerciseSupporterRecord(
  page: Page,
  supporterId: string,
  email: string,
  editor: string
) {
  const path = `/admin/probe/supporters/${supporterId}`;
  await page.setViewportSize(NARROW);
  await login(page, path);
  const button = page.getByRole('button', { name: 'Download all data', exact: true });
  if (isA11y()) {
    await expectNoAxeViolations(page, { label: 'supporter with download' });
    for (const text of TEXT_SIZES) {
      await setTextSize(page, text);
      await layoutGate(page, `supporter with download at ${text}`, 'main');
    }
    const section = page.locator('#supporter-record');
    await section.screenshot({ path: test.info().outputPath('supporter-record-320-text200.png') });
    await setTextSize(page, '100%');
  }
  const [download] = await Promise.all([page.waitForEvent('download'), button.click()]);
  expect(download.suggestedFilename()).toMatch(
    new RegExp(`^supporter-probe-${supporterId}-\\d{4}-\\d{2}-\\d{2}\\.json$`)
  );
  const file = JSON.parse(await readFile(await download.path(), 'utf8'));
  expect(file).toMatchObject({ id: supporterId, supporter: { email } });
  expect(file.events.length).toBeGreaterThan(0);
  expect(new URL(page.url()).pathname).toBe(path);

  await page.context().clearCookies();
  await login(page, path, editor);
  await expect(page.getByRole('heading', { level: 1, name: email })).toBeVisible();
  await expect(button).toHaveCount(0);
  const refused = await page.request.post(`${path}/record`, {
    headers: { origin: new URL(page.url()).origin },
  });
  expect(refused.status()).toBe(403);
}
