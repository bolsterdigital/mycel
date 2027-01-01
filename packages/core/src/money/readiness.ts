// Whether this site can take a membership now (ADR 050 rule 9), so a page says so before anyone
// fills in a form: the site is active and may take money, the installation has a provider that
// can charge a mandate (a membership renews), and that provider has what it needs from the site.
// The same conditions `startPayment` refuses on, asked beforehand; the refusal stays, because a
// connection can be paused between the page and the post.
//
// Its own module: the content module reads it for the prompt on a restricted item, and
// `membership.ts` reads the content module. Rejected: asking the connections here (only the
// installation knows whether its provider uses one; the trial provider does not).

import { active, entitled } from '../entitlements/guards.js';
import type { TransactionContext } from '../ports.js';
import './ports.js';

export async function membershipPayable(ctx: TransactionContext): Promise<boolean> {
  if (!active(ctx.principal) || !entitled(ctx.principal, 'donations.enabled')) return false;
  const provider = ctx.paymentProvider;
  if (!provider?.chargeMandate) return false;
  return provider.ready ? provider.ready() : true;
}
