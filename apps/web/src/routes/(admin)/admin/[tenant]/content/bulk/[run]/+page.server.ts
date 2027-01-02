// A durable run is a bookmarkable report. GET never advances work; every confirmed POST
// executes one registry ordinal, so a lost response can safely resume from the stored report.
import { redirect } from '@sveltejs/kit';
import { can, ContentType, pickAny, useCases } from '@mycel/core';
import { act, loaded, orNull } from '#lib/server/admin/admin-actions.js';
import { listPath, listViewFrom } from '#lib/server/content/content-list.js';
import { accessChange, droppedSections, nextBulkSlot } from '#lib/server/content/content-bulk.js';
import { runtime } from '#lib/server/runtime.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ parent, params, locals, url }) => {
  await parent();
  const { invoker } = runtime();
  const principal = locals.principal!;
  const plan = await loaded(invoker.run(useCases.getBulk, principal, { planId: params.run }));
  const report = await loaded(invoker.run(useCases.checkBulk, principal, { planId: params.run }));
  // What the article had and the chosen section replaces, read off the frozen changes: the dry run
  // says which sections it loses, also after the article itself has moved on.
  const dropped = plan.items.map(({ preview }) => droppedSections(preview));
  const sectionIds = [
    ...new Set(
      plan.items.flatMap((slot, i) => {
        const doc = slot.preview.candidate;
        return doc?.type === 'article' ? [...doc.sectionIds, ...dropped[i]!] : [];
      })
    ),
  ];
  const sections = Object.fromEntries(
    await Promise.all(
      sectionIds.map(async (sectionId) => {
        const section = await orNull(invoker.run(useCases.getSection, principal, { sectionId }));
        return [
          sectionId,
          section ? (pickAny(section.title, plan.locale) ?? section.slug) : sectionId,
        ];
      })
    )
  );
  // A plan that waits for an editor leaves the published revision as it is, so the row says who
  // reads that one. Only those rows are read; a revision never changes, so neither does the report.
  const published = await Promise.all(
    plan.items.map(async ({ selection, preview, publication }) => {
      const revisionId = publication.find((p) => p.locale === plan.locale)?.publishedRevisionId;
      const { itemId, operation } = selection;
      if (operation.kind !== 'save' || !operation.publish) return null;
      if (preview.status !== 'awaiting_editor' || !revisionId) return null;
      const read = await orNull(invoker.run(useCases.getItem, principal, { itemId, revisionId }));
      return read?.revision.document ?? null;
    })
  );
  const type = ContentType.safeParse(url.searchParams.get('type')).data ?? 'page';
  return {
    sections,
    dropped,
    access: plan.items.map((slot, i) => accessChange(slot, plan.locale, published[i]!)),
    step: `${url.pathname}?${url.searchParams}&/step`,
    back: listPath(params.tenant, type, listViewFrom(url.searchParams, type)),
    plan,
    report,
    canAct: can(principal, 'content:publish') || can(principal, 'content:write'),
    next: nextBulkSlot(report.items, report.undoRequested ? 'undo' : 'apply'),
  };
};

export const actions: Actions = {
  step: async (event) => {
    const result = await act(
      event,
      'step',
      {
        conflict: 'admin.content.bulk.changed',
        invalid: 'admin.content.bulk.invalid',
      },
      async (principal, form) => {
        const { invoker } = runtime();
        const input = {
          planId: event.params.run,
          version: Number(form.get('version')) as 1,
          ordinal: Number(form.get('ordinal')),
        };
        return invoker.run(
          form.get('phase') === 'undo' ? useCases.withdrawBulk : useCases.resumeBulk,
          principal,
          input
        );
      }
    );
    if ('status' in result) return result;
    const query = new URLSearchParams(
      [...event.url.searchParams].filter(([key]) => !key.startsWith('/'))
    );
    redirect(303, `${event.url.pathname}?${query}`);
  },
};
