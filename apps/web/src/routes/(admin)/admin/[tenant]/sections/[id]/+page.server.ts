// The native form saves one section update on the timestamp it displayed. An error keeps that
// timestamp and the submitted fields, so a failed save cannot overwrite a concurrent correction.
import { can, MAX_SECTION_LINKS, slugFromTitle, useCases, type Section } from '@mycel/core';
import { fail, redirect } from '@sveltejs/kit';
import { placementFrom } from '#lib/admin/header-fields/placement-fields.js';
import { fields, loaded, failureOf, text } from '#lib/server/admin/admin-actions.js';
import { requireTenantPrincipal } from '#lib/server/admin/admin.js';
import { mediaChoices } from '#lib/server/content/content-blocks.js';
import { contentLocale, localizedEdit } from '#lib/server/content/content-locale.js';
import { refusalOf, refuse } from '#lib/server/http/refuse.js';
import { runtime } from '#lib/server/runtime.js';
import type { Actions, PageServerLoad } from './$types';

function subscriptionLinks(data: FormData, locale: string, previous: Section['links'] = []) {
  return Array.from({ length: MAX_SECTION_LINKS }, (_, index) => {
    const read = (field: string) => text(data, `link.${index}.${field}`).trim();
    const kind = read('kind') as Section['links'][number]['kind'];
    const url = read('url');
    const label =
      kind === 'other' ? localizedEdit(previous[index]?.label, locale, read('label')) : {};
    return { kind, url, label: Object.keys(label).length ? label : undefined };
  }).filter(({ url }) => url);
}

export const load: PageServerLoad = async ({ parent, locals, params, url }) => {
  const { tenant } = await parent();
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
  };
};

export const actions: Actions = {
  default: async ({ request, locals, url, params, cookies }) => {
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
      const imageId = text(data, 'imageId').trim() || null;
      const input = {
        title: localizedEdit(current?.title, locale, text(data, 'title')),
        description: Object.keys(description).length ? description : undefined,
        order: Number(text(data, 'order')),
        links: subscriptionLinks(data, locale, current?.links),
        ...(can(principal, 'media:read')
          ? {
              imageId,
              imagePlacement:
                placementFrom(
                  (key) => text(data, key),
                  'imagePlacement',
                  imageId ?? undefined,
                  current?.imagePlacement
                ) ?? null,
            }
          : {}),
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
};
