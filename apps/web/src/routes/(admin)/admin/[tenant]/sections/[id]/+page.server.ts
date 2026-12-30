// The native form saves one section update on the timestamp it displayed. An error keeps that
// timestamp and the submitted fields, so a failed save cannot overwrite a concurrent correction.
// Below it, following by mail has forms and actions of its own (`lib/server/mail/follow.ts`).
import { can, slugFromTitle, useCases } from '@mycel/core';
import { fail, redirect } from '@sveltejs/kit';
import { fields, loaded, failureOf, text } from '#lib/server/admin/admin-actions.js';
import { requireTenantPrincipal } from '#lib/server/admin/admin.js';
import { mediaChoices } from '#lib/server/content/content-blocks.js';
import { followActions, followPanel } from '#lib/server/mail/follow.js';
import { contentLocale, localizedEdit } from '#lib/server/content/content-locale.js';
import { postedCover, postedLinks } from '#lib/server/content/archive/cover-and-links.js';
import { refusalOf, refuse } from '#lib/server/http/refuse.js';
import { runtime } from '#lib/server/runtime.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ parent, locals, params, url }) => {
  const { tenant, locale } = await parent();
  const principal = locals.principal!;
  if (!can(principal, 'content:write')) refuse(403);
  const section =
    params.id === 'new'
      ? null
      : await loaded(
          runtime().invoker.run(useCases.getSection, principal, { sectionId: params.id })
        );
  const requested = url.searchParams.get('locale');
  return {
    section,
    editLocale: requested && tenant.locales.includes(requested) ? requested : null,
    media: can(principal, 'media:read')
      ? await mediaChoices(principal, section?.imageId ? [section.imageId] : [])
      : null,
    upload: can(principal, 'media:write'),
    follow: section
      ? await followPanel(principal, tenant, { kind: 'section', ...section }, locale)
      : null,
  };
};

export const actions: Actions = {
  save: async ({ request, locals, url, params, cookies }) => {
    const { principal, tenant } = await requireTenantPrincipal(locals, url, params.tenant);
    if (!can(principal, 'content:write')) refuse(403);
    const data = await request.formData();
    const creating = params.id === 'new';
    const locale = contentLocale(cookies, tenant, text(data, 'contentLocale'));
    let id: string;
    try {
      const { invoker } = runtime();
      const current = creating
        ? undefined
        : await invoker.run(useCases.getSection, principal, { sectionId: params.id });
      const description = localizedEdit(current?.description, locale, text(data, 'description'));
      const input = {
        title: localizedEdit(current?.title, locale, text(data, 'title')),
        description: Object.keys(description).length ? description : undefined,
        order: Number(text(data, 'order')),
        links: postedLinks(data, locale, current?.links),
        ...postedCover(principal, data, current),
      };
      const saved = current
        ? await invoker.run(useCases.updateSection, principal, {
            ...input,
            sectionId: current.id,
            baseUpdatedAt: text(data, 'baseUpdatedAt'),
          })
        : await invoker.run(useCases.createSection, principal, {
            ...input,
            slug: text(data, 'slug').trim() || slugFromTitle(text(data, 'title')),
          });
      id = saved.id;
    } catch (e) {
      const refusal = refusalOf(e);
      const { status, body } = failureOf(refusal, 'save', {
        conflict: creating ? 'admin.sections.slugTaken' : 'admin.sections.conflict',
        issues: {
          'content.section.link-label-required': 'admin.sections.labelRequired',
          'content.reference.media-unknown': 'admin.sections.coverInvalid',
          'content.reference.media-not-image': 'admin.sections.coverInvalid',
        },
      });
      const updatedAt = refusal.issues[0]?.params?.updatedAt;
      return fail(status, {
        ...body,
        values: fields(data),
        conflictAt: typeof updatedAt === 'string' ? updatedAt : null,
      });
    }
    redirect(303, `/admin/${tenant.slug}/sections/${id}?saved=1&locale=${locale}`);
  },
  ...followActions('section'),
};
