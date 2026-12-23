// Which Plausible site a tenant may count to: only one named after a hostname of its own. Every
// site of an installation counts to the same Plausible (`PLAUSIBLE_ORIGIN`), so a freely typed name
// would let one tenant's administrator add visits and signups to another tenant's statistics.
// `isOwnSite` is the only copy of the rule. `analytics.settings.update` refuses a name that fails
// it, and `measuredSite` applies it again wherever something is about to be counted, because the
// answer changes after the save: a domain is removed, loses its verification, or arrives
// unverified with an import. The stored name is then left as it is and counts nothing.
// Rejected: checking only on save (a removed domain would keep counting, also after another
// tenant verified it), clearing the setting when a hostname goes (a DNS outage that withdraws a
// verification would lose the setting for good), and refusing only names other tenants hold (the
// refusal would tell an administrator which names those are).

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
 * off, or the stored name is not (or no longer) its own. Everything that counts reads this, never
 * the setting itself.
 */
export async function measuredSite(ctx: TransactionContext): Promise<string | null> {
  const domain = (await ctx.analyticsSettings.get()).value.plausibleDomain;
  if (domain === null) return null;
  return isOwnSite(domain, await ctx.hostnames.list()) ? domain : null;
}
