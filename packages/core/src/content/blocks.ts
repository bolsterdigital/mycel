// The block envelope and the helpers every save, publish and projection runs (ADR 004, ADR 020
// rule 1). A block is `{ id, type, version, props }`: the id is a stable string, unique in the
// whole document, kept across edits and moves, so editors and agents address blocks by identity
// instead of array position. The stored schema requires the id; the input schema lets a caller
// omit it for a new block and the core assigns one (`assignBlockIds`).
//
// The types themselves are entries in `block-types.ts`; everything here is derived from those
// entries (schema, localised fields, projection, references), so adding a type touches one file.
// With containers the tree walk below starts descending into child block lists. Rejected: the
// block id as an array index (an insert renumbers everything after it, ADR 020 rejected
// alternatives), and a switch per helper (a new type that one helper forgets leaks a locale or
// misses a reference).

import { z } from 'zod';
import { Locale } from '../i18n/locale.js';
import { BLOCK_DEFINITIONS, type BlockDefinition, type LocalField } from './block-types.js';
import { CtaV1Props, CtaV2Props, CtaV3Props } from './blocks/cta-schema.js';
import { setsRowsWide } from './blocks/row.js';
import { PeopleGridV1Props } from './people/grid-block.js';
import type { RichTextDoc } from './rich-text.js';

export * from './block-types.js';

/** Total blocks per document, nested ones included (ADR 020 rule 1). */
export const MAX_BLOCKS = 200;

export const BlockId = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, 'content.block-id.invalid');

type Definitions = typeof BLOCK_DEFINITIONS;
export type BlockType = keyof Definitions;
export const BLOCK_TYPES = Object.keys(BLOCK_DEFINITIONS) as BlockType[];
/**
 * The types an editor or pattern may add to new content (ADR 025 rule 4). `hero` stays registered
 * so stored revisions keep parsing, editing and rendering, but the document header (title, lead,
 * hero image) is the only header new content gets. Rejected: dropping `hero` from the registry,
 * which would stop old revisions from parsing (ADR 004 rule 5).
 */
export const INSERTABLE_BLOCK_TYPES: readonly BlockType[] = BLOCK_TYPES.filter(
  (type) => type !== 'hero'
);

/**
 * The types this document can still take: `INSERTABLE_BLOCK_TYPES` without a second `paywall`,
 * since the marker teaser takes exactly one and an insert of another is refused. One place for
 * the rule, so a picker never offers what core refuses. A `row` is offered on a page in the frame
 * layout only: elsewhere its parts stand under each other, which a heading, a text and an image do
 * as well. Core accepts it everywhere, so a page that changes its layout keeps its rows. Rejected:
 * filtering in each front.
 */
export function insertableBlockTypes(doc: {
  blocks: readonly { type: string }[];
  presentation?: object | undefined;
}): readonly BlockType[] {
  const paywall = doc.blocks.some((b) => b.type === 'paywall');
  const wide = setsRowsWide(doc);
  return INSERTABLE_BLOCK_TYPES.filter(
    (type) => !(type === 'paywall' && paywall) && !(type === 'row' && !wide)
  );
}

/** The props of one type as stored (defaults applied) and as a caller may send them. */
export type BlockProps<K extends BlockType> = z.infer<Definitions[K]['props']>;
export type BlockPropsInput<K extends BlockType> = z.input<Definitions[K]['props']>;

export type StoredBlock = {
  [K in BlockType]: {
    id: string;
    name?: Record<string, string> | undefined;
    type: K;
    version: Definitions[K]['version'];
    props: BlockProps<K>;
  };
}[BlockType];
export type StoredBlockIn = {
  [K in BlockType]: {
    id: string;
    name?: Record<string, string> | undefined;
    type: K;
    version: Definitions[K]['version'];
    props: BlockPropsInput<K>;
  };
}[BlockType];
export type NewBlock = {
  [K in BlockType]: {
    id?: string | undefined;
    name?: Record<string, string> | undefined;
    type: K;
    version: Definitions[K]['version'];
    props: BlockProps<K>;
  };
}[BlockType];
export type NewBlockIn = {
  [K in BlockType]: {
    id?: string | undefined;
    name?: Record<string, string> | undefined;
    type: K;
    version: Definitions[K]['version'];
    props: BlockPropsInput<K>;
  };
}[BlockType];

/** A locale patch keeps empty strings so the operation can remove just that locale. */
export const BlockNamePatch = z.record(Locale, z.string().trim().max(120));

/** Empty name maps are absent; overwrite keeps the input/output schema representable. */
export function cleanBlockName(name: Record<string, string> | undefined) {
  const entries = Object.entries(name ?? {}).filter(([, value]) => value !== '');
  return entries.length ? Object.fromEntries(entries) : undefined;
}

/** The definition of a type, untyped, for the generic helpers below. */
function definition(type: BlockType): BlockDefinition<z.ZodTypeAny> {
  return BLOCK_DEFINITIONS[type] as BlockDefinition<z.ZodTypeAny>;
}

function blockSchema(id: z.ZodTypeAny): z.ZodTypeAny {
  const options = BLOCK_TYPES.map((type) =>
    z
      .object({
        id,
        name: BlockNamePatch.optional().overwrite(cleanBlockName),
        type: z.literal(type),
        version: z.literal(definition(type).version),
        props: definition(type).props,
      })
      .strict()
  );
  return z.discriminatedUnion('type', options as unknown as [z.ZodObject, ...z.ZodObject[]]);
}

// Validate each historical shape before converting it. Keep the current public
// schema exact for OpenAPI/MCP and new writes; repository reads apply this pure conversion
// before validating a revision. Rejected: a permissive version number or schema transform,
// which would hide future versions or make JSON Schema generation unrepresentable.
const FaqV1 = z
  .object({
    id: BlockId.optional(),
    name: BlockNamePatch.optional(),
    type: z.literal('faq'),
    version: z.literal(1),
    props: BLOCK_DEFINITIONS.faq.props.omit({ width: true }),
  })
  .strict();

const CtaV1 = z
  .object({
    id: BlockId.optional(),
    name: BlockNamePatch.optional(),
    type: z.literal('cta'),
    version: z.literal(1),
    props: CtaV1Props,
  })
  .strict();

const CtaV2 = CtaV1.extend({ version: z.literal(2), props: CtaV2Props });
const CtaV3 = CtaV1.extend({ version: z.literal(3), props: CtaV3Props });
const CtaHistory = z.discriminatedUnion('version', [CtaV1, CtaV2, CtaV3]);

const GalleryV1 = z
  .object({
    id: BlockId.optional(),
    name: BlockNamePatch.optional(),
    type: z.literal('gallery'),
    version: z.literal(1),
    props: BLOCK_DEFINITIONS.gallery.props.extend({
      variant: z.enum(['grid', 'row']).default('grid'),
    }),
  })
  .strict();

const PeopleGridV1 = z
  .object({
    id: BlockId.optional(),
    name: BlockNamePatch.optional(),
    type: z.literal('people-grid'),
    version: z.literal(1),
    props: PeopleGridV1Props,
  })
  .strict();

/** Upgrade historical blocks for revision and pattern reads without rewriting stored content. */
export function upgradeBlockVersions(document: unknown): unknown {
  if (!document || typeof document !== 'object' || !('blocks' in document)) return document;
  const input = document as { blocks: unknown };
  if (!Array.isArray(input.blocks)) return document;
  return {
    ...document,
    blocks: input.blocks.map((block: unknown) => {
      if (!block || typeof block !== 'object') return block;
      const value = block as { type?: unknown; version?: unknown };
      if (value.type === 'cta' && [1, 2, 3].includes(value.version as number)) {
        const old = CtaHistory.parse(block);
        const width = old.props.width === 'intermediate' ? 'wide' : old.props.width;
        return { ...old, version: 4, props: { ...old.props, width } };
      }
      if (value.type === 'faq' && value.version === 1) {
        const old = FaqV1.parse(block);
        return { ...old, version: 2, props: { ...old.props, width: 'content' } };
      }
      if (value.type === 'gallery' && value.version === 1) {
        const old = GalleryV1.parse(block);
        const variant = old.props.variant === 'row' ? 'carousel' : 'grid';
        return { ...old, version: 2, props: { ...old.props, variant } };
      }
      if (value.type === 'people-grid' && value.version === 1) {
        const old = PeopleGridV1.parse(block);
        const { columns: _, ...props } = old.props;
        return { ...old, version: 2, props };
      }
      return block;
    }),
  };
}

/**
 * A stored document in today's shape, for every read of one: its blocks (`upgradeBlockVersions`)
 * and an article's sections. Until 0132 a revision named at most one, as `sectionId`; it reads as
 * a list of one and its row stays as it was saved (ADR 004 rule 5, ADR 012 rule 1 as amended
 * 2026-12-28). Rejected: accepting `sectionId` in the schema, which OpenAPI and MCP would then
 * offer to a caller beside the list it may contradict.
 */
export function upgradeStoredDocument(stored: unknown): unknown {
  const document = upgradeBlockVersions(stored);
  if (!document || typeof document !== 'object' || !('sectionId' in document)) return document;
  const { sectionId, ...rest } = document;
  return { ...rest, sectionIds: sectionId === null ? [] : [sectionId] };
}

/** A stored block: the id is required. */
export const Block = blockSchema(BlockId) as z.ZodType<StoredBlock, StoredBlockIn>;
export type Block = StoredBlock;

/** A block as a caller sends it: a new block may omit its id. */
export const BlockInput = blockSchema(BlockId.optional()) as z.ZodType<NewBlock, NewBlockIn>;
export type BlockInput = NewBlock;

/** Every block of the tree, depth first. Flat for now: no #8a block has child blocks. */
export function allBlocks<B extends { type: string }>(blocks: readonly B[]): B[] {
  return [...blocks];
}

/**
 * Tree invariants that hold for input and stored blocks alike (ADR 020 rules 1 and 4): at most
 * MAX_BLOCKS blocks, no id twice, and no two `rich-text` blocks next to each other in one list.
 */
export function blockTreeIssues(
  blocks: readonly { id?: string | undefined; type: string }[]
): { path: (string | number)[]; message: string }[] {
  const issues: { path: (string | number)[]; message: string }[] = [];
  if (allBlocks(blocks).length > MAX_BLOCKS)
    issues.push({ path: [], message: 'content.blocks.too-many' });
  const seen = new Set<string>();
  blocks.forEach((b, i) => {
    if (b.id !== undefined) {
      if (seen.has(b.id)) issues.push({ path: [i, 'id'], message: 'content.block-id.duplicate' });
      seen.add(b.id);
    }
    if (b.type === 'rich-text' && blocks[i - 1]?.type === 'rich-text')
      issues.push({ path: [i], message: 'content.blocks.adjacent-rich-text' });
  });
  return issues;
}

/** Give every block without an id a new one; existing ids are kept as they are. */
export function assignBlockIds(blocks: readonly BlockInput[], next: () => string): Block[] {
  return blocks.map((b) => ({ ...b, id: b.id ?? next() }) as Block);
}

/** The localised fields of one block, with their path inside the block and whether they are required. */
export function blockLocalized(block: BlockInput): LocalField[] {
  return definition(block.type)
    .localized(block.props)
    .map((f) => ({ ...f, path: ['props', ...f.path] }));
}

/**
 * The block as one locale sees it: every localised field, nested ones included, reduced to that
 * locale's value. Driven by `blockLocalized`, so projection and readiness see the same fields.
 */
export function projectBlock(block: Block, locale: string): Block {
  const { name: _editorialName, ...publicBlock } = block;
  let out: unknown = publicBlock;
  for (const f of blockLocalized(block)) out = setIn(out, f.path, only(f.value, locale));
  return out as Block;
}

function only<T>(value: Partial<Record<string, T>>, locale: string): Record<string, T> {
  const v = value[locale];
  return v === undefined ? {} : { [locale]: v };
}

/** A copy of `target` with `value` at `path`; every object or array on the path is copied. */
function setIn(target: unknown, path: readonly (string | number)[], value: unknown): unknown {
  const [key, ...rest] = path;
  if (key === undefined) return value;
  const next = setIn((target as Record<string | number, unknown>)[key], rest, value);
  if (Array.isArray(target)) {
    const copy = [...target];
    copy[key as number] = next;
    return copy;
  }
  return { ...(target as object), [key]: next };
}

/** What a reference points at (ADR 020 rule 7); the `type` column of `content_block_refs`. */
export const REFERENCE_TYPES = [
  'form',
  'item',
  'author',
  'section',
  'media',
  'person',
  'person_group',
  'campaign',
  'video',
  'podcast',
  'episode_audio',
] as const;
export type ReferenceType = (typeof REFERENCE_TYPES)[number];

/** One reference a block makes: the row `content_block_refs` holds for it. */
export interface BlockReference {
  blockId: string;
  type: ReferenceType;
  refId: string;
}

/**
 * Every tenant reference of the blocks, one per block and target: forms (ADR 004 rule 6), linked
 * content items (rich text, card actions) and media (`image`, a hero's image). A block that
 * links the same item twice yields one row.
 */
export function blockReferenceRows(blocks: readonly Block[]): BlockReference[] {
  const rows = new Map<string, BlockReference>();
  for (const b of allBlocks(blocks))
    for (const { type, refId } of definition(b.type).references(b.props))
      rows.set(`${b.id} ${type} ${refId}`, { blockId: b.id, type, refId });
  return [...rows.values()];
}

/** Tenant references the blocks make, as sets per kind: what a save checks exists. */
export function blockReferences(blocks: readonly BlockInput[]): {
  forms: string[];
  people: string[];
  personGroups: string[];
  items: string[];
  /** Media in an image slot. */
  media: string[];
  /** Media in a document slot: one rule per slot, so the same id in both is checked twice. */
  documents: string[];
  /** Media in a sound slot, with its own rule too. */
  audio: string[];
  /** Campaigns a card shows (ADR 033 rule 4). */
  campaigns: string[];
  videos: string[];
  /** Sections an overview filters on. */
  sections: string[];
  podcasts: string[];
} {
  // Input blocks may lack an id; the sets do not need one.
  const refs = allBlocks(blocks.map((b) => ({ ...b, id: b.id ?? '-' }) as Block)).flatMap((b) =>
    definition(b.type).references(b.props)
  );
  const of = (keep: (r: (typeof refs)[number]) => boolean) => [
    ...new Set(refs.filter(keep).map((r) => r.refId)),
  ];
  return {
    forms: of((r) => r.type === 'form'),
    people: of((r) => r.type === 'person'),
    personGroups: of((r) => r.type === 'person_group'),
    items: of((r) => r.type === 'item'),
    media: of((r) => r.type === 'media' && !r.document && !r.audio),
    documents: of((r) => r.type === 'media' && !!r.document),
    audio: of((r) => r.type === 'media' && !!r.audio),
    campaigns: of((r) => r.type === 'campaign'),
    videos: of((r) => r.type === 'video'),
    sections: of((r) => r.type === 'section'),
    podcasts: of((r) => r.type === 'podcast'),
  };
}

/** The outcome of normalising one block list (ADR 020 rule 4). */
export interface Normalized {
  blocks: Block[];
  /** Each id that disappeared into the block before it. */
  merged: { from: string; into: string }[];
}

/**
 * Merges every run of adjacent `rich-text` blocks into its first block: per locale the
 * ProseMirror `content` arrays are concatenated in order, so marks, attributes and headings
 * survive unchanged. Two blocks that do not have the same set of locales cannot be merged without
 * one of them losing a translation or gaining an empty one, so that fails closed
 * (`content.blocks.merge-ambiguous`) instead of guessing. Rejected: merging into the union of
 * locales, which would publish half a translation.
 */
export function normalizeBlocks(blocks: readonly Block[]): Normalized {
  const out: Block[] = [];
  const merged: { from: string; into: string }[] = [];
  for (const block of blocks) {
    const previous = out.at(-1);
    if (block.type !== 'rich-text' || previous?.type !== 'rich-text') {
      out.push(block);
      continue;
    }
    const name = { ...previous.name, ...block.name };
    for (const locale of Object.keys(previous.name ?? {}))
      if (block.name?.[locale] && block.name[locale] !== previous.name?.[locale])
        throw new BlockOperationError('blockId', 'content.blocks.merge-ambiguous', {
          id: previous.id,
        });
    const a = previous.props.content;
    const b = block.props.content;
    const locales = Object.keys(a).sort();
    if (locales.join() !== Object.keys(b).sort().join())
      throw new BlockOperationError('blockId', 'content.blocks.merge-ambiguous', {
        id: previous.id,
      });
    const content: Record<string, RichTextDoc> = {};
    for (const l of locales)
      content[l] = { type: 'doc', content: [...a[l]!.content, ...b[l]!.content] };
    out[out.length - 1] = { ...previous, name: cleanBlockName(name), props: { content } };
    merged.push({ from: block.id, into: previous.id });
  }
  return { blocks: out, merged };
}

/** A block operation that cannot apply to this tree; the use case turns it into `invalid_input`. */
export class BlockOperationError extends Error {
  constructor(
    /** The input field the problem is about (`blockId`, `before`, `at.en`, ...). */
    readonly path: string,
    readonly issue: string,
    /** What the issue is about (`Issue.params`), such as the block id. */
    readonly params?: Record<string, string>
  ) {
    super(issue);
  }
}
