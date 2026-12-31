// Under which name a tenant may count: only that of a hostname of its own. Every site of an
// installation counts to the same Plausible (`PLAUSIBLE_ORIGIN`), so another name would add visits
// to another tenant's statistics.
// `isOwnSite` is the only copy of the rule. Connecting a site refuses a name that fails it
// (`requireOwnVisitSite`), and `measuredSite` applies it again wherever something is about to be
// counted, because the answer changes afterwards: a domain is removed or loses its verification.
// The connection is then left as it is and counts nothing.
// Rejected: checking only when connecting (a removed domain would keep counting, also after another
// tenant verified it), and removing the connection when a hostname goes (a DNS outage that
// withdraws a verification would lose the key for good).

import type { TransactionContext } from '../ports.js';
import '../tenants/ports.js';
import './ports.js';
import type { HostnameRecord } from '../tenants/ports.js';

/** `www.` on either side counts as the same site, as Plausible's site names usually drop it. */
export function sameSite(domain: string, hostname: string): boolean {
  const bare = (value: string) => value.toLowerCase().replace(/^www\./, '');
  return bare(domain) === bare(hostname);
}

/** Whether `domain` names one of these hostnames: the platform one, or a verified custom one. */
export function isOwnSite(
  domain: string,
  hostnames: readonly Pick<HostnameRecord, 'hostname' | 'kind' | 'verifiedAt'>[]
): boolean {
  return hostnames.some(
    (h) => (h.kind === 'platform' || h.verifiedAt !== null) && sameSite(domain, h.hostname)
  );
}

/**
 * The Plausible site this tenant counts to now, or null when it counts nothing: measurement is
 * off, the host has not connected the site, or the connected name is no longer its own. Everything
 * that counts reads this, never the setting or the connection itself.
 */
export async function measuredSite(ctx: TransactionContext): Promise<string | null> {
  if (!(await ctx.analyticsSettings.get()).value.visits) return null;
  const site = await ctx.visits.site();
  if (site === null) return null;
  return isOwnSite(site, await ctx.hostnames.list()) ? site : null;
}
