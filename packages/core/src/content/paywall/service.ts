// The paywall setting as use cases (ADR 050 rules 1, 8 and 10). Reading asks for `content:read`;
// writing for `content:publish`, because a change shows on the public site at once and decides how
// new articles start. Both are rights of a key the hoster issues for one site. A change touches no
// article: going from hard to soft opens nothing and the other way closes nothing.
//
// A form is refused while the site has nothing to put in its message, and `none` is never refused
// for what the rest names, so a site can always switch the message off.

import { z } from 'zod';
import { entitled } from '../../entitlements/guards.js';
import { UseCaseError, type Issue } from '../../errors.js';
import '../../forms/ports.js';
import type { TransactionContext } from '../../ports.js';
import { defineUseCase } from '../../registry.js';
import { MAX_PAGE_SIZE } from '../../util/page-size.js';
import { sellable, type AccessTier } from '../access/model.js';
import '../ports.js';
import '../../theme/ports.js';
import { isSoft, Paywall } from './model.js';

/** The signup form `id` names, or the issue code that says why it cannot stand in a message. */
async function newsletterIssue(ctx: TransactionContext, id: string): Promise<string | null> {
  const form = await ctx.forms.findById(id);
  if (!form) return 'content.reference.form-unknown';
  return form.kind === 'signup' ? null : 'site.paywall.newsletter-form.not-signup';
}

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
async function hasClosedItems(ctx: TransactionContext): Promise<boolean> {
  let after: Parameters<TransactionContext['content']['listPublished']>[1] = null;
  for (;;) {
    const rows = await ctx.content.listPublished({}, after, MAX_PAGE_SIZE);
    if (rows.some((row) => row.access !== 'public')) return true;
    const last = rows.at(-1);
    if (!last || rows.length < MAX_PAGE_SIZE) return false;
    after = last;
  }
}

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
  const signup = formId !== null && entitled(ctx.principal, 'mailing.enabled');
  if (!signup && !subscription && !(await hasClosedItems(ctx)))
    issues.push({ path: 'paywall.form', message: 'site.paywall.offer.required' });
  return issues;
}

const version = z.number().int().nonnegative();
const PaywallState = z.object({ version, value: Paywall });

export const getPaywall = defineUseCase({
  name: 'site.paywall.get',
  kind: 'query',
  description:
    "Read how this site asks readers to sign up or pay. `form`: `none`, `closable` (a message a reader can close), `metered` (a message after `freeArticles` open articles in a calendar month) or `hard` (new articles start closed, with `newArticles`). `closable` and `metered` close no text: everybody, search engines included, can read an open article. Who may read an article is that article's own `access`.",
  requires: 'content:read',
  input: z.object({}).strict(),
  output: PaywallState,
  examples: [{ input: {} }],
  handler: async (ctx) => ctx.siteSettings.paywall(),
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
