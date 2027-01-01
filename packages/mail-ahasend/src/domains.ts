// A site's sending domain at AhaSend (`SendingDomainProvider`), in the site's own account.
//
// A registration has DKIM records that point at targets of its own, measured on 2027-01-01: the
// same domain, deleted and added again, asked for other CNAME values under the same names. That is
// what keeps records someone once placed from verifying a later registration. Rejected: a DKIM
// selector per registration, which AhaSend refuses outside its plan for platforms.
//
// Newsletters may only leave a domain of the sending type `marketing`. AhaSend also names records
// for its tracking, images, unsubscribe page and inbound mail; Mycel uses none of those, so a site
// is not asked to place them.

import {
  errorMessage,
  SendingDomainUnavailableError,
  type ProviderDomain,
  type SendingDomainProvider,
  type SendingDomainRecord,
  type SiteMailAccount,
  type SiteMailAccounts,
} from '@mycel/core';
import { openAccount, type AhaSendParent } from './accounts.js';
import { AhaSendError, call, type AhaSendHttp } from './client.js';

interface DnsRecord {
  type: string;
  host: string;
  content: string;
  required: boolean;
  propagated: boolean;
}

/** The parts of AhaSend's `Domain` read here. */
export interface AhaSendDomain {
  id: string;
  domain: string;
  dns_records: DnsRecord[];
  dns_valid: boolean;
  paused: boolean;
  return_path_subdomain: string | null;
}

/** What a record is for, or null for one Mycel does not need. */
function purposeOf(record: DnsRecord, of: AhaSendDomain): SendingDomainRecord['purpose'] | null {
  if (record.host.endsWith(`._domainkey.${of.domain}`)) return 'dkim';
  if (record.host === `_dmarc.${of.domain}`) return 'dmarc';
  if (record.host === of.domain && /^v=spf1\b/i.test(record.content)) return 'spf';
  return record.host === `${of.return_path_subdomain}.${of.domain}` ? 'return_path' : null;
}

/** `<registration id>/<domain>`: the API finds a domain by name, the id says which one it was. */
const refOf = (of: AhaSendDomain): string => `${of.id}/${of.domain}`;
const fromRef = (ref: string) => {
  const cut = ref.indexOf('/');
  return { id: ref.slice(0, cut), domain: ref.slice(cut + 1) };
};

export function toProviderDomain(of: AhaSendDomain): ProviderDomain {
  return {
    ref: refOf(of),
    usable: of.dns_valid && !of.paused,
    records: of.dns_records.flatMap((r) => {
      const purpose = purposeOf(r, of);
      if (!purpose || (r.type !== 'CNAME' && r.type !== 'TXT' && r.type !== 'MX')) return [];
      return [
        {
          type: r.type,
          name: r.host,
          value: r.content,
          purpose,
          required: r.required,
          found: r.propagated,
        },
      ];
    }),
  };
}

function parse(answer: unknown): AhaSendDomain {
  const d = answer as Partial<AhaSendDomain> | null;
  if (typeof d?.id !== 'string' || typeof d.domain !== 'string' || !Array.isArray(d.dns_records))
    throw new Error('AhaSend answered with something that is no domain');
  return d as AhaSendDomain;
}

const isMissing = (e: unknown): boolean => e instanceof AhaSendError && e.status === 404;

export interface AhaSendDomainsConfig extends AhaSendHttp {
  parent: AhaSendParent;
  accounts: SiteMailAccounts;
  /** Hears why AhaSend refused or did not answer: a site only learns that it did not. */
  report?: ((message: string) => void) | undefined;
}

export class AhaSendDomains implements SendingDomainProvider {
  constructor(
    private readonly config: AhaSendDomainsConfig,
    private readonly tenantId: string
  ) {}

  /** Any failure is "cannot tell now": none of them says something about the site's records. */
  async #ask<T>(what: string, fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (e) {
      this.config.report?.(`AhaSend: ${what} failed: ${errorMessage(e)}`);
      throw e instanceof SendingDomainUnavailableError ? e : new SendingDomainUnavailableError();
    }
  }

  async #delete(account: SiteMailAccount, domain: string): Promise<void> {
    try {
      await call(this.config, account.secret, this.#path(account, domain), { method: 'DELETE' });
    } catch (e) {
      if (!isMissing(e)) throw e;
    }
  }

  #path(account: SiteMailAccount, domain: string): string {
    return `${account.accountId}/domains/${encodeURIComponent(domain)}`;
  }

  register(domain: string): Promise<ProviderDomain> {
    return this.#ask('registering a domain', async () => {
      const { parent, accounts } = this.config;
      const account = await openAccount(this.config, parent, accounts, this.tenantId, domain);
      await this.#delete(account, domain);
      const made = await call(this.config, account.secret, `${account.accountId}/domains`, {
        method: 'POST',
        body: { domain, sending_type: 'marketing' },
      });
      return toProviderDomain(parse(made));
    });
  }

  check(ref: string): Promise<ProviderDomain | null> {
    return this.#ask('checking a domain', async () => {
      const account = await this.config.accounts.get(this.tenantId);
      if (!account) return null;
      const { id, domain } = fromRef(ref);
      try {
        const seen = parse(
          await call(this.config, account.secret, `${this.#path(account, domain)}/check-dns`, {
            method: 'POST',
          })
        );
        // The same name registered anew is another registration, with records of its own.
        return seen.id === id ? toProviderDomain(seen) : null;
      } catch (e) {
        if (isMissing(e)) return null;
        throw e;
      }
    });
  }

  remove(ref: string): Promise<void> {
    return this.#ask('removing a domain', async () => {
      const account = await this.config.accounts.get(this.tenantId);
      if (account) await this.#delete(account, fromRef(ref).domain);
    });
  }
}
