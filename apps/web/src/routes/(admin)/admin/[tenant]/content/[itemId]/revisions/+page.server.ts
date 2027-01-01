// The revisions of one item (TODO #11, brief content-editor § A1): who saved each and when, which
// one is live or planned in which language, and a comparison of two of them (ADR 009 rule 9). The
// comparison is a GET form, so it has its own URL and works without JavaScript. `restore` makes an
// older revision the draft again (`content.revision.restore`) and opens the editor on it; what is
// live stays live. Rejected: restoring on a page of its own per revision, as the navigation does:
// the editor it leads to shows the restored text, and the revision it replaced is one row down.
import { redirect } from '@sveltejs/kit';
import { can, pickAny, isUuid, useCases, type RevisionSummary } from '@mycel/core';
import { actorLabel } from '#lib/server/content/content-admin.js';
import { act, loaded, text } from '#lib/server/admin/admin-actions.js';
import { actorNames } from '#lib/server/admin/admin.js';
import { itemPath } from '#lib/server/content/edit-path.js';
import { changeRows } from '#lib/server/content/revisions/changes.js';
import { refuse } from '#lib/server/http/refuse.js';
import { runtime } from '#lib/server/runtime.js';
import type { Actions, PageServerLoad } from './$types';

/** The older revision this one put back; null for a revision that came about another way. */
const restoredFrom = ({ provenance }: RevisionSummary): string | null =>
  provenance && 'restored' in provenance ? provenance.restored.revisionId : null;

export const load: PageServerLoad = async ({ parent, locals, params, url }) => {
  await parent();
  const principal = locals.principal!;
  const { invoker } = runtime();
  if (!isUuid(params.itemId)) refuse(404);
  const after = url.searchParams.get('after');
  const { item } = await loaded(
    invoker.run(useCases.getItem, principal, { itemId: params.itemId })
  );
  const names = await actorNames(principal, locals);
  const { revisions, next } = await loaded(
    invoker.run(useCases.listRevisions, principal, {
      itemId: item.id,
      ...(after && isUuid(after) ? { after } : {}),
    })
  );
  const from = url.searchParams.get('from') ?? '';
  const to = url.searchParams.get('to') ?? '';
  const read = async (revisionId: string) =>
    (await loaded(invoker.run(useCases.getItem, principal, { itemId: item.id, revisionId })))
      .revision;
  const compare = async () => {
    const [{ changes }, before, now] = await Promise.all([
      loaded(
        invoker.run(useCases.diffRevisions, principal, {
          itemId: item.id,
          fromRevisionId: from,
          toRevisionId: to,
        })
      ),
      read(from),
      read(to),
    ]);
    return {
      from: { id: from, at: before.createdAt },
      to: { id: to, at: now.createdAt },
      rows: changeRows(changes, before.document, now.document),
    };
  };
  const localesAt = (id: string, pointer: 'publishedRevisionId' | 'scheduledRevisionId') =>
    item.publication.filter((p) => p[pointer] === id).map((p) => p.locale);
  return {
    contentType: item.type,
    item: {
      id: item.id,
      title: pickAny(item.title, item.defaultLocale) ?? '',
      locales: item.locales,
      defaultLocale: item.defaultLocale,
      latest: item.latestRevisionId,
    },
    revisions: revisions.map((r) => ({
      id: r.id,
      at: r.createdAt,
      who: actorLabel(r.actor, names),
      live: localesAt(r.id, 'publishedRevisionId'),
      planned: localesAt(r.id, 'scheduledRevisionId'),
      restoredFrom: restoredFrom(r),
    })),
    next,
    compared: isUuid(from) && isUuid(to) ? await compare() : null,
    canWrite: can(principal, 'content:write'),
  };
};

export const actions: Actions = {
  restore: async (event) => {
    const { itemId } = event.params;
    if (!isUuid(itemId)) refuse(404);
    const result = await act(
      event,
      'restore',
      {
        conflict: 'admin.content.revisions.error.newer',
        invalid: 'admin.content.revisions.error.gone',
      },
      (principal, data) =>
        runtime().invoker.run(useCases.restoreItemRevision, principal, {
          itemId,
          revisionId: text(data, 'revisionId'),
          baseRevisionId: text(data, 'baseRevisionId'),
        })
    );
    if (!('revision' in result)) return result;
    redirect(303, itemPath(event.params.tenant, itemId, null, { done: 'versionRestored' }));
  },
};
