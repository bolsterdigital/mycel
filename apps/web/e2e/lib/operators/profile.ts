// The same browser signs into two accounts through OIDC. Exercise the photo with the real
// content security policy, including when a valid issuer URL fails to yield an image.
import { systemPrincipal, UseCaseError, useCases } from '@mycel/core';
import { expect, type Page, type TestInfo } from '@playwright/test';
import sharp from 'sharp';
import { expectNoAxeViolations } from '../axe';
import { asOwner, tenantId, withInvoker } from '../invoker';
import { tabStops } from '../focus/tab-stops';
import { NARROW, TEXT_SIZES, layoutGate, setTextSize } from '../layout';
import { login } from '../login';

export async function operatorProfile(page: Page, info: TestInfo) {
  const issuer = process.env['OIDC_ISSUER']!;
  const home = '/admin/probe';
  const emailA = `profile-a-${info.project.name}@probe.test`;
  const emailB = `profile-b-${info.project.name}@probe.test`;
  const admin = systemPrincipal(await tenantId(), 'e2e');
  await withInvoker(async (invoker) => {
    for (const email of [emailA, emailB]) {
      try {
        await invoker.run(useCases.inviteMember, admin, { email, capabilities: ['tenant:admin'] });
      } catch (error) {
        if (!(error instanceof UseCaseError && error.code === 'conflict')) throw error;
      }
    }
  });
  const localeA = (locale: 'nl' | 'en' | null) =>
    asOwner((owner) =>
      owner
        .updateTable('operators')
        .set({ ui_locale: locale })
        .where('email', '=', emailA)
        .execute()
    );
  await localeA(null);

  const original = `${issuer}/picture-a?v=old`;
  const replacement = `${issuer}/picture-a?v=new`;
  const another = `${issuer}/picture-b`;
  const pixels = new Map([
    [original, [38, 59, 172]],
    [replacement, [132, 43, 122]],
    [another, [28, 132, 68]],
  ]);
  const photoPath = '/admin/voorkeuren/picture';
  expect((await page.request.get(photoPath)).status()).toBe(404);

  const account = page.locator('.admin-account:visible');
  const summary = account.locator('summary');
  const avatar = summary.locator('.operator-avatar');
  const initialText = avatar.locator('bdi');
  const currentPixel = async () => {
    const pixel = await sharp(await avatar.screenshot())
      .removeAlpha()
      .extract({ left: 5, top: 10, width: 1, height: 1 })
      .raw()
      .toBuffer();
    return [...pixel];
  };
  const showPicture = async (url: string) => {
    await expect(avatar).toHaveClass(/\bhas-picture\b/);
    await expect.poll(currentPixel).toEqual(pixels.get(url));
  };
  const signOut = async () => {
    if ((await account.getAttribute('open')) === null) await summary.click();
    await account.getByRole('button', { name: 'Log out' }).click();
    await expect(page).toHaveURL(/\/admin\/logout/);
  };

  const english = { 'accept-language': 'en-GB' };
  const firstProfile = { name: 'Alex Baker', picture: original };
  await login(page, home, emailA, english, firstProfile);
  await showPicture(original);
  const served = await page.request.get(photoPath);
  expect(served.status()).toBe(200);
  expect(served.headers()['cache-control']).toBe('private, no-store');
  await page.reload();
  await showPicture(original);

  // On a phone it is a row of the menu, which starts closed on every page.
  const wide = page.viewportSize()!;
  const openMenu = () => page.locator('.admin-menu > summary').click();
  await page.setViewportSize(NARROW);
  await openMenu();
  await summary.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(summary).toBeFocused();
  await expect(summary).toHaveCSS('outline-style', 'solid');
  await page.keyboard.press('Enter');
  await expect(account).toHaveAttribute('open', '');
  await expect(account.getByText('Alex Baker')).toBeVisible();
  for (const size of TEXT_SIZES) {
    await setTextSize(page, size);
    await layoutGate(page, `account at 320 px and ${size} text`, '.admin-sidebar .admin-account');
    const path = info.outputPath(`operator-account-320-${size.slice(0, -1)}.png`);
    await account.screenshot({ path });
    await info.attach(`operator-account-320-${size.slice(0, -1)}`, {
      path,
      contentType: 'image/png',
    });
  }
  await page.keyboard.press('Shift+Tab');
  const stops = await tabStops(page, '.admin-sidebar .admin-account');
  expect(stops[0]?.name).toMatch(/Your account$/);
  expect(stops.slice(1)).toEqual(
    ['Profile', 'Back to your sites', 'Log out'].map((name) => ({
      name,
      ring: true,
      hidden: false,
      struck: false,
    }))
  );
  expect(stops[0]).toMatchObject({ ring: true, hidden: false });
  await expectNoAxeViolations(page);
  await localeA('nl');
  await page.reload();
  await openMenu();
  await summary.click();
  await setTextSize(page, '200%');
  await expect(account.getByRole('link', { name: 'Terug naar je sites' })).toBeVisible();
  await layoutGate(page, 'Dutch account at 320 px and 200% text', '.admin-sidebar .admin-account');
  await localeA('en');
  await page.setViewportSize(wide);
  await page.reload();

  await signOut();
  await login(page, home, emailB, english, { name: 'Sam Dixon', picture: another });
  await showPicture(another);
  await expect(initialText).toHaveText('SD');
  await signOut();
  await login(page, home, emailA, english, { ...firstProfile, picture: replacement });
  await showPicture(replacement);
  await signOut();
  await login(page, home, emailA, english, {
    ...firstProfile,
    picture: `${issuer}/picture-a?v=broken`,
  });
  expect((await page.request.get(photoPath)).status()).toBe(404);
  await expect(initialText).toHaveText('AB');
  await expect.poll(currentPixel).not.toEqual(pixels.get(replacement));
  const brokenPicture = await avatar.screenshot({ path: info.outputPath('operator-broken.png') });
  await signOut();
  await login(page, home, emailA, english, { name: 'Alex Baker' });
  await page.reload();
  await expect(avatar).not.toHaveClass(/\bhas-picture\b/);
  expect((await page.request.get(photoPath)).status()).toBe(404);
  await expect(initialText).toBeVisible();
  const absentPicture = await avatar.screenshot({ path: info.outputPath('operator-absent.png') });
  const centre = (shot: Buffer) =>
    sharp(shot).extract({ left: 7, top: 8, width: 14, height: 12 }).raw().toBuffer();
  expect(await centre(absentPicture)).toEqual(await centre(brokenPicture));

  await summary.click();
  await account.getByRole('link', { name: 'Profile' }).click();
  await expect(page.getByText('Change these at your identity provider.')).toBeVisible();
  await resultMails(page);
}

/** On a site's profile: its result mails are on until this operator switches one off, each by itself. */
async function resultMails(page: Page) {
  await expect(page.getByRole('group', { name: 'E-mail from Probe' })).toBeVisible();
  const closing = page.getByRole('checkbox', { name: 'Final result of a campaign' });
  const save = async () => {
    await page.getByRole('button', { name: 'Save preferences' }).click();
    await expect(page.getByText('Preferences saved.')).toBeVisible();
  };
  const milestone = page.getByRole('checkbox', { name: 'A milestone or the goal is reached' });
  const month = page.getByRole('checkbox', { name: 'Month report' });
  for (const mail of [closing, milestone, month]) await expect(mail).toBeChecked();
  await milestone.uncheck();
  await save();
  await expect(milestone).not.toBeChecked();
  await expect(closing).toBeChecked();
  await closing.uncheck();
  await month.uncheck();
  await save();
  await expect(closing).not.toBeChecked();
  await expect(month).not.toBeChecked();
  for (const size of TEXT_SIZES) {
    await setTextSize(page, size);
    await layoutGate(page, `profile at 320 px and ${size} text`, 'main');
  }
  await expectNoAxeViolations(page);
  await closing.check();
  await milestone.check();
  await month.check();
  await save();
  for (const mail of [closing, milestone, month]) await expect(mail).toBeChecked();
}
