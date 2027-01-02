// How the site asks its readers to sign up or pay (ADR 050), through `site.paywall.get` and
// `.update`. The setting closes and opens no article, so the screen also counts what is open and
// closed and leads to the article list, where a bulk plan changes that (rule 3).
// Rejected: a button here that closes everything, which hides what it closes until it is done.
import { can, pickAny, useCases } from '@mycel/core';
import { act, text } from '#lib/server/admin/admin-actions.js';
import {
  articleCounts,
  paywallFrom,
  signupForms,
  typedPaywall,
} from '#lib/server/access/paywall.js';
import { tierDirectory } from '#lib/server/access/tiers.js';
import { contentLocale } from '#lib/server/content/content-locale.js';
import { refuse } from '#lib/server/http/refuse.js';
import { requireTenantPrincipal } from '#lib/server/admin/admin.js';
import { runtime } from '#lib/server/runtime.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ parent, locals }) => {
  const { tenant, locale } = await parent();
  const principal = locals.principal!;
  if (!can(principal, 'content:publish')) refuse(403);
  const [paywall, forms, tiers, articles] = await Promise.all([
    runtime().invoker.run(useCases.getPaywall, principal, {}),
    signupForms(principal, locale, tenant.defaultLocale),
    tierDirectory(principal),
    articleCounts(principal),
  ]);
  return {
    ...paywall,
    forms,
    tiers: tiers.map((tier) => ({ id: tier.id, name: pickAny(tier.name, locale) ?? tier.slug })),
    articles,
  };
};

export const actions: Actions = {
  save: (event) =>
    act(
      event,
      'save',
      {
        conflict: 'admin.paywall.conflict',
        issues: {
          'site.paywall.offer.required': 'admin.paywall.offer.required',
          'site.paywall.subscription.required': 'admin.paywall.noSubscription',
          'site.paywall.newsletter-form.not-signup': 'admin.paywall.newsletter.unknown',
          'content.reference.form-unknown': 'admin.paywall.newsletter.unknown',
          'content.reference.tier-unknown': 'admin.paywall.tiers.unknown',
          'content.access.tier-ids-required': 'admin.paywall.tiers.required',
        },
      },
      async (principal, data) => {
        const { tenant } = await requireTenantPrincipal(
          event.locals,
          event.url,
          event.params.tenant
        );
        const { invoker } = runtime();
        const stored = await invoker.run(useCases.getPaywall, principal, {});
        await invoker.run(useCases.updatePaywall, principal, {
          baseVersion: Number(text(data, 'baseVersion')),
          paywall: paywallFrom(
            data,
            stored.value,
            contentLocale(event.cookies, tenant, text(data, 'contentLocale')),
            {
              tierIds: (await tierDirectory(principal)).map((tier) => tier.id),
              subscription: stored.available.subscription !== null,
            }
          ),
        });
        return { action: 'save', saved: true as const };
      },
      async (e, _principal, data) => ({
        ...typedPaywall(data),
        // `paywall.newArticles.tierIds`: the field the refusal is about.
        field: e.issues[0]?.path.split('.').at(-1) ?? '',
      })
    ),
};
