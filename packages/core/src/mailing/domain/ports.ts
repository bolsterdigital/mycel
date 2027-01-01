// Ports of the sending domain (ADR 010 rules 7 and 8): the tenant's own row, the mail provider
// that registers a domain and looks up its DNS records, and how this installation sends bulk
// mail. The provider is optional: an installation whose mailer manages no domains sends from its
// own address and offers nothing to set up.

import type { SendingDomainRecord } from './model.js';

/** The row of `sending_domains` of one tenant. */
export interface SendingDomainRow {
  domain: string;
  /** The provider's name for this registration; null until the provider answered. */
  providerRef: string | null;
  records: SendingDomainRecord[];
  verifiedAt: Date | null;
  /** When a check last reached the provider; null before the first. */
  lastCheckedAt: Date | null;
  /** Consecutive daily checks that did not verify. */
  checkFailures: number;
  /** When the first bulk mail left from this domain: the start of its warm-up. */
  firstBulkAt: Date | null;
  createdAt: Date;
}

/**
 * Names one registration. The domain alone is too little: removed and added again it is a new
 * registration, with records of its own.
 */
export type SendingDomainKey = Pick<SendingDomainRow, 'domain' | 'createdAt'>;

/**
 * The writes of a check take the registration that was checked and answer false, storing nothing,
 * when the site no longer has it. A check waits for the provider, and meanwhile the site can
 * remove that domain and add another; an unkeyed write would then vouch for the new one. Rejected:
 * a row lock over the wait, which would hold up a delivery that starts the warm-up.
 */
export interface SendingDomainRepository {
  get(): Promise<SendingDomainRow | null>;
  /**
   * False when the domain is taken, by this tenant's own row or by another site (a domain is
   * unique over the installation, and the answer never says who holds it).
   */
  insert(row: { domain: string; createdAt: Date }): Promise<boolean>;
  /** What the provider answered: its reference and the records with their state. */
  saveState(
    of: SendingDomainKey,
    state: { providerRef: string; records: SendingDomainRecord[] }
  ): Promise<boolean>;
  setVerified(of: SendingDomainKey, at: Date | null): Promise<boolean>;
  /** Record a check that reached the provider: when, and the consecutive failures after it. */
  recordCheck(of: SendingDomainKey, at: Date, failures: number): Promise<boolean>;
  /** Start the warm-up at `at`, unless it started before. */
  startWarmUp(at: Date): Promise<void>;
  /** False when there was none. */
  remove(): Promise<boolean>;
}

/** A domain as the provider sees it. */
export interface ProviderDomain {
  /** Names this registration at the provider; opaque to core. */
  ref: string;
  /** The provider accepts mail from the domain. */
  usable: boolean;
  /**
   * Every record the domain needs, DMARC among them: a provider that does not look DMARC up
   * leaves that to its adapter.
   */
  records: SendingDomainRecord[];
}

/**
 * The mail provider's side of a sending domain. A registration is bound to its own records:
 * registering a domain again never verifies on the records of an earlier registration (each has
 * DKIM selectors or DKIM targets of its own), so a site cannot send from a domain on DNS records
 * someone else once placed. Every method throws `SendingDomainUnavailableError` when the
 * provider gave no answer: that is "cannot tell now", never "not there".
 */
export interface SendingDomainProvider {
  /** Registers `domain` afresh, replacing a registration the provider still holds for it. */
  register(domain: string): Promise<ProviderDomain>;
  /** Has the provider look at DNS again; null when it no longer knows the registration. */
  check(ref: string): Promise<ProviderDomain | null>;
  /** Forgets the registration; nothing happens when it was gone already. */
  remove(ref: string): Promise<void>;
}

export class SendingDomainUnavailableError extends Error {
  constructor(message = 'the mail provider did not answer') {
    super(message);
    this.name = 'SendingDomainUnavailableError';
  }
}

/** How this installation sends bulk mail; configuration, read-only inside a use case. */
export interface BulkMailPolicy {
  /**
   * The setting `MAIL_SENDING_DOMAIN`. `installation`: the installation's address will do, and a
   * site's own domain is used once it is verified. `site`: only a site's own verified domain, for
   * a host with several organisations. `none`: this installation sends no bulk mail at all, for a
   * mailer whose terms exclude it; a verified domain changes nothing about that.
   */
  sendsFrom: 'installation' | 'site' | 'none';
  /** Null when the installation's mailer manages no sending domains. */
  domains: SendingDomainProvider | null;
  /**
   * What a site may send per 24 hours as long as its `mail.bulk_per_day` says nothing, for a
   * mailer that caps a new account itself. Mail above such a cap waits at the provider and
   * expires there, so the ceiling has to stay below it. Absent: only the warm-up counts.
   */
  dailyMax?: number;
  /** Domains no site may send from: that of the installation's own address. */
  reserved?: readonly string[];
}
