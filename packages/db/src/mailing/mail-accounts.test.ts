// A site's account at the provider of bulk mail over Postgres (migration 0131): its key is stored
// encrypted and bound to the site, another site and a caller without a tenant see nothing, and the
// account outlives a use case that fails after it was opened.
//
// Skips without DATABASE_URL and APP_DATABASE_URL; in CI that is a failure.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { systemPrincipal } from '@mycel/core';
import { runSuffix } from '@mycel/core/testing';
import { createDb, createSiteMailAccounts, withTenant } from '../index.js';
import { closeTenantWork, migrateSchema, requireDatabase, testTenant } from '../testing.js';

const { skip, operator: operatorUrl, app: appUrl } = requireDatabase('app');
const KEY = 'ab'.repeat(32);

describe.skipIf(skip)('mail accounts over Postgres', () => {
  const operatorDb = createDb(operatorUrl);
  const appDb = createDb(appUrl);
  const accounts = createSiteMailAccounts(appDb, KEY);
  const run = runSuffix();
  let a = '';
  let b = '';
  const rows = (tenantId: string) =>
    withTenant(appDb, systemPrincipal(tenantId, 'mail-accounts-test'), (trx) =>
      trx.selectFrom('mail_accounts').selectAll().execute()
    );

  beforeAll(async () => {
    await migrateSchema(operatorUrl);
    a = (await testTenant(operatorDb, `maa-${run}`, { name: 'A' })).id;
    b = (await testTenant(operatorDb, `mab-${run}`, { name: 'B' })).id;
  });
  afterAll(async () => {
    await closeTenantWork(operatorDb, [a, b]);
    await appDb.destroy();
    await operatorDb.destroy();
  });

  it('keeps one account per site, its key unreadable in the table and to another site', async () => {
    expect(await accounts.get(a)).toBeNull();
    await accounts.save(a, { accountId: 'acc-1', secret: 'first-secret' });
    await accounts.save(a, { accountId: 'acc-1', secret: 'second-secret' });
    expect(await accounts.get(a)).toEqual({ accountId: 'acc-1', secret: 'second-secret' });
    expect(await accounts.get(b)).toBeNull();

    const [stored, ...more] = await rows(a);
    expect(more).toEqual([]);
    expect(stored!.ciphertext).toMatch(/^v1:/);
    expect(JSON.stringify(stored)).not.toContain('secret');
    expect(await rows(b)).toEqual([]);
    expect(await appDb.selectFrom('mail_accounts').selectAll().execute()).toEqual([]);

    // Copied to another site, the key does not open.
    await withTenant(appDb, systemPrincipal(b, 'mail-accounts-test'), (trx) =>
      trx
        .insertInto('mail_accounts')
        .values({ tenant_id: b, account_id: 'acc-1', ciphertext: stored!.ciphertext })
        .execute()
    );
    await expect(accounts.get(b)).rejects.toThrow();
  });

  it('stays when the use case around it fails', async () => {
    const failing = withTenant(appDb, systemPrincipal(a, 'mail-accounts-test'), async () => {
      await accounts.save(a, { accountId: 'acc-2', secret: 'kept' });
      throw new Error('the use case failed');
    });
    await expect(failing).rejects.toThrow('the use case failed');
    expect(await accounts.get(a)).toEqual({ accountId: 'acc-2', secret: 'kept' });
  });
});
