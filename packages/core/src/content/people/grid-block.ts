// A grid stores references, never a copy of a person's profile. The two sources share one
// schema so native forms can preserve a selection while the editor switches to a group.
// What the editor shows decides the form: small portraits beside each other, or a row per person
// once the bio is there, because bios under small portraits leave columns of unequal height.
// Until version 2 the editor chose two, three or four columns. Rejected: keeping that
// choice, which made a portrait as large as an article's image or squeezed it on a narrow page;
// the grid now takes as many as fit.
import { z } from 'zod';
import { exampleId } from '../../util/ids.js';
import type { BlockDefinition } from '../block-types.js';

const SHARED = {
  source: z.enum(['selection', 'group']).default('selection'),
  groupId: z.string().guid().nullable().default(null),
  people: z
    .array(z.object({ personId: z.string().guid() }).strict())
    .max(100)
    .default([]),
  showRole: z.boolean().default(true),
  showContact: z.boolean().default(false),
};
const groupChosen = (p: { source: string; groupId: string | null }) =>
  p.source !== 'group' || p.groupId !== null;
const eachOnce = (p: { people: { personId: string }[] }) =>
  new Set(p.people.map((v) => v.personId)).size === p.people.length;

export const PeopleGridProps = z
  .object({ ...SHARED, showBio: z.boolean().default(false) })
  .strict()
  .refine(groupChosen, 'content.people-grid.group-required')
  .refine(eachOnce, 'content.authors.duplicate');

/** Version 1 as it was stored: a column count, and a bio unless the editor left it out. */
export const PeopleGridV1Props = z
  .object({
    ...SHARED,
    showBio: z.boolean().default(true),
    columns: z.enum(['2', '3', '4']).default('3'),
  })
  .strict()
  .refine(groupChosen, 'content.people-grid.group-required')
  .refine(eachOnce, 'content.authors.duplicate');

export const PEOPLE_GRID_IDS = { person: exampleId(0xa001), group: exampleId(0xa002) };
export const peopleGridDefinition: BlockDefinition<typeof PeopleGridProps, 2> = {
  version: 2,
  props: PeopleGridProps,
  fields: [
    { key: 'source', kind: 'choice', options: ['selection', 'group'] },
    { key: 'groupId', kind: 'reference', to: 'person_group', optional: 'null' },
    {
      key: 'people',
      kind: 'list',
      min: 0,
      max: 100,
      fields: [{ key: 'personId', kind: 'reference', to: 'person' }],
    },
    { key: 'showRole', kind: 'boolean', initial: true },
    { key: 'showBio', kind: 'boolean' },
    { key: 'showContact', kind: 'boolean' },
  ],
  variants: { source: ['selection', 'group'] },
  localized: () => [],
  references: (p) => [
    ...(p.groupId ? [{ type: 'person_group' as const, refId: p.groupId }] : []),
    ...p.people.map(({ personId }) => ({ type: 'person' as const, refId: personId })),
  ],
  examples: [
    {
      name: 'people-grid-selection',
      props: {
        people: [{ personId: PEOPLE_GRID_IDS.person }],
        showBio: true,
        showContact: true,
      },
    },
    {
      name: 'people-grid-group',
      props: { source: 'group', groupId: PEOPLE_GRID_IDS.group },
    },
    {
      name: 'people-grid-compact',
      props: { people: [{ personId: PEOPLE_GRID_IDS.person }], showRole: false },
    },
  ],
};
