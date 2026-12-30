// One announcement bar, new or stored (ADR 045 rules 8 and 12). `new` stores nothing until it is
// saved, so looking at the form leaves no empty drafts; `?target=` fills in where it leads, for the
// button on a campaign. A bar that is on is a change of the site, so its form asks the right to
// publish. Rejected: a draft made by the button that opens the form, which the list would keep of
// everyone who only looked.
import { can, isUuid, useCases } from '@mycel/core';
import { loaded } from '#lib/server/admin/admin-actions.js';
import { adminTimeZone } from '#lib/server/admin/admin.js';
import {
  askBar,
  barTargets,
  barValues,
  mayEdit,
  readBar,
  refusedReason,
  saveBar,
  stepBar,
} from '#lib/server/announcements/admin.js';
import { refuse } from '#lib/server/http/refuse.js';
import { runtime } from '#lib/server/runtime.js';
import { langOf } from '../../../../../../i18n/index.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ parent, locals, params, url }) => {
  const { contentLocale } = await parent();
  const principal = locals.principal!;
  const isNew = params.id === 'new';
  if (!isNew && !isUuid(params.id)) refuse(404);
  if (!can(principal, 'content:write')) refuse(403);
  const bar = isNew
    ? null
    : await loaded(
        runtime().invoker.run(useCases.getAnnouncement, principal, {
          announcementId: params.id,
          locale: contentLocale,
        })
      );
  if (!mayEdit(principal, bar)) refuse(403);
  const { zone, site } = await adminTimeZone(locals);
  const target = url.searchParams.get('target');
  const values = bar
    ? barValues(bar, contentLocale, zone)
    : readBar((field) => (field === 'target' && isUuid(target ?? '') ? target : null));
  const lang = langOf(locals);
  const [items, { facts }] = await Promise.all([
    barTargets(principal, isUuid(values.target) ? [values.target] : [], contentLocale, lang),
    loaded(askBar(principal, { values, current: bar, locale: contentLocale }, { lang, zone })),
  ]);
  return {
    bar: bar && { id: bar.id, version: bar.version, on: !!bar.publishedAt, ...bar.standing },
    values,
    items,
    facts,
    canPublish: can(principal, 'content:publish'),
    refused: refusedReason(url.searchParams.get('refused')),
    /** The step that was just taken, for the notice. */
    done: (['off', 'saved'] as const).find((step) => url.searchParams.has(step)),
    /** The zone the moments are in, named only where it is not the site's. */
    namedZone: zone === site ? null : zone,
  };
};

export const actions: Actions = {
  save: (event) => saveBar(event, false),
  publish: (event) => saveBar(event, true),
  unpublish: (event) => stepBar(event, 'unpublish'),
  delete: (event) => stepBar(event, 'delete'),
};
