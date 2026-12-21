// Lists: one row per list a signup form names or a welcome series exists for, with how
// many are confirmed and how many still have to confirm (`supporter.list` totals), and links to
// what each list already has elsewhere: its welcome series and its signup forms. Only readers of
// `supporters:read` get here, as on Supporters. "Suppressed after a bounce or complaint" joins
// when the site knows of bounces; until then no column that is always zero.
// Rejected: a lists table of its own (a list is still the name forms and supporters share, ADR
// 010 rule 6; a sender and an archive address per list come with the ADR 043 work).
import { can, formDefinitionName, useCases } from '@mycel/core';
import { act, loaded, text } from '#lib/server/admin/admin-actions.js';
import { refuse } from '#lib/server/http/refuse.js';
import { welcomeOverview } from '#lib/server/mail/welcome.js';
import { runtime } from '#lib/server/runtime.js';
import { redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ parent, locals }) => {
  const { locale, tenant } = await parent();
  const principal = locals.principal!;
  if (!can(principal, 'supporters:read')) refuse(403);
  const { invoker } = runtime();
  const rows = await loaded(welcomeOverview(principal, locale));
  const forms = can(principal, 'content:write')
    ? (await loaded(invoker.run(useCases.listForms, principal, {}))).forms
    : [];
  const total = async (list: string, status: 'confirmed' | 'pending') =>
    (await loaded(invoker.run(useCases.listSupporters, principal, { list, status, limit: 1 })))
      .total;
  return {
    canCreate: can(principal, 'content:write') && can(principal, 'content:publish'),
    locales: tenant.locales,
    lists: await Promise.all(
      rows.map(async (row) => ({
        id: row.list,
        label: row.label,
        archive: can(principal, 'content:read')
          ? await loaded(invoker.run(useCases.getArchive, principal, { list: row.list }))
          : null,
        confirmed: await total(row.list, 'confirmed'),
        pending: await total(row.list, 'pending'),
        welcome: (row.series ? (row.series.enabled ? 'on' : 'off') : 'none') as
          'on' | 'off' | 'none',
        forms: forms
          .filter((f) => f.kind === 'signup' && f.list === row.list)
          .map((f) => ({ id: f.id, name: formDefinitionName(f, locale) })),
      }))
    ),
  };
};

export const actions: Actions = {
  create: (event) =>
    act(
      event,
      'create',
      { conflict: 'admin.newsletter.lists.conflict', invalid: 'admin.forms.invalid' },
      async (principal, data) => {
        const tenant = await runtime().tenants.findById(principal.tenantId);
        if (!tenant) refuse(404);
        const addresses = Object.fromEntries(
          tenant.locales.flatMap((locale) => {
            const address = text(data, `archive-${locale}`).trim();
            return address ? [[locale, address]] : [];
          })
        );
        await runtime().invoker.run(useCases.createForm, principal, {
          kind: 'signup',
          list: text(data, 'list').trim(),
          name: { [tenant.defaultLocale]: text(data, 'name').trim() },
          archiveAddresses: addresses,
        });
        redirect(303, `/admin/${tenant.slug}/nieuwsbrief/lijsten`);
      }
    ),
};
