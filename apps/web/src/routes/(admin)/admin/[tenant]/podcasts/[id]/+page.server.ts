// One podcast: its settings on the timestamp the form displayed, and apart from them the switch that
// publishes it and the removal. A refused save keeps what was typed and the timestamp it was typed
// on. The use cases hold the authorization: changing a podcast that is on, and the switch, ask for
// `content:publish`, following by mail for `mailing:send`.
import { can, slugFromTitle, useCases, type Podcast } from '@mycel/core';
import { fail, redirect, type RequestEvent } from '@sveltejs/kit';
import type { UiKey } from '../../../../../../i18n/index.js';
import { fields, loaded, failureOf, text } from '#lib/server/admin/admin-actions.js';
import { requireTenantPrincipal } from '#lib/server/admin/admin.js';
import { mediaChoices } from '#lib/server/content/content-blocks.js';
import { contentLocale } from '#lib/server/content/content-locale.js';
import { PODCAST_ISSUES, podcastPanel, postedPodcast } from '#lib/server/content/podcast/panel.js';
import { followActions, followPanel } from '#lib/server/mail/follow.js';
import { refusalOf, refuse } from '#lib/server/http/refuse.js';
import { runtime } from '#lib/server/runtime.js';
import type { Actions, PageServerLoad, RouteParams } from './$types';

export const load: PageServerLoad = async ({ parent, locals, params, url }) => {
  const { tenant, locale } = await parent();
  const principal = locals.principal!;
  if (!can(principal, 'content:write')) refuse(403);
  const podcast: Podcast | null =
    params.id === 'new'
      ? null
      : (
          await loaded(
            runtime().invoker.run(useCases.getPodcast, principal, {
              podcastId: params.id,
              locale: tenant.defaultLocale,
            })
          )
        ).podcast;
  const requested = url.searchParams.get('locale');
  return {
    podcast,
    editLocale: requested && tenant.locales.includes(requested) ? requested : null,
    media: can(principal, 'media:read')
      ? await mediaChoices(principal, podcast?.imageId ? [podcast.imageId] : [])
      : null,
    upload: can(principal, 'media:write'),
    panel: podcast ? await podcastPanel(principal, tenant, podcast) : null,
    follow: podcast
      ? await followPanel(principal, tenant, { kind: 'podcast', ...podcast }, locale)
      : null,
  };
};

/** Switch the podcast on or off, on the version the screen showed. */
const change =
  (action: 'publish' | 'unpublish') =>
  async ({ request, locals, url, params }: RequestEvent<RouteParams>) => {
    const { principal, tenant } = await requireTenantPrincipal(locals, url, params.tenant);
    const data = await request.formData();
    const useCase = action === 'publish' ? useCases.publishPodcast : useCases.unpublishPodcast;
    try {
      await runtime().invoker.run(useCase, principal, {
        podcastId: params.id,
        baseUpdatedAt: text(data, 'baseUpdatedAt'),
      });
    } catch (e) {
      const copy = { conflict: 'admin.podcast.conflict' as const, issues: PODCAST_ISSUES };
      const { status, body } = failureOf(refusalOf(e), action, copy);
      return fail(status, { ...body, values: undefined });
    }
    redirect(303, `/admin/${tenant.slug}/podcasts/${params.id}#publication`);
  };

export const actions: Actions = {
  save: async ({ request, locals, url, params, cookies }) => {
    const { principal, tenant } = await requireTenantPrincipal(locals, url, params.tenant);
    if (!can(principal, 'content:write')) refuse(403);
    const data = await request.formData();
    const locale = contentLocale(cookies, tenant, text(data, 'contentLocale'));
    const slug = text(data, 'slug').trim();
    let id: string;
    try {
      const { invoker } = runtime();
      if (params.id === 'new')
        ({ id } = await invoker.run(useCases.createPodcast, principal, {
          ...postedPodcast(principal, data, locale),
          slug: slug || slugFromTitle(text(data, 'title')),
        }));
      else {
        const { podcast } = await invoker.run(useCases.getPodcast, principal, {
          podcastId: params.id,
          locale,
        });
        ({ id } = await invoker.run(useCases.updatePodcast, principal, {
          ...postedPodcast(principal, data, locale, podcast),
          podcastId: podcast.id,
          baseUpdatedAt: text(data, 'baseUpdatedAt'),
          ...(slug ? { slug } : {}),
        }));
      }
    } catch (e) {
      const refusal = refusalOf(e);
      // A conflict is a newer version, which says when, or an address another podcast has.
      const conflict: UiKey = refusal.issues[0]?.params?.updatedAt
        ? 'admin.podcast.conflict'
        : 'admin.sections.slugTaken';
      const { status, body } = failureOf(refusal, 'save', { conflict, issues: PODCAST_ISSUES });
      return fail(status, { ...body, values: fields(data) });
    }
    redirect(303, `/admin/${tenant.slug}/podcasts/${id}?done=saved&locale=${locale}`);
  },
  publish: change('publish'),
  unpublish: change('unpublish'),
  ...followActions('podcast'),
  remove: async ({ locals, url, params }) => {
    const { principal, tenant } = await requireTenantPrincipal(locals, url, params.tenant);
    try {
      await runtime().invoker.run(useCases.deletePodcast, principal, { podcastId: params.id });
    } catch (e) {
      const copy = { conflict: 'admin.podcast.refused.inUse' as const, issues: PODCAST_ISSUES };
      const { status, body } = failureOf(refusalOf(e), 'remove', copy);
      return fail(status, { ...body, values: undefined });
    }
    redirect(303, `/admin/${tenant.slug}/podcasts`);
  },
};
