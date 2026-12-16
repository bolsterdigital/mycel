// Form inventory calls the shared registry; native creation immediately opens the editor.
import { can, notFound, pickAny, UseCaseError, useCases } from '@mycel/core';
import { tierDirectory } from '#lib/server/access/tiers.js';
import { redirect } from '@sveltejs/kit';
import { act, loaded, text } from '#lib/server/admin/admin-actions.js';
import { runtime } from '#lib/server/runtime.js';
import type { Actions, PageServerLoad } from './$types';
const copy = { conflict: 'admin.forms.conflict', invalid: 'admin.forms.invalid' } as const;
export const load: PageServerLoad = async ({ parent, locals }) => {
  const { locale } = await parent();
  const principal = locals.principal!;
  const { invoker } = runtime();
  const { forms } = await loaded(invoker.run(useCases.listForms, principal, {}));
  const from = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const counts = can(principal, 'supporters:read')
    ? await Promise.all(
        forms.map(async ({ id }) => {
          const { total } = await loaded(
            invoker.run(useCases.listFormSubmissions, principal, {
              formId: id,
              from,
              limit: 1,
            })
          );
          return total;
        })
      )
    : null;
  return {
    forms,
    counts,
    // A membership form sells one paid tier (MY-254 PR 4): one choice per paid tier.
    paidTiers: can(principal, 'content:read')
      ? (await tierDirectory(principal))
          .filter((tier) => tier.kind === 'paid')
          .map((tier) => ({ id: tier.id, name: pickAny(tier.name, locale) ?? tier.slug }))
      : [],
  };
};
export const actions: Actions = {
  create: (event) =>
    act(event, 'create', copy, async (principal, data) => {
      const [kind, tierId] = text(data, 'kind').split(':');
      const name = text(data, 'name').trim();
      if (!name) throw new UseCaseError('invalid_input', 'form name required');
      const tenant = await runtime().tenants.findById(principal.tenantId);
      if (!tenant) throw notFound('tenant');
      const form = await runtime().invoker.run(useCases.createForm, principal, {
        kind: kind as 'contact',
        ...(tierId ? { tierId } : {}),
        name: { [tenant.defaultLocale]: name },
      });
      redirect(303, `/admin/${event.params.tenant}/forms/${form.id}`);
    }),
};
