// The dry run of a section change says what an article loses (MY-430), read from the real diff.
import { expect, it } from 'vitest';
import { ContentDocument, diffDocuments } from '@mycel/core';
import { droppedSections } from './content-bulk.js';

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
