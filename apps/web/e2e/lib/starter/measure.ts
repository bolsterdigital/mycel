// One screen of the admin on a site that came filled, at the sizes of the UI gate: wide, and at
// 320 CSS px in both text sizes, with axe in the project that runs JavaScript. The generic gate
// walks site `probe`, which did not come filled, so these screens are measured where they are made.

import { test, type Page } from '@playwright/test';
import { expectNoAxeViolations } from '../axe';
import { NARROW, TEXT_SIZES, layoutGate, setTextSize } from '../layout';
import { isA11y } from '../project';

export async function measure(page: Page, label: string, within = 'main') {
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
