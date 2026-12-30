// New and existing profiles share a native form. The original timestamp survives a failed save;
// rejected: refreshing it after a conflict, which would silently authorize an overwrite.
import { can, useCases } from '@mycel/core';
import { fail, redirect } from '@sveltejs/kit';
import { loaded, failureOf } from '#lib/server/admin/admin-actions.js';
import { requireTenantPrincipal } from '#lib/server/admin/admin.js';
import { cropLinkOf } from '#lib/server/admin/assist/crop-proposal.js';
import { refusalOf, refuse } from '#lib/server/http/refuse.js';
import { runtime } from '#lib/server/runtime.js';
import { contentLocale } from '#lib/server/content/content-locale.js';
import { mediaChoices } from '#lib/server/content/content-blocks.js';
import { fields, personFields, personSlug } from '#lib/server/people/form.js';
import { personSitePath } from '#lib/server/people/directory.js';
import { adminSiteUrls } from '#lib/server/site.js';
import { throughPass } from '#lib/server/content/address/view-links.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ parent, locals, params, url }) => {
  const { tenant, contentLocale, viewClosedSite } = await parent();
  const principal = locals.principal!;
  if (!can(principal, 'content:write')) refuse(403);
  const person =
    params.id === 'new'
      ? null
      : await loaded(runtime().invoker.run(useCases.getPerson, principal, { personId: params.id }));
  // "View on the site" (MY-265): only when the site serves the page, in the admin's content locale.
  const sitePath = person
    ? await personSitePath(principal, person, contentLocale, tenant.defaultLocale)
    : null;
  return {
    person,
    siteHref: sitePath
      ? throughPass((await adminSiteUrls(principal, tenant.slug))(sitePath), viewClosedSite)
      : null,
    kind:
      person?.kind ?? (url.searchParams.get('kind') === 'organisation' ? 'organisation' : 'person'),
    media: can(principal, 'media:read')
      ? await mediaChoices(principal, person?.imageId ? [person.imageId] : [])
      : null,
    upload: can(principal, 'media:write'),
    cropLink: person
      ? await cropLinkOf(runtime().invoker, principal, tenant.slug, person)
      : undefined,
  };
};
export const actions: Actions = {
  default: async ({ request, locals, url, params, cookies }) => {
    const { principal, tenant } = await requireTenantPrincipal(locals, url, params.tenant);
    const data = await request.formData();
    try {
      const current =
        params.id === 'new'
          ? undefined
          : await runtime().invoker.run(useCases.getPerson, principal, { personId: params.id });
      const input = personFields(
        data,
        contentLocale(cookies, tenant, String(data.get('contentLocale') ?? '')),
        current
      );
      const { kind, ...rest } = input;
      const saved = current
        ? await runtime().invoker.run(useCases.updatePerson, principal, {
            ...rest,
            personId: current.id,
            baseUpdatedAt: String(data.get('baseUpdatedAt') ?? ''),
          })
        : await runtime().invoker.run(useCases.createPerson, principal, {
            ...rest,
            kind,
            slug: personSlug(data),
          });
      redirect(303, `/admin/${tenant.slug}/people/${saved.id}?saved=1`);
    } catch (e) {
      const { status, body } = failureOf(refusalOf(e), 'save', {
        conflict: 'admin.people.conflict',
        invalid: 'admin.people.invalid',
      });
      return fail(status, { ...body, values: fields(data) });
    }
  },
};
