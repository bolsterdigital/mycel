// What a site can offer a reader where it asks for something (ADR 050 rule 8): the newsletter, the
// subscription and signing in, each only when it works now. The setting's own checks ask it before
// a form is chosen, and a page asks it again every time it is read, because a tier, a form or a
// payment connection changes without the setting changing. Nothing here decides who reads what.

import { active, entitled } from '../../entitlements/guards.js';
import type { FormDefinition } from '../../forms/model.js';
import '../../forms/ports.js';
import { membershipPayable } from '../../money/readiness.js';
import type { TransactionContext } from '../../ports.js';
import { MAX_PAGE_SIZE } from '../../util/page-size.js';
import { sellable, type AccessTier, type TierPrices } from '../access/model.js';
import '../ports.js';
import '../../theme/ports.js';
import { isSoft, type Paywall } from './model.js';

/** The signup form `id` names, or the issue code that says why it cannot stand in a message. */
export async function newsletterIssue(ctx: TransactionContext, id: string): Promise<string | null> {
  const form = await ctx.forms.findById(id);
  if (!form) return 'content.reference.form-unknown';
  return form.kind === 'signup' ? null : 'site.paywall.newsletter-form.not-signup';
}

export const offersNewsletter = (ctx: TransactionContext): boolean =>
  entitled(ctx.principal, 'mailing.enabled');

/**
 * The tier the message offers: the first in display order that sells and names the page where
 * (ADR 016, 2026-11-18), or null. Whether that page can take a payment now is another question
 * (`money/readiness.ts`), which changes the words of the offer and not whether there is one.
 */
export async function offeredSubscription(ctx: TransactionContext): Promise<AccessTier | null> {
  let first: AccessTier | null = null;
  let after: string | null = null;
  do {
    const page: { rows: AccessTier[]; next: string | null } = await ctx.accessTiers.list(
      after,
      MAX_PAGE_SIZE
    );
    for (const tier of page.rows)
      if (sellable(tier) && tier.signupPath && (!first || tier.order < first.order)) first = tier;
    after = page.next;
  } while (after);
  return first;
}

/** Whether anything published is closed, so that signing in gives a reader something. */
export const hasClosedItems = async (ctx: TransactionContext): Promise<boolean> =>
  (await ctx.content.listPublished({ closed: true }, null, 1)).length > 0;

/**
 * The signup form the site chose for its messages, while it can take a signup; null otherwise, also
 * for a form that was removed or became another kind since.
 */
export async function paywallNewsletter(ctx: TransactionContext): Promise<FormDefinition | null> {
  const id = (await ctx.siteSettings.paywall()).value.newsletterFormId;
  if (!id || !active(ctx.principal) || !offersNewsletter(ctx)) return null;
  const form = await ctx.forms.findById(id);
  return form?.kind === 'signup' ? form : null;
}

/** What the message on an open article has to offer now. */
export interface PaywallOffers {
  paywall: Paywall;
  newsletter: FormDefinition | null;
  subscription: { path: string; prices: TierPrices; payable: boolean } | null;
  /**
   * Signing in gives something: a closed article to read, or, for who holds the subscription the
   * message asks for, the end of that message.
   */
  signin: boolean;
}

/**
 * The offers of a soft form, or null while the site shows no message on an open article: another
 * form, or nothing left that works.
 */
export async function paywallOffers(ctx: TransactionContext): Promise<PaywallOffers | null> {
  const paywall = (await ctx.siteSettings.paywall()).value;
  if (!isSoft(paywall.form)) return null;
  const newsletter = await paywallNewsletter(ctx);
  const tier = await offeredSubscription(ctx);
  const subscription = tier && {
    path: tier.signupPath!,
    prices: tier.prices,
    payable: await membershipPayable(ctx),
  };
  const signin = subscription !== null || (await hasClosedItems(ctx));
  return newsletter || signin ? { paywall, newsletter, subscription, signin } : null;
}
