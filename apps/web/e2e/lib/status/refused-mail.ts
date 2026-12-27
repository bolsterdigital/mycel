// Mail the provider refused, as the send protocol leaves it (`mail_sends`): one that still waits
// and one that was given up. Written through the repository, because the e2e provider takes every
// mail. Its event has a type no subscriber knows and its confirmation is `confirmed`, so the worker
// finds nothing to send when an administrator offers the mail again.
import { expect, type Page } from '@playwright/test';
import { systemPrincipal } from '@mycel/core';
import { uuidv7 } from '@mycel/db';
import { tenantId, withInvoker } from '../invoker';

const SUBSCRIBER = 'mailing.confirmation';

/** One waiting and one given-up mail of tenant probe; their keys. */
async function seed(): Promise<string[]> {
  const probe = systemPrincipal(await tenantId(), 'test');
  return withInvoker((_invoker, uow) =>
    uow.run(probe, async (ctx) => {
      const keys: string[] = [];
      for (const state of ['waiting', 'given up'] as const) {
        const at = new Date();
        const id = uuidv7();
        await ctx.events.publish({
          id,
          type: 'e2e.mail',
          tenantId: probe.tenantId,
          occurredAt: at,
          actor: probe.actor,
          props: { confirmed: true },
        });
        const key = `${SUBSCRIBER}:${id}`;
        const intent = { key, subscriber: SUBSCRIBER, eventId: id, correlation: '3'.repeat(64) };
        await ctx.mailSends.claim(intent, { at, until: at, expected: null });
        await ctx.mailSends.refused(key, 'TEM API 403: quotas_exceeded', at);
        if (state === 'given up') await ctx.mailSends.abandon(key, at);
        keys.push(key);
      }
      return keys;
    })
  );
}

export const offerAgain = (page: Page) =>
  page.locator('#mail').getByRole('button', { name: 'Opnieuw aanbieden' });

/**
 * Opens the status page with both mails on it; returns the call that settles them afterwards. The
 * button is about all given-up mail of the site, so the other project's flow on the same database
 * may take this mail along before the page is there: then it is made again.
 */
export async function openWithRefusedMail(page: Page): Promise<() => Promise<void>> {
  const keys: string[] = [];
  await expect(async () => {
    keys.push(...(await seed()));
    await page.goto('/admin/probe/status');
    await expect(offerAgain(page)).toBeVisible({ timeout: 1000 });
  }).toPass();
  await expect(page.locator('#waiting .ui-notice')).toContainText('TEM API 403');
  const probe = systemPrincipal(await tenantId(), 'test');
  return () =>
    withInvoker((_invoker, uow) =>
      uow.run(probe, async (ctx) => {
        for (const key of keys) await ctx.mailSends.sent(key, new Date(), null);
      })
    );
}
