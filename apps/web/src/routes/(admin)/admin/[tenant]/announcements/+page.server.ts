// The announcement bars of a site (ADR 045): one read of `site.announcement.list` in the content
// locale, which says where each stands and when visitors will see it, and the names of the pages
// they lead to. A bar is made and changed on a screen of its own; here it is switched on and off.
import { can, pickAny, useCases } from '@mycel/core';
import { loaded } from '#lib/server/admin/admin-actions.js';
import { barTargets, mayEdit, stepBar } from '#lib/server/announcements/admin.js';
import { runtime } from '#lib/server/runtime.js';
import { langOf } from '../../../../../i18n/index.js';
import type { Actions, PageServerLoad } from './$types';

const PAGE_SIZE = 50;

export const load: PageServerLoad = async ({ parent, locals, url }) => {
  const { contentLocale, tenant } = await parent();
  const principal = locals.principal!;
  const offset = Math.min(Math.max(Number(url.searchParams.get('from')) || 0, 0), 100_000);
  const { announcements, nextOffset } = await loaded(
    runtime().invoker.run(useCases.listAnnouncements, principal, {
      locale: contentLocale,
      offset,
      limit: PAGE_SIZE,
    })
  );
  const used = announcements.flatMap(({ target }) =>
    target.kind === 'content' ? target.itemId : []
  );
  const targets = used.length
    ? await barTargets(principal, used, contentLocale, langOf(locals))
    : [];
  const names = new Map(targets.map(({ id, label }) => [id, label]));
  const from = (at: number) => (at ? `?from=${at}` : '?');
  return {
    bars: announcements.map((bar) => ({
      id: bar.id,
      version: bar.version,
      standing: bar.standing,
      address: bar.target.kind === 'url',
      leadsTo: bar.target.kind === 'url' ? bar.target.href : names.get(bar.target.itemId)!,
      /** What it says here, or in the language it does have words for. */
      text: bar.standing.text ?? pickAny(bar.text, contentLocale, tenant.defaultLocale),
      canEdit: mayEdit(principal, bar),
    })),
    /** The step that was just taken, for the notice. */
    done: (['on', 'off', 'deleted'] as const).find((step) => url.searchParams.has(step)),
    canCreate: can(principal, 'content:write'),
    canPublish: can(principal, 'content:publish'),
    paging:
      offset || nextOffset !== null
        ? {
            ...(offset ? { previous: from(Math.max(offset - PAGE_SIZE, 0)) } : {}),
            ...(nextOffset !== null ? { next: from(nextOffset) } : {}),
          }
        : undefined,
  };
};

export const actions: Actions = {
  publish: (event) => stepBar(event, 'publish'),
  unpublish: (event) => stepBar(event, 'unpublish'),
};
