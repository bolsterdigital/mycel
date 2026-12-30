// Clearing the examples a new site started with (docs/reference/starter.md): what goes and what
// stays first, then one action. The form posts the ids it showed, so what changed meanwhile is
// shown again instead of done. The question whether to go public first (`?from=visibility`, the
// domains screen) leads here too, and the way back is then to that question.
// Rejected: the question in the list, where six titles, a petition that closes for good and why
// something stays do not fit.
import { can, useCases } from '@mycel/core';
import { error, redirect } from '@sveltejs/kit';
import { act, loaded } from '#lib/server/admin/admin-actions.js';
import { runtime } from '#lib/server/runtime.js';
import { ui } from '../../../../../../i18n/index.js';
import type { Actions, PageServerLoad } from './$types';

/** Where someone goes from here, and how that screen hears that the examples are gone. */
const ways = (url: URL, slug: string) =>
  url.searchParams.get('from') === 'visibility'
    ? {
        back: `/admin/${slug}/domeinen#visibility`,
        done: `/admin/${slug}/domeinen?done=examples#visibility`,
        clear: '?/clear&from=visibility',
      }
    : {
        back: `/admin/${slug}/content?type=page`,
        done: `/admin/${slug}/content?type=page&done=examples`,
        clear: '?/clear',
      };

export const load: PageServerLoad = async ({ parent, locals, url, params }) => {
  const { locale } = await parent();
  const principal = locals.principal!;
  if (!can(principal, 'content:publish')) error(403, ui(locale)('admin.error.forbidden'));
  const { examples } = await loaded(runtime().invoker.run(useCases.listExamples, principal, {}));
  const { back, clear } = ways(url, params.tenant);
  return { examples, links: { back, clear } };
};

const CHANGED = 'admin.content.examples.changed';

export const actions: Actions = {
  clear: async (event) => {
    const result = await act(
      event,
      'clear',
      { conflict: CHANGED, invalid: CHANGED },
      async (principal, form) =>
        runtime().invoker.run(useCases.deleteExamples, principal, {
          itemIds: form.getAll('item').map(String),
        })
    );
    if ('status' in result) return result;
    redirect(303, ways(event.url, event.params.tenant).done);
  },
};
