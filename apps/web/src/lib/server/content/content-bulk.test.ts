// The dry run of a section change says what an article loses, read from the real diff.
import { expect, it } from 'vitest';
import { ContentDocument, diffDocuments } from '@mycel/core';
import { accessChange, droppedSections } from './content-bulk.js';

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
  expect(accessChange(slot(open, closed), 'nl')).toEqual({ to: 'closed', elsewhere: ['en'] });
  expect(accessChange(slot(closed, open), 'en')).toEqual({ to: 'open', elsewhere: ['nl'] });
  expect(accessChange(slot(open, open), 'nl')).toBeNull();
});
