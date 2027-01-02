// The dry run of a section change says what an article loses, read from the real diff.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  anonymousPrincipal,
  buildRegistry,
  ContentDocument,
  diffDocuments,
  Invoker,
  systemPrincipal,
  useCases,
} from '@mycel/core';
import { MemoryUnitOfWork, TENANT } from '@mycel/core/testing';
import { accessChange, droppedSections, prepareListBulk } from './content-bulk.js';

const state = vi.hoisted(() => ({ invoker: null as unknown as Invoker }));
vi.mock('../runtime.js', () => ({ runtime: () => state }));

const [a, b, c] = [1, 2, 3].map((n) => `00000000-0000-4000-8000-00000000000${n}`) as [
  string,
  string,
  string,
];
const article = (sectionIds: string[]) =>
  ContentDocument.parse({
    type: 'article',
    title: { nl: 'Stuk' },
    defaultLocale: 'nl',
    locales: ['nl'],
    blocks: [],
    sectionIds,
  });

it.each([
  ['the others, when one of its own is chosen', [a, b, c], [c], [a, b]],
  ['all of them, when another one is chosen', [a, b], [c], [a, b]],
  ['all of them, when none is chosen', [a, b], [], [a, b]],
  ['nothing, when it had none', [], [a], []],
  ['nothing, when nothing changes', [a], [a], []],
])('names %s', (_, before, after, lost) => {
  const candidate = article(after);
  const changes = diffDocuments(article(before), candidate);
  expect(droppedSections({ candidate, changes })).toEqual(lost);
});

it('says who reads an article after the save, and where else it stays as it was', () => {
  const [open, closed] = (['public', 'members'] as const).map((level) => ({
    ...article([]),
    access: { level, teaser: 'lead' as const },
  })) as [ContentDocument, ContentDocument];
  const slot = (before: ContentDocument, candidate: ContentDocument) => ({
    preview: { candidate, changes: diffDocuments(before, candidate) },
    publication: [
      { locale: 'nl', publishedRevisionId: a },
      { locale: 'en', publishedRevisionId: a },
      { locale: 'de', publishedRevisionId: null },
    ],
  });
  const says = (before: ContentDocument, after: ContentDocument, locale: string) =>
    accessChange(slot(before, after), locale, null);
  expect(says(open, closed, 'nl')).toEqual({ to: 'closed', waits: false, elsewhere: ['en'] });
  expect(says(closed, open, 'en')).toEqual({ to: 'open', waits: false, elsewhere: ['nl'] });
  expect(says(open, open, 'nl')).toBeNull();
  // An empty save, while visitors still read the other version.
  expect(accessChange(slot(closed, closed), 'nl', open)).toMatchObject({
    to: 'closed',
    waits: true,
  });
  expect(accessChange(slot(open, open), 'nl', closed)).toMatchObject({ to: 'open', waits: true });
  expect(accessChange(slot(closed, closed), 'nl', closed)).toBeNull();
});

// A visitor reads the published revision, so a plan that looked at the latest one only called an
// open article unchanged.
describe('closing and opening from the list', () => {
  const SECRET = 'SENTINEL-BEHIND-THE-WALL';
  const admin = systemPrincipal(TENANT, 'test');
  const visitor = anonymousPrincipal(TENANT, ['content:read']);
  beforeEach(() => {
    state.invoker = new Invoker(buildRegistry(), new MemoryUnitOfWork());
  });

  async function published(locales: string[]) {
    const each = <T>(value: T) => Object.fromEntries(locales.map((l) => [l, value]));
    const text = { type: 'paragraph', content: [{ type: 'text', text: SECRET }] };
    const { item, revision } = await state.invoker.run(useCases.createItem, admin, {
      slug: 'stuk',
      document: {
        type: 'article',
        defaultLocale: 'nl',
        locales,
        title: each('Stuk'),
        lead: each('Intro'),
        blocks: [
          {
            id: 'een',
            type: 'rich-text',
            version: 1,
            props: { content: each({ type: 'doc', content: [text] }) },
          },
        ],
      } as never,
    });
    for (const locale of locales) await publish(item.id, revision.id, locale);
    return { id: item.id, revision };
  }
  const publish = (itemId: string, revisionId: string, locale: string) =>
    state.invoker.run(useCases.publishItem, admin, { itemId, revisionId, locale });
  async function bulk(operation: 'open' | 'close', locale: string, id: string) {
    const { item } = await state.invoker.run(useCases.getItem, admin, { itemId: id });
    const form = new FormData();
    form.set('selected', id);
    form.set('operation', operation);
    form.set('locale', locale);
    form.set(`base-${id}`, item.latestRevisionId);
    const plan = await prepareListBulk(admin, form, [item]);
    const { result } = await state.invoker.run(useCases.resumeBulk, admin, {
      planId: plan.id,
      version: 1,
      ordinal: 0,
    });
    const slot = plan.items[0]!;
    return {
      publish: slot.selection.operation.kind === 'save' && slot.selection.operation.publish,
      preview: slot.preview.status,
      result: result.status,
    };
  }
  const reads = async (locale: string) =>
    JSON.stringify(
      await state.invoker.run(useCases.getPublished, visitor, {
        slug: 'stuk',
        type: 'article',
        locale,
      })
    ).includes(SECRET);
  const done = { publish: true, preview: 'ready', result: 'changed' };
  const waiting = { publish: true, preview: 'awaiting_editor', result: 'awaiting_editor' };
  const nothing = { publish: false, preview: 'unchanged', result: 'unchanged' };

  it('waits for an editor in the second language, and is done once that one is published', async () => {
    const { id } = await published(['nl', 'en']);
    expect(await bulk('close', 'nl', id)).toEqual(done);
    expect([await reads('nl'), await reads('en')]).toEqual([false, true]);
    expect(await bulk('close', 'en', id)).toEqual(waiting);
    expect(await reads('en')).toBe(true);
    const { item } = await state.invoker.run(useCases.getItem, admin, { itemId: id });
    await publish(id, item.latestRevisionId, 'en');
    expect(await reads('en')).toBe(false);
    expect(await bulk('close', 'en', id)).toEqual(nothing);
    expect(await bulk('close', 'nl', id)).toEqual(nothing);
  });

  it('waits for an editor when a closed draft was never published, and when an open one was not', async () => {
    const { id, revision } = await published(['nl']);
    const save = (baseRevisionId: string, level: 'members' | 'public') =>
      state.invoker.run(useCases.updateItem, admin, {
        itemId: id,
        baseRevisionId,
        document: { ...revision.document, access: { level } } as never,
      });
    const closed = await save(revision.id, 'members');
    expect(await bulk('close', 'nl', id)).toEqual(waiting);
    expect(await reads('nl')).toBe(true);
    await publish(id, closed.revision.id, 'nl');
    await save(closed.revision.id, 'public');
    expect(await bulk('open', 'nl', id)).toEqual(waiting);
    expect(await reads('nl')).toBe(false);
  });
});
