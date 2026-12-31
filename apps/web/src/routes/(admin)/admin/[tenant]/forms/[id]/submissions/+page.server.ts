// Ask the registry for the filtered page. Delivery details have their own reading permission.
import { can, useCases } from '@mycel/core';
import { loaded } from '#lib/server/admin/admin-actions.js';
import { runtime } from '#lib/server/runtime.js';
import { submissionFilters } from './filters.js';
import type { PageServerLoad } from './$types';
export const load: PageServerLoad = async ({ locals, params, url, parent }) => {
  const { timeZone } = await parent();
  const p = locals.principal!,
    run = runtime().invoker;
  const search = url.searchParams;
  const at = search.get('at'),
    id = search.get('after');
  const page = await loaded(
    run.run(useCases.listFormSubmissions, p, {
      formId: params.id,
      locale: locals.lang,
      ...submissionFilters(search, timeZone),
      after: at || id ? { createdAt: at ?? '', id: id ?? '' } : undefined,
    })
  );
  const failed = can(p, 'mailing:read')
    ? await Promise.all(
        page.submissions.map(async (s) => {
          const { actions } = await loaded(
            run.run(useCases.getFormMailStatus, p, { submissionId: s.id })
          );
          return actions.some((a) => a.state === 'abandoned' || a.lastError) ? s.id : null;
        })
      )
    : [];
  const query = new URLSearchParams(search);
  query.delete('at');
  query.delete('after');
  const base = url.pathname,
    exportUrl = base + '/export?' + query;
  if (page.next) {
    query.set('at', page.next.createdAt);
    query.set('after', page.next.id);
  }
  return {
    page,
    failed,
    base,
    exportUrl,
    canExport: can(p, 'supporters:export'),
    next: page.next ? base + '?' + query : null,
    q: search.get('q') ?? '',
    from: search.get('from') ?? '',
    until: search.get('until') ?? '',
    status: search.get('status') ?? '',
  };
};
