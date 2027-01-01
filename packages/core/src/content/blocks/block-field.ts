// How the admin edits each prop of a block type (brief content-editor § B), apart from the
// registry in block-types.ts so that file stays within its size ceiling. The admin's no-JavaScript
// forms (`apps/web/src/lib/editor/block-form.ts`, `BlockFields.svelte`) and the generated block
// reference read these; core only declares them.

/**
 * How the admin edits one prop (brief content-editor § B): the no-JavaScript block forms are
 * generated from these, so no block gets a hand-built form. The label is the catalog key
 * `admin.block.field.<key>`. `optional` says what an empty field stores: `omit` leaves the key
 * out, `null` stores null. An optional `group` gets an explicit "present" choice, because absent
 * and empty can mean different things (a credit override of nothing versus the asset's credit).
 * A `caption` is a localised text where an absent locale inherits the asset's caption and an
 * empty one hides it. A new form selects a `choice` on `initial` when the schema's default is not
 * the first option, and ticks a `boolean` with it when the default is on; an `optional` choice may
 * be absent from stored props and reads as that same value. `blocks.conformance.test.ts` requires
 * one entry for every key of every props schema, nested ones included.
 */
export type BlockField = (
  | {
      key: string;
      kind: 'text';
      localized: boolean;
      multiline?: boolean;
      optional?: 'omit' | 'null';
    }
  /** A structural value written by the domain and kept from the stored props in a form save. */
  | { key: string; kind: 'computed' }
  | { key: string; kind: 'caption' }
  | { key: string; kind: 'rich-text' }
  | { key: string; kind: 'media'; accept?: 'document' | 'audio' }
  | {
      key: string;
      kind: 'reference';
      to:
        'form' | 'item' | 'person' | 'person_group' | 'campaign' | 'section' | 'video' | 'podcast';
      optional?: 'null' | 'omit';
    }
  | { key: string; kind: 'choice'; options: readonly string[]; initial?: string; optional?: 'omit' }
  | { key: string; kind: 'boolean'; initial?: true; optional?: 'omit' }
  | { key: string; kind: 'date' }
  | { key: string; kind: 'actions'; min: number; max: number }
  | { key: string; kind: 'group'; optional?: 'omit' | 'null'; fields: readonly BlockField[] }
  | { key: string; kind: 'list'; min: number; max: number; fields: readonly BlockField[] }
  // The chart block (MY-324): its table pasted as text per locale, a colour slot per series, and
  // a row, a series or a count picked from the stored table.
  | { key: string; kind: 'chart-table' }
  | { key: string; kind: 'chart-colours'; optional: 'omit' }
  | { key: string; kind: 'chart-pick'; of: 'row' | 'series' | 'count'; optional?: 'omit' }
) & {
  /** Shown only while the block's top-level choice `key` holds one of `is` (a chart's type). */
  when?: { key: string; is: readonly string[] };
};
