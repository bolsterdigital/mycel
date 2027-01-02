// The list freezes explicit visible rows, never a query to execute later. Each POST advances
// one registry slot; rejected: a web execution loop that loses durable progress on disconnect.
import {
  articleReadBy,
  useCases,
  UseCaseError,
  type ContentDocument,
  type Principal,
} from '@mycel/core';
import type { z } from 'zod';
import { runtime } from '../runtime.js';

export function selectedRows(
  form: FormData,
  visible: readonly { id: string; latestRevisionId: string }[]
) {
  const ids = form.has('all')
    ? form.getAll('visible').map(String)
    : form.getAll('selected').map(String);
  if (
    !ids.length ||
    ids.length > 100 ||
    new Set(ids).size !== ids.length ||
    ids.some((id) => !visible.some((i) => i.id === id))
  )
    throw new UseCaseError('invalid_input', 'Invalid selection');
  return visible.filter((i) => ids.includes(i.id));
}

export async function prepareListBulk(
  principal: Principal,
  form: FormData,
  visible: readonly { id: string; latestRevisionId: string }[]
) {
  const selected = selectedRows(form, visible);
  const kind = String(form.get('operation'));
  if (!['publish', 'unpublish', 'section', 'open', 'close'].includes(kind))
    throw new UseCaseError('invalid_input', 'Invalid operation');
  const { invoker } = runtime();
  const locale = String(form.get('locale'));
  const reading = kind === 'open' || kind === 'close';
  const newArticles = reading
    ? (await invoker.run(useCases.getPaywall, principal, {})).value.newArticles
    : null;
  const items: z.infer<typeof useCases.createBulk.output>['items'][number]['selection'][] = [];
  for (const row of selected) {
    const baseRevisionId = String(form.get(`base-${row.id}`));
    if (kind === 'section' || reading) {
      const { item, revision } = await invoker.run(useCases.getItem, principal, {
        itemId: row.id,
        revisionId: baseRevisionId,
      });
      if (revision.document.type !== 'article')
        throw new UseCaseError('invalid_input', 'Articles only');
      if (reading) {
        const document = articleReadBy(
          revision.document,
          kind === 'open' ? 'open' : 'closed',
          newArticles
        );
        // A visitor reads the published revision, not the latest one: that decides whether there is
        // anything to publish, also when the latest document is as asked already (closed in another
        // language, or saved and never published). The plan waits for an editor when there are
        // unpublished changes. A draft stays one. Rejected: publishing whatever is live, because an
        // article that is really closed would then say it is published again.
        const live = item.publication.find((p) => p.locale === locale)?.publishedRevisionId;
        const published =
          live && live !== revision.id
            ? (
                await invoker.run(useCases.getItem, principal, {
                  itemId: row.id,
                  revisionId: live,
                })
              ).revision
            : revision;
        items.push({
          itemId: row.id,
          baseRevisionId,
          operation: {
            kind: 'save',
            publish: !!live && isOpen(published.document) !== isOpen(document),
            document,
          },
        });
        continue;
      }
      items.push({
        itemId: row.id,
        baseRevisionId,
        operation: {
          kind: 'save',
          publish: false,
          // The chosen section replaces the whole list, so the result is the same for every row.
          document: {
            ...revision.document,
            sectionIds: [form.get('section')].filter(Boolean).map(String),
          },
        },
      });
    } else {
      items.push({
        itemId: row.id,
        baseRevisionId,
        operation:
          kind === 'publish' ? { kind, revisionId: baseRevisionId } : { kind: 'unpublish' },
      });
    }
  }
  return invoker.run(useCases.createBulk, principal, { locale, items });
}

const isOpen = (document: ContentDocument) => document.access.level === 'public';

/** The sections an article loses by a save, in their order, from the changes its plan froze. */
export function droppedSections(preview: {
  candidate: ContentDocument | null;
  changes: readonly { path: string; before?: unknown }[];
}): string[] {
  const { candidate, changes } = preview;
  if (candidate?.type !== 'article') return [];
  return changes
    .filter((c) => /^sectionIds\[\d+\]$/.test(c.path))
    .flatMap(({ before }) => (typeof before === 'string' ? [before] : []))
    .filter((id) => !candidate.sectionIds.includes(id));
}

/**
 * Who reads the article after a save that changes it, from the changes its plan froze, and where
 * else it is published: a plan publishes one locale, and the others keep their readers till then.
 * `published` is what visitors read in the plan's locale while the plan waits for an editor. When
 * that differs, the plan alone changes nothing for them (`waits`), even if the save is empty.
 */
export function accessChange(
  slot: {
    preview: { candidate: ContentDocument | null; changes: readonly { path: string }[] };
    publication: readonly { locale: string; publishedRevisionId: string | null }[];
  },
  locale: string,
  published: ContentDocument | null
): { to: 'open' | 'closed'; waits: boolean; elsewhere: string[] } | null {
  const { candidate, changes } = slot.preview;
  if (!candidate) return null;
  const waits = !!published && isOpen(published) !== isOpen(candidate);
  if (!waits && !changes.some((c) => /^access(\.|$)/.test(c.path))) return null;
  return {
    to: isOpen(candidate) ? 'open' : 'closed',
    waits,
    elsewhere: slot.publication
      .filter((p) => p.publishedRevisionId && p.locale !== locale)
      .map((p) => p.locale),
  };
}

/** Only pending or explicitly retryable effects need a request. Success is never repeated. */
export function nextBulkSlot(
  items: readonly { apply: { retryable: boolean } | null; undo: { retryable: boolean } | null }[],
  phase: 'apply' | 'undo'
): number | null {
  const pending = items.findIndex((item) => !item[phase]);
  const ordinal = pending >= 0 ? pending : items.findIndex((item) => item[phase]?.retryable);
  return ordinal < 0 ? null : ordinal;
}
