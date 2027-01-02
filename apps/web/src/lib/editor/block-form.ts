// A block's props as a flat native form and back (brief content-editor § B, ADR 020 rule 5),
// driven by the field descriptions in the registry (`BLOCK_DEFINITIONS[type].fields`), so no
// block has a hand-built form. Names are `p.<path>` with the locale last (`p.title.nl`,
// `p.entries.0.answer.en`). The round trip is lossless: for every registry example,
// `propsFromForm(fields, formValues(fields, props, locales), base)` is the stored props again,
// with and without the base (block-form.test.ts).
//
// Editing one locale leaves the others alone: a locale the form does not carry keeps what the
// base had, and only the locales asked for are rendered (the edit screen asks for one, #66 PR 4).
// A list row whose shown locale is emptied stays while another locale still has text in it. Rich text that is unchanged in
// the textarea keeps its stored JSON exactly, so opening and saving a form never rewrites a
// document into its canonical form. Validation stays core's: this builds the props as typed and
// the block schema decides (`content.block.update`, `content.block.insert`). Rejected: a Zod
// walk that derives the form from the schema (unions and refinements make it guesswork, see
// block-types.ts) and per-type Svelte forms (a new type would need a form before it is editable).

import {
  CHART_TYPES,
  RichTextDoc,
  defaultSlot,
  isBlankDoc,
  type BlockField,
  type ChartTableProps,
  type ChartType,
} from '@mycel/core';
import { imageAltProps } from '../admin/hero-alt/hero-alt.js';
import { fromTiptap } from './article-document.js';
import {
  defineTable,
  otherLocalesIn,
  readTable,
  tableText,
  translateTable,
  withoutLocale,
  type ChartTableError,
} from './chart-table.js';
import { fromMarkdown, toMarkdown, type MarkdownError } from './markdown.js';

export type FormValues = Record<string, string>;
type Props = Record<string, unknown>;
type Localized = Record<string, unknown>;

/** What the form posted: values by name, and every name, for the emptiness of a list row. */
export interface Posted {
  get(name: string): string | null;
  names(): string[];
}

export const posted = (data: FormData): Posted => ({
  get: (name) => {
    const v = data.get(name);
    return typeof v === 'string' ? v : null;
  },
  names: () => [...new Set(data.keys())],
});

/**
 * A field the form could not read, by field name: rich text that is no Markdown (with its line),
 * or a chart table whose translation changed its shape or numbers (with what to say).
 */
export type FieldError = { name: string } & (
  (MarkdownError & { values?: undefined }) | (ChartTableError & { line?: undefined })
);

const join = (prefix: string, key: string | number) => `${prefix}.${key}`;
/** The hidden field of a list row that names the stored row it shows. */
const FROM = 'from';
const isEmpty = (v: string | null | undefined) => v === null || v === undefined || v.trim() === '';
const asRecord = (v: unknown): Localized =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Localized) : {};

/**
 * The image field of a group, when it has one: choosing the image is then what puts the group in
 * the block. Rejected: a "Use image" checkbox beside the picker, which dropped a chosen image
 * without a word when it was left unticked.
 */
export const mediaKeyOf = (group: Extract<BlockField, { kind: 'group' }>): string | undefined =>
  group.fields.find((f) => f.kind === 'media')?.key;

/** How a list gets its next row: an empty one to type in, a button, or a choice from a library. */
type NewRows = 'spare' | 'button' | 'chosen';

/**
 * Extra empty rows a list offers: up to its minimum, else one for adding an entry. Without the
 * minimum a new block of cards offers one row where its schema asks two, and cannot be saved. A
 * list whose rows are chosen offers none, also under its minimum: a photo without a photo is
 * nothing to fill in, and the save says how many it takes.
 */
const spareRows = (
  field: Extract<BlockField, { kind: 'list' }>,
  rows: number,
  how: NewRows = 'spare'
) =>
  how === 'chosen' ? 0 : Math.max(field.min - rows, rows < field.max && how === 'spare' ? 1 : 0);

/** How the form offers new rows of a top-level list; one named in neither ends in a spare row. */
export interface FormOptions {
  /** These have an add button. */
  addButton?: readonly string[];
  /** The rows of these are chosen elsewhere, as a gallery's photos are from the library. */
  chosen?: readonly string[];
}

// --- props to form ------------------------------------------------------------------------------

function fieldValues(
  out: FormValues,
  field: BlockField,
  value: unknown,
  name: string,
  locales: readonly string[],
  how?: NewRows
): void {
  switch (field.kind) {
    case 'computed':
      return;
    case 'chart-table':
      for (const l of locales)
        out[join(name, l)] = tableText(value as ChartTableProps | undefined, l);
      return;
    case 'chart-colours':
      // Only what is stored: the form offers a choice per series of the table it shows, and a
      // series without a stored slot shows its default (BlockFields).
      if (Array.isArray(value)) value.forEach((slot, i) => (out[join(name, i)] = String(slot)));
      return;
    case 'chart-pick':
      // Nothing for an unset pick: its choices come from the saved table, and an empty form has none.
      if (typeof value === 'number') out[name] = String(value);
      return;
    case 'text':
      if (field.localized)
        for (const l of locales) out[join(name, l)] = String(asRecord(value)[l] ?? '');
      else out[name] = typeof value === 'string' ? value : '';
      return;
    case 'caption':
      for (const l of locales) {
        const v = asRecord(value)[l];
        out[join(join(name, l), 'mode')] = v === undefined ? 'inherit' : v === '' ? 'hide' : 'own';
        out[join(name, l)] = typeof v === 'string' ? v : '';
      }
      return;
    case 'rich-text':
      for (const l of locales) {
        const doc = asRecord(value)[l];
        // A blank document from an old revision shows as what it is: nothing typed.
        out[join(name, l)] = doc && !isBlankDoc(doc) ? toMarkdown(doc as never) : '';
      }
      return;
    case 'media':
    case 'reference':
    case 'date':
      out[name] = typeof value === 'string' ? value : '';
      return;
    case 'choice':
      out[name] = typeof value === 'string' ? value : (field.initial ?? field.options[0] ?? '');
      return;
    case 'boolean':
      if (value === true || (value === undefined && field.initial)) out[name] = 'on';
      return;
    case 'actions': {
      const actions = Array.isArray(value) ? (value as Props[]) : [];
      for (let i = 0; i < field.max; i++) {
        const a = actions[i];
        const row = join(name, i);
        for (const l of locales)
          out[join(join(row, 'label'), l)] = String(asRecord(a?.label)[l] ?? '');
        const target = asRecord(a?.target);
        out[join(row, 'target')] =
          target.kind === 'item' ? String(target.itemId) : target.kind === 'url' ? 'url' : '';
        out[join(row, 'url')] = target.kind === 'url' ? String(target.url) : '';
      }
      return;
    }
    case 'group':
      if (field.optional === 'omit' && value !== undefined && !mediaKeyOf(field))
        out[join(name, 'present')] = 'on';
      for (const f of field.fields)
        fieldValues(out, f, asRecord(value)[f.key], join(name, f.key), locales);
      return;
    case 'list': {
      const rows = Array.isArray(value) ? value : [];
      const count = rows.length + spareRows(field, rows.length, how);
      out[join(name, 'rows')] = String(count);
      for (let i = 0; i < count; i++) {
        // Which stored row this one is, so a row moved or removed in the form keeps the locales
        // the form does not carry; empty is a new row.
        out[join(join(name, i), FROM)] = i < rows.length ? String(i) : '';
        for (const f of field.fields)
          fieldValues(out, f, asRecord(rows[i])[f.key], join(join(name, i), f.key), locales);
      }
      return;
    }
  }
}

/** The form values of a block's props, for the document's locales. */
export function formValues(
  fields: readonly BlockField[],
  props: Props | undefined,
  locales: readonly string[],
  options: FormOptions = {}
): FormValues {
  const out: FormValues = {};
  const how = (key: string): NewRows =>
    options.chosen?.includes(key)
      ? 'chosen'
      : options.addButton?.includes(key)
        ? 'button'
        : 'spare';
  for (const f of fields)
    fieldValues(out, f, props?.[f.key], join('p', f.key), locales, how(f.key));
  return out;
}

// --- form to props ------------------------------------------------------------------------------

/** `undefined` means: leave the key out. */
type Read = (field: BlockField, base: unknown, name: string) => unknown;

/** A localised map: each posted locale set or removed, every other locale as the base had it. */
function localizedFrom(
  form: Posted,
  base: unknown,
  name: string,
  each: (value: string, locale: string, before: unknown) => unknown,
  optional?: 'omit' | 'null'
): unknown {
  const out: Localized = { ...asRecord(base) };
  for (const l of Object.keys({ ...out, ...localesIn(form, name) })) {
    const v = form.get(join(name, l));
    if (v === null) continue;
    const next = each(v, l, out[l]);
    if (next === undefined) delete out[l];
    else out[l] = next;
  }
  if (Object.keys(out).length) return out;
  return optional === 'omit' ? undefined : optional === 'null' ? null : out;
}

/** The locales the form carries for a localised field: `<name>.<locale>` without a deeper key. */
function localesIn(form: Posted, name: string): Record<string, true> {
  const found: Record<string, true> = {};
  for (const n of form.names()) {
    if (!n.startsWith(`${name}.`)) continue;
    const rest = n.slice(name.length + 1);
    const locale = rest.split('.')[0]!;
    if (/^[a-z]{2,3}(-[A-Z]{2})?$/.test(locale)) found[locale] = true;
  }
  return found;
}

/** One locale of a rich-text field: the enhanced editor's document, else the Markdown. */
function richTextFrom(
  form: Posted,
  name: string,
  v: string,
  l: string,
  before: unknown,
  errors: FieldError[]
): unknown {
  const enhanced = form.get(`${join(name, l)}.editor`);
  if (enhanced) {
    try {
      return RichTextDoc.parse(fromTiptap(JSON.parse(enhanced)));
    } catch {
      errors.push({ name: join(name, l), message: 'editor.markdown.invalid', line: 1 });
      return before;
    }
  }
  if (isEmpty(v)) return undefined;
  // Unchanged text keeps the stored document exactly.
  if (before && toMarkdown(before as never) === v.replace(/\r\n?/g, '\n')) return before;
  const read = fromMarkdown(v);
  if (read.ok) return read.doc;
  errors.push({ name: join(name, l), ...read.error });
  return before;
}

/** Whether a posted field is an enhanced editor with no words in it: nothing typed in a row. */
function blankEditor(name: string, value: string | null): boolean {
  if (!name.endsWith('.editor') || !value) return false;
  try {
    return isBlankDoc(fromTiptap(JSON.parse(value)));
  } catch {
    return false;
  }
}

/** What a chart field reads beside its own value: the type, and which locale defines the table. */
interface ChartContext {
  root: Props;
  defaultLocale?: string | undefined;
}

/** The chart type the post chose, else the stored one; null when neither is a type. */
function chartTypeOf(form: Posted, name: string, ctx: ChartContext): ChartType | null {
  const sibling = `${name.slice(0, name.lastIndexOf('.'))}.chart`;
  const t = form.get(sibling) ?? ctx.root.chart;
  return (CHART_TYPES as readonly unknown[]).includes(t) ? (t as ChartType) : null;
}

/**
 * The table every posted locale's textarea makes of the stored one: the locale that defines it
 * sets shape, numbers and labels, a translation only its labels (chart-table.ts). An error leaves
 * that locale's labels as stored and is reported under its textarea.
 */
function chartTableFrom(
  form: Posted,
  base: unknown,
  name: string,
  ctx: ChartContext,
  errors: FieldError[]
): unknown {
  const type = chartTypeOf(form, name, ctx);
  let table = base as ChartTableProps | undefined;
  const posted = Object.keys(localesIn(form, name));
  if (!posted.length) return base;
  // The defining locale first, so a translation in the same post compares with its new numbers.
  posted.sort((a, b) => Number(b === ctx.defaultLocale) - Number(a === ctx.defaultLocale));
  const same = (a: string, b: string) => a.replace(/\r\n?/g, '\n').trim() === b.trim();
  for (const l of posted) {
    const text = form.get(join(name, l)) ?? '';
    // A translation posted as it was shown brings nothing: the defining locale may have just
    // changed a number it still shows the old way.
    if (base && l !== ctx.defaultLocale && same(text, tableText(base as ChartTableProps, l)))
      continue;
    const pasted = readTable(text, l, type);
    const defines = l === ctx.defaultLocale || !table || !otherLocalesIn(table, l);
    // An emptied translation takes only its own labels away.
    if (!defines && !text.trim()) {
      table = withoutLocale(table!, l);
      continue;
    }
    const read = defines ? defineTable(table, pasted, l) : translateTable(table!, pasted, l);
    if ('error' in read) errors.push({ name: join(name, l), ...read.error });
    else table = read.table;
  }
  return table ?? { columns: [], rows: [] };
}

function reader(form: Posted, errors: FieldError[], ctx: ChartContext): Read {
  /** A localised value under `name` with a locale the form does not carry (#66 PR 4). */
  const untouched = (value: unknown, name: string) =>
    Object.entries(asRecord(value)).some(
      ([l, x]) => x !== undefined && form.get(join(name, l)) === null
    );
  /**
   * Whether the stored row `base` has text in a locale the form does not show: a form of one
   * locale then keeps the row, even when its own locale's fields are empty.
   */
  const elsewhere = (fields: readonly BlockField[], base: unknown, name: string): boolean =>
    fields.some((f) => {
      const value = asRecord(base)[f.key];
      const at = join(name, f.key);
      switch (f.kind) {
        case 'text':
          return f.localized && untouched(value, at);
        case 'caption':
        case 'rich-text':
          return untouched(value, at);
        case 'actions':
          return (Array.isArray(value) ? (value as Props[]) : []).some((a, i) =>
            untouched(a.label, join(join(at, i), 'label'))
          );
        case 'group':
          return elsewhere(f.fields, value, at);
        case 'list':
          return (Array.isArray(value) ? value : []).some((row, i) =>
            elsewhere(f.fields, row, join(at, i))
          );
        default:
          return false;
      }
    });
  const read: Read = (field, base, name) => {
    switch (field.kind) {
      case 'computed':
        return base;
      case 'chart-table':
        return chartTableFrom(form, base, name, ctx, errors);
      case 'chart-colours': {
        const posted: string[] = [];
        for (let i = 0; form.get(join(name, i)) !== null; i++)
          posted.push(form.get(join(name, i))!);
        if (!posted.length) return base;
        // Defaults left as they are stay unstored, as an untouched optional choice does.
        if (base === undefined && posted.every((slot, i) => slot === defaultSlot(i)))
          return undefined;
        return posted;
      }
      case 'chart-pick': {
        const v = form.get(name);
        if (v === null) return base;
        return isEmpty(v) ? undefined : Number(v);
      }
      case 'text': {
        if (field.localized)
          return localizedFrom(
            form,
            base,
            name,
            (v) => (isEmpty(v) ? undefined : v),
            field.optional
          );
        const v = form.get(name);
        if (v === null) return base;
        if (!isEmpty(v)) return v;
        return field.optional === 'omit' ? undefined : field.optional === 'null' ? null : '';
      }
      case 'caption':
        return localizedFrom(
          form,
          base,
          name,
          (v, l) => {
            const mode = form.get(join(join(name, l), 'mode'));
            if (mode === 'inherit') return undefined;
            return mode === 'hide' || isEmpty(v) ? '' : v;
          },
          'omit'
        );
      case 'rich-text':
        return localizedFrom(form, base, name, (v, l, before) => {
          const doc = richTextFrom(form, name, v, l, before, errors);
          // Emptied is absent, as for a text field: the other locale shows through, and readiness
          // sees a missing translation.
          return isBlankDoc(doc) ? undefined : doc;
        });
      case 'reference': {
        const value = form.get(name);
        if (value === null) return base;
        return isEmpty(value) && field.optional === 'omit'
          ? undefined
          : isEmpty(value) && field.optional === 'null'
            ? null
            : value;
      }
      case 'media':
      case 'date':
      case 'choice': {
        const v = form.get(name);
        if (v === null) return base;
        // An absent optional choice shows as its default; left there, it stays absent as stored.
        const fallback = field.kind === 'choice' && (field.initial ?? field.options[0]);
        if (field.kind === 'choice' && field.optional && base === undefined && v === fallback)
          return undefined;
        return v;
      }
      case 'boolean': {
        const checked = form.get(name) === 'on';
        if (field.optional === 'omit' && !checked) return undefined;
        return checked;
      }
      case 'actions': {
        const before = Array.isArray(base) ? (base as Props[]) : [];
        const out: Props[] = [];
        for (let i = 0; i < field.max; i++) {
          const row = join(name, i);
          const target = form.get(join(row, 'target'));
          if (target === null) {
            if (before[i]) out.push(before[i]!);
            continue;
          }
          const label = localizedFrom(form, before[i]?.label, join(row, 'label'), (v) =>
            isEmpty(v) ? undefined : v
          );
          if (target === '' && !Object.keys(asRecord(label)).length) continue;
          out.push({
            label,
            target:
              target === 'url' || target === ''
                ? { kind: 'url', url: form.get(join(row, 'url')) ?? '' }
                : { kind: 'item', itemId: target },
          });
        }
        return out;
      }
      case 'group': {
        const media = mediaKeyOf(field);
        if (
          field.optional === 'omit' &&
          (media ? !form.get(join(name, media)) : form.get(join(name, 'present')) !== 'on')
        )
          return undefined;
        const value = groupFrom(field.fields, asRecord(base), name, read);
        if (field.optional === 'null' && Object.values(value).every((v) => v === '' || v == null))
          return null;
        return value;
      }
      case 'list': {
        const rows = Number(form.get(join(name, 'rows')) ?? NaN);
        const before = Array.isArray(base) ? base : [];
        if (!Number.isInteger(rows)) return base;
        const out: Props[] = [];
        for (let i = 0; i < Math.min(rows, field.max + 1); i++) {
          const row = join(name, i);
          const stored = storedRow(before, form.get(join(row, FROM)), i);
          const preset = choiceDefaults(field.fields, row);
          const typed = form
            .names()
            .filter((n) => n.startsWith(`${row}.`) && n !== join(row, FROM))
            .some(
              (n) =>
                !isEmpty(form.get(n)) &&
                form.get(n) !== preset.get(n) &&
                !n.endsWith('.mode') &&
                !blankEditor(n, form.get(n)) &&
                // An editor that posts a document overrides its textarea, which still holds the
                // words it loaded. An untouched editor posts nothing: the textarea is the value.
                isEmpty(form.get(`${n}.editor`))
            );
          if (!typed && !elsewhere(field.fields, stored, row)) continue;
          out.push(groupFrom(field.fields, asRecord(stored), row, read));
        }
        return out;
      }
    }
  };
  return read;
}

/**
 * The stored row a posted row edits: the one its `from` names, none for a new row (empty), and
 * the one at its own place for a form without the field (an older tab). Rejected: matching rows
 * by position only, which hands a moved row's other locales to the row that took its place.
 */
function storedRow(before: readonly unknown[], from: string | null, at: number): unknown {
  if (from === null) return before[at];
  if (!/^\d+$/.test(from)) return undefined;
  return before[Number(from)];
}

/** What each choice of a spare row shows before anyone touches it: no sign the row was typed in. */
function choiceDefaults(
  fields: readonly BlockField[],
  name: string,
  out = new Map<string, string>()
) {
  for (const f of fields)
    if (f.kind === 'choice') out.set(join(name, f.key), f.initial ?? f.options[0] ?? '');
    else if (f.kind === 'group') choiceDefaults(f.fields, join(name, f.key), out);
  return out;
}

/**
 * The props of a group of fields read from the form. One rule crosses fields: an image use
 * (`mediaId` beside a localised `alt`) whose image changed keeps no stored alt text of a locale
 * the form does not carry, because it described the old picture; the header's image does the same
 * (content-admin.ts). The locale on screen is what was posted. Rejected: keeping it, which shows
 * an old description as present in a language nobody looked at since the image changed.
 */
function groupFrom(fields: readonly BlockField[], base: Props, name: string, read: Read): Props {
  const out: Props = {};
  for (const f of fields) {
    const swapped =
      f.key === 'alt' &&
      typeof base.mediaId === 'string' &&
      typeof out.mediaId === 'string' &&
      out.mediaId !== base.mediaId &&
      fields.some((m) => m.key === 'mediaId' && m.kind === 'media');
    const v = read(f, swapped ? undefined : base[f.key], join(name, f.key));
    if (v !== undefined) out[f.key] = v;
  }
  return out;
}

/**
 * The props a form posted, on top of `base` (the stored props, or nothing for a new block).
 * `errors` lists rich text that could not be read; the caller refuses the save when there are.
 */
export function propsFromForm(
  fields: readonly BlockField[],
  form: Posted,
  base?: Props,
  options: { defaultLocale?: string | undefined } = {}
): { props: Props; errors: FieldError[] } {
  const errors: FieldError[] = [];
  const ctx = { root: base ?? {}, defaultLocale: options.defaultLocale };
  return { props: groupFrom(fields, base ?? {}, 'p', reader(form, errors, ctx)), errors };
}

/** A `Posted` over plain values, for tests and for re-rendering what was typed. */
export const postedValues = (values: FormValues): Posted => ({
  get: (name) => values[name] ?? null,
  names: () => Object.keys(values),
});

/**
 * Stored form values with what a post typed on top, for the names under `prefix`. A list the post
 * carries is taken whole: a stored row it removed or moved must not show through at its old place.
 */
export function typedOver(
  stored: FormValues,
  typed: Record<string, unknown>,
  prefix: string
): FormValues {
  const mine = Object.entries(typed).filter(
    (e): e is [string, string] => e[0].startsWith(prefix) && typeof e[1] === 'string'
  );
  if (!mine.length) return stored;
  const lists = mine.filter(([k]) => k.endsWith('.rows')).map(([k]) => k.slice(0, -'rows'.length));
  const kept = Object.entries(stored).filter(([k]) => !lists.some((l) => k.startsWith(l)));
  return { ...Object.fromEntries(kept), ...Object.fromEntries(mine) };
}

// --- rearranging a list in the form -------------------------------------------------------------

export const LIST_MOVES = ['add', 'remove', 'earlier', 'later', 'to'] as const;
export type ListMove = (typeof LIST_MOVES)[number];

/**
 * What a button of a list just did in the form (`lib/server/content/arrange.ts`): the list, the
 * step and the entry it was pressed on, so the screen comes back where the work was. `to` is the
 * place a dragged entry was dropped at. `left` are the photos that were ticked and did not fit, by
 * file name.
 */
export interface Arranged {
  list: string;
  step: string;
  at: number;
  to?: number;
  left: readonly string[];
}

/** That report in what the form action returned, when it came from such a button. */
export const arrangedOf = (form: unknown): Arranged | undefined =>
  (form as { arranged?: Arranged } | null)?.arranged;

/**
 * Where the entry at `at` stands once the one at `from` was put at `to`: those it passed close the
 * gap by one place. One place on or back is the swap of two neighbours, so a dragged entry and one
 * moved with the buttons end in the same order; the screen shows the drag with the same rule.
 */
export const placeAfter = (at: number, from: number, to: number): number =>
  at === from ? to : at > from && at <= to ? at - 1 : at < from && at >= to ? at + 1 : at;

/**
 * A list's rows rearranged in the posted values, before anything is saved: a row added at
 * the end, one removed, one swapped with its neighbour, or one put at the place `to`, within the
 * list's own bounds. Every name under a row moves with it, its `from` too, so the save reads each
 * row onto the stored row it came from. Names of other fields stay as they are. Rejected: a save
 * per step, which stores half-typed rows and refuses a row whose title is not typed yet.
 */
type Values = Record<string, string | string[]>;

export function arrangeRows(
  values: Readonly<Values>,
  name: string,
  move: ListMove,
  index: number,
  bounds: { min: number; max: number },
  to: number = index
): Values {
  const rowsKey = join(name, 'rows');
  const rows = Number(values[rowsKey]);
  if (!Number.isInteger(rows) || rows < 0) return { ...values };
  const out: Values = {};
  const place = move === 'earlier' ? index - 1 : move === 'later' ? index + 1 : to;
  const target = (i: number): number | null => {
    if (move === 'add') return i;
    if (move === 'remove') return i === index ? null : i > index ? i - 1 : i;
    return placeAfter(i, index, place);
  };
  const has = (i: number) => i >= 0 && i < rows;
  const allowed =
    move === 'add'
      ? rows < bounds.max
      : has(index) && (move === 'remove' ? rows > bounds.min : has(place));
  if (!allowed) return { ...values };
  for (const [key, value] of Object.entries(values)) {
    if (!key.startsWith(`${name}.`) || key === rowsKey) {
      out[key] = value;
      continue;
    }
    const rest = key.slice(name.length + 1);
    const dot = rest.indexOf('.');
    const at = Number(dot < 0 ? rest : rest.slice(0, dot));
    if (!Number.isInteger(at) || dot < 0) {
      out[key] = value;
      continue;
    }
    const to = target(at);
    if (to !== null) out[`${name}.${to}${rest.slice(dot)}`] = value;
  }
  const count = move === 'add' ? rows + 1 : move === 'remove' ? rows - 1 : rows;
  out[rowsKey] = String(count);
  if (move === 'add') out[join(join(name, rows), FROM)] = '';
  return out;
}

/**
 * The names of a library's checkboxes for a list whose rows are chosen, and of the ids in the
 * order they were ticked. Outside the block's own names, so a tick is no change to the document
 * and no value of the form that comes back.
 */
export const pickName = (list: string) => `pick.${list}`;
export const pickOrderName = (list: string) => `pick.order.${list}`;

/**
 * Images added to a posted list whose rows are chosen (a gallery's photos): a row per id at the
 * end, each id once and none the list already shows, up to `max`. `left` holds the ids that did
 * not fit, so the screen can name them. A row gets only its image and the empty `from` of a new
 * one: its other fields read as untouched, an image placed without a description (ADR 020 rule 3).
 */
export function addChosen(
  values: Readonly<Values>,
  name: string,
  ids: readonly string[],
  max: number
): { values: Values; left: string[] } {
  const rowsKey = join(name, 'rows');
  const rows = Number(values[rowsKey] ?? NaN);
  // A post without the list says nothing about it: rows added to that would replace the stored ones.
  if (!Number.isInteger(rows) || rows < 0) return { values: { ...values }, left: [] };
  const image = (i: number) => join(join(name, i), 'mediaId');
  const held = new Set(Array.from({ length: rows }, (_, i) => values[image(i)]));
  const fresh = [...new Set(ids)].filter((id) => !held.has(id));
  const fits = fresh.slice(0, Math.max(0, max - rows));
  const out: Values = { ...values, [rowsKey]: String(rows + fits.length) };
  fits.forEach((id, n) => {
    out[join(join(name, rows + n), FROM)] = '';
    out[image(rows + n)] = id;
  });
  return { values: out, left: fresh.slice(fits.length) };
}

/**
 * The standalone image form makes an empty description decorative, like the document header.
 * Apply only after its normal localised merge, and only when that control was shown. Rejected:
 * normalising every image-use group, which would weaken the gallery and legacy hero contracts.
 */
export function imageAltFromForm(props: Props, form: Posted): Props {
  if (form.get('imageAltShown') !== '1') return props;
  const clear = form.get('imageAltClear') === 'on';
  // An image placed without a description (ADR 020 rule 3, 2026-11-22) stays missing until it is
  // described or explicitly made decorative; an empty field is no answer. The marker carries the
  // stored image, so a newly chosen one follows the ordinary rule (empty is decorative).
  if (!clear && props.alt === null && form.get('imageAltMissing') === props.mediaId)
    return { ...props, decorative: false, alt: null };
  return { ...props, ...imageAltProps(clear ? null : props.alt) };
}

/**
 * The form field a core issue is about: `document.blocks.<i>.props.<path>` of a save is the field
 * of the block at `i`, `block.props.<path>` of an insert the new block's; '' for any other path.
 */
export function blockIssueName(path: string, blocks: readonly { id: string }[]): string {
  const stored = /^(?:document\.)?blocks\.(\d+)\.props(\..+)?$/.exec(path);
  if (stored) {
    const block = blocks[Number(stored[1])];
    return block ? `b.${block.id}.p${stored[2] ?? ''}` : '';
  }
  const added = /^block\.props(\..+)?$/.exec(path);
  return added ? `new.p${added[1] ?? ''}` : '';
}

/**
 * Save and publication refusals mark the same controls. Publication returns readiness paths
 * instead of native form names; keeping it only in the publication panel left a missing image
 * description closed and unmarked after a refused publish. Rejected: inferring a refusal from
 * readiness alone, which would mark unfinished drafts as errors before anyone publishes.
 */
export function editorFieldIssues(
  form: unknown,
  blocks: readonly { id: string }[]
): { name: string; list?: string; copy: string; values?: Record<string, string> }[] {
  type Issue = { name: string; list?: string; copy: string; values?: Record<string, string> };
  const refusal = form as {
    fieldIssues?: Issue[];
    issues?: { path: string; copy: string }[];
  } | null;
  return [
    ...(refusal?.fieldIssues ?? []),
    ...(refusal?.issues ?? []).flatMap((issue) => {
      const name = blockIssueName(issue.path, blocks);
      return name ? [{ name, copy: issue.copy }] : [];
    }),
  ];
}
