// A site's own account at AhaSend (a sub-account of the installation's), opened when the site sets
// up its first sending domain. AhaSend counts bounces, complaints and the daily limit per account
// and pauses per account, so one site's list never stops another's newsletter.
//
// The installation's key only opens accounts and makes their keys; everything else uses the site's
// key, which reaches nothing outside that account. It is shown once, hence `SiteMailAccounts`.
//
// The name carries the tenant id, and an account by that name is used again: a process that died
// between opening the account and storing its key would otherwise leave it behind, and there is
// room for few. Rejected: a new key per process instead of a stored one (the installation's key may
// not delete keys, so they would pile up), and closing an account with its domain (a site that
// picks another domain would use up a second place).

import {
  SendingDomainUnavailableError,
  type SiteMailAccount,
  type SiteMailAccounts,
} from '@mycel/core';
import { call, list, type AhaSendHttp } from './client.js';

export interface AhaSendParent {
  accountId: string;
  /** Needs `sub-accounts:read` and `:write`, `sub-account-api-keys:read` and `:write`. */
  apiKey: string;
}

/** What a site's key may do, and no more. */
export const SITE_KEY_SCOPES = [
  'domains:read',
  'domains:write',
  'domains:delete:all',
  'messages:send:all',
  'messages:read:all',
  'suppressions:read',
] as const;

export const accountName = (tenantId: string): string => `mycel ${tenantId}`;

interface SubAccount {
  id: string;
  name: string;
}
const isSubAccount = (row: unknown): row is SubAccount => {
  const r = row as Partial<SubAccount> | null;
  return typeof r?.id === 'string' && typeof r.name === 'string';
};

/** The site's account; opened, with a key, when it has none. */
export async function openAccount(
  http: AhaSendHttp,
  parent: AhaSendParent,
  accounts: SiteMailAccounts,
  tenantId: string,
  domain: string
): Promise<SiteMailAccount> {
  const stored = await accounts.get(tenantId);
  if (stored) return stored;
  const path = `${parent.accountId}/sub-accounts`;
  const name = accountName(tenantId);
  const open = await list(http, parent.apiKey, path, {}, isSubAccount);
  // Without the list nobody knows whether the account is there already.
  if (!open) throw new SendingDomainUnavailableError('AhaSend did not list the accounts');
  const account =
    open.find((a) => a.name === name) ??
    (await call(http, parent.apiKey, path, {
      method: 'POST',
      body: { name, website: domain },
      idempotencyKey: `${name} ${domain}`,
    }));
  if (!isSubAccount(account)) throw new Error('AhaSend opened an account without an id');
  const key = (await call(http, parent.apiKey, `${path}/${account.id}/api-keys`, {
    method: 'POST',
    body: { label: 'mycel', scopes: SITE_KEY_SCOPES },
  })) as { secret_key?: unknown };
  if (typeof key.secret_key !== 'string' || !key.secret_key)
    throw new Error('AhaSend made a key without a secret');
  const made = { accountId: account.id, secret: key.secret_key };
  await accounts.save(tenantId, made);
  return made;
}
