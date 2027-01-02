// The paywall setting as use cases (ADR 050 rules 1, 8 and 10). Reading asks for `content:read`;
// writing for `content:publish`, because a change shows on the public site at once and decides how
// new articles start. Both are rights of a key the hoster issues for one site. A change touches no
// article: going from hard to soft opens nothing and the other way closes nothing.
//
// A form is refused while the site has nothing to put in its message, and `none` is never refused
// for what the rest names, so a site can always switch the message off.

import { z } from 'zod';
import { UseCaseError, type Issue } from '../../errors.js';
import type { TransactionContext } from '../../ports.js';
import { defineUseCase } from '../../registry.js';
import '../ports.js';
import '../../theme/ports.js';
import { isSoft, Paywall } from './model.js';
import {
  hasClosedItems,
  newsletterIssue,
  offeredSubscription,
  offersNewsletter,
} from './offers.js';
import { membershipPayable } from '../../money/readiness.js';

async function paywallIssues(ctx: TransactionContext, paywall: Paywall): Promise<Issue[]> {
  if (paywall.form === 'none') return [];
  const issues: Issue[] = [];
  const formId = paywall.newsletterFormId;
  const newsletter = formId ? await newsletterIssue(ctx, formId) : null;
  if (newsletter) issues.push({ path: 'paywall.newsletterFormId', message: newsletter });
  for (const id of paywall.newArticles?.tierIds ?? [])
    if (!(await ctx.accessTiers.get(id)))
      issues.push({
        path: 'paywall.newArticles.tierIds',
        message: 'content.reference.tier-unknown',
        params: { id },
      });
  const subscription = await offeredSubscription(ctx);
  if (paywall.opensWith === 'subscription' && !subscription)
    issues.push({ path: 'paywall.opensWith', message: 'site.paywall.subscription.required' });
  if (issues.length || !isSoft(paywall.form)) return issues;
  const signup = formId !== null && offersNewsletter(ctx);
  if (!signup && !subscription && !(await hasClosedItems(ctx)))
    issues.push({ path: 'paywall.form', message: 'site.paywall.offer.required' });
  return issues;
}

const version = z.number().int().nonnegative();
const PaywallState = z.object({ version, value: Paywall });

/** What a message could offer now besides the form the setting names, for who chooses (rule 8). */
const PaywallAvailable = z.object({
  /** The site may send mail, so a signup form can be offered. */
  newsletter: z.boolean(),
  /** The tier a message offers, and whether the site can take a payment for it now. */
  subscription: z.object({ tierId: z.string().guid(), payable: z.boolean() }).nullable(),
});

export const getPaywall = defineUseCase({
  name: 'site.paywall.get',
  kind: 'query',
  description:
    "Read how this site asks readers to sign up or pay. `form`: `none`, `closable` (a message a reader can close), `metered` (a message after `freeArticles` open articles in a calendar month) or `hard` (new articles start closed, with `newArticles`). `closable` and `metered` close no text: everybody, search engines included, can read an open article. Who may read an article is that article's own `access`. `available` says what a message can offer now: whether a newsletter can be, and the subscription with whether the site can take a payment for it.",
  requires: 'content:read',
  input: z.object({}).strict(),
  output: PaywallState.extend({ available: PaywallAvailable }),
  examples: [{ input: {} }],
  async handler(ctx) {
    const tier = await offeredSubscription(ctx);
    return {
      ...(await ctx.siteSettings.paywall()),
      available: {
        newsletter: offersNewsletter(ctx),
        subscription: tier && { tierId: tier.id, payable: await membershipPayable(ctx) },
      },
    };
  },
});

export const updatePaywall = defineUseCase({
  name: 'site.paywall.update',
  kind: 'command',
  description:
    'Replace how this site asks readers to sign up or pay, at a known version; it shows on the public site at once. No existing article opens or closes: that is the `access` of the article. `hard` needs `newArticles`, the access a new article gets when its input names none. `closable` and `metered` need something to offer: `newsletterFormId` (a signup form), a paid access tier with a price and a `signupPath`, or a closed article to sign in for. `opensWith` says what opens an article at the limit of `metered`; `subscription` needs such a tier.',
  requires: 'content:publish',
  input: z.object({ baseVersion: version, paywall: Paywall }).strict(),
  output: PaywallState,
  examples: [
    { input: { baseVersion: 0, paywall: { form: 'none' } } },
    {
      input: {
        baseVersion: 0,
        paywall: { form: 'hard', newArticles: { level: 'members', teaser: 'lead' } },
      },
      note: 'New articles start closed for who is not signed in; existing ones stay as they are.',
    },
  ],
  async handler(ctx, { baseVersion, paywall }) {
    const issues = await paywallIssues(ctx, paywall);
    if (issues.length)
      throw new UseCaseError('invalid_input', 'the paywall cannot be set like this', issues);
    const next = await ctx.siteSettings.updatePaywall(baseVersion, paywall);
    if (next === null) throw new UseCaseError('conflict', 'site.settings.conflict');
    return { version: next, value: paywall };
  },
});
