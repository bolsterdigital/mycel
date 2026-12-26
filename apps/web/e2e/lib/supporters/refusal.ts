// An author reads no supporters: no entry in the menu, and every page about them refuses, one
// supporter's own page included, without an address in the answer. In a file of its own because
// `ui-gate.spec.ts` is at its size ceiling.
import { expect, type Page } from '@playwright/test';
import { login } from '../login';

export async function exerciseSupporterRefusal(page: Page, author: string, supporterId: string) {
  await login(page, '/admin/probe/beheer', author);
  await expect(page.getByRole('link', { name: 'Supporters', exact: true })).toHaveCount(0);
  expect((await page.goto('/admin/probe/supporters'))?.status()).toBe(403);
  expect((await page.goto('/admin/probe/welcome-mails'))?.status()).toBe(403);
  await expect(page.getByText('lijst.example')).toHaveCount(0);
  expect((await page.goto(`/admin/probe/supporters/${supporterId}`))?.status()).toBe(403);
  await expect(page.getByText('elders.example')).toHaveCount(0);
}
