// Putting an older revision back (`content.revision.restore`): the draft changes and nothing else
// does. The history keeps what was replaced, the site keeps what it showed, a plan keeps its pin.

import { beforeEach, describe, expect, it } from 'vitest';
import { Invoker } from '../../invoke.js';
import { systemPrincipal } from '../../principal.js';
import { FakeClock, MemoryUnitOfWork, TENANT, principal, probeForm } from '../../testing/index.js';
import { buildRegistry, useCases } from '../../use-cases.js';

const FORM = '01900000-0000-7000-8000-00000000f000';
const signup = {
  id: 'form',
  type: 'signup-form' as const,
  version: 1 as const,
  props: { formId: FORM },
};
const doc = (title: string, { locales = ['nl'], en = '', blocks = [] as unknown[] } = {}) =>
  ({
    type: 'page',
    defaultLocale: 'nl',
    locales,
    title: { nl: title, ...(en ? { en } : {}) },
    blocks,
  }) as never;

describe('content.revision.restore', () => {
  let uow: MemoryUnitOfWork;
  let invoker: Invoker;
  const admin = systemPrincipal(TENANT, 'test');

  beforeEach(() => {
    uow = new MemoryUnitOfWork({ clock: new FakeClock() });
    invoker = new Invoker(buildRegistry(), uow);
  });

  /** An item whose first revision says `first` and whose latest says `second`. */
  const twice = async (first: never, second: never) => {
    const { item, revision } = await invoker.run(useCases.createItem, admin, {
      slug: 'stuk',
      document: first,
    });
    const next = await invoker.run(useCases.updateItem, admin, {
      itemId: item.id,
      baseRevisionId: revision.id,
      document: second,
    });
    return { itemId: item.id, old: revision, latest: next.revision };
  };
  const restore = (itemId: string, revisionId: string, baseRevisionId: string, by = admin) =>
    invoker.run(useCases.restoreItemRevision, by, { itemId, revisionId, baseRevisionId });
  const revisions = async (itemId: string) =>
    (await invoker.run(useCases.listRevisions, admin, { itemId })).revisions;

  it('makes the old document the draft, says so, and keeps what it replaced', async () => {
    const { itemId, old, latest } = await twice(doc('Oud'), doc('Nieuw'));
    const { item, revision } = await restore(itemId, old.id, latest.id);
    expect(revision.document).toEqual(old.document);
    expect(revision.provenance).toEqual({ restored: { revisionId: old.id } });
    expect(item).toMatchObject({ title: { nl: 'Oud' }, latestRevisionId: revision.id });
    expect((await revisions(itemId)).map((r) => r.id)).toEqual([revision.id, latest.id, old.id]);
  });

  it('moves neither the live revision nor the planned one', async () => {
    const { itemId, old, latest } = await twice(
      doc('Oud', { locales: ['nl', 'en'], en: 'Old' }),
      doc('Nieuw', { locales: ['nl', 'en'], en: 'New' })
    );
    const target = { itemId, revisionId: latest.id };
    await invoker.run(useCases.publishItem, admin, { ...target, locale: 'nl' });
    await invoker.run(useCases.scheduleItem, admin, {
      ...target,
      locale: 'en',
      at: '2099-01-01T09:00:00Z',
    });
    const { item } = await restore(itemId, old.id, latest.id);
    expect(item.publication).toMatchObject([
      { locale: 'nl', publishedRevisionId: latest.id, hasUnpublishedChanges: true },
      { locale: 'en', scheduledRevisionId: latest.id },
    ]);
  });

  it('keeps a language the old revision did not have yet, also when it is live', async () => {
    const { itemId, old, latest } = await twice(
      doc('Oud'),
      doc('Nieuw', { locales: ['nl', 'en'], en: 'New' })
    );
    await invoker.run(useCases.publishItem, admin, {
      itemId,
      revisionId: latest.id,
      locale: 'en',
    });
    const { item, revision } = await restore(itemId, old.id, latest.id);
    expect(revision.document).toMatchObject({ locales: ['nl', 'en'], title: { nl: 'Oud' } });
    expect(item.publication.find((p) => p.locale === 'en')?.publishedRevisionId).toBe(latest.id);
  });

  it('writes nothing the second time, and refuses a base that is no longer the latest', async () => {
    const { itemId, old, latest } = await twice(doc('Oud'), doc('Nieuw'));
    const first = await restore(itemId, old.id, latest.id);
    expect((await restore(itemId, old.id, latest.id)).revision.id).toBe(first.revision.id);
    await expect(restore(itemId, latest.id, latest.id)).rejects.toMatchObject({
      code: 'conflict',
      issues: [{ message: 'content.revision.conflict' }],
    });
    expect(await revisions(itemId)).toHaveLength(3);
  });

  it('refuses a revision that uses something that is gone, and writes nothing', async () => {
    uow.store.for(TENANT).forms.set(FORM, probeForm(FORM));
    const { itemId, old, latest } = await twice(doc('Oud', { blocks: [signup] }), doc('Nieuw'));
    uow.store.for(TENANT).forms.delete(FORM);
    await expect(restore(itemId, old.id, latest.id)).rejects.toMatchObject({
      code: 'invalid_input',
      issues: [{ message: 'content.reference.form-unknown' }],
    });
    expect(await revisions(itemId)).toHaveLength(2);
  });

  it('needs content:write and a revision of this item', async () => {
    const { itemId, old, latest } = await twice(doc('Oud'), doc('Nieuw'));
    const reader = principal({ capabilities: ['content:read'] });
    await expect(restore(itemId, old.id, latest.id, reader)).rejects.toMatchObject({
      code: 'forbidden',
    });
    const other = await invoker.run(useCases.createItem, admin, {
      slug: 'ander',
      document: doc('Ander'),
    });
    await expect(restore(itemId, other.revision.id, latest.id)).rejects.toMatchObject({
      code: 'not_found',
    });
  });
});
