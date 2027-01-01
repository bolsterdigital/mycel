// The comparison of two revisions as an editor reads it: one row per field or block, named the
// way the conflict notice names them, with the changed words marked. Core's `content.revision.diff`
// answers in paths and raw values (`blocks[id=x].props.content.nl.content[3]…`), one per changed
// node; those of one text are one row here, and its words are compared anew, because an added
// paragraph shifts the path of every later one. A change without words (an image, an alignment, a
// bold word) says that it is one, never an id or a setting's internal name. Rejected: core
// returning words (HTML and copy are a front's, `content/diff.ts`), and two columns of values cut
// at 200 characters, in which a sentence added further on was not visible at all.

import { isUuid, valueAt, type ContentDocument } from '@mycel/core';
import { labelOf, type ConflictChoice } from '#lib/server/content/conflict/merge-conflict.js';
import { changedPassages, type Passage } from './words.js';

export type ChangeRow = Pick<ConflictChoice, 'label' | 'params' | 'blockType'> & {
  path: string;
  /** Empty when nothing changed that can be read: `kind` says what it was instead. */
  passages: Passage[];
  /** `markup`: the same words in other markup; `setting`: a choice, a file or a reference. */
  kind: 'words' | 'markup' | 'setting' | 'order';
};

/** How a setting is written down (`content-wide`): never something an editor typed. */
const TOKEN = /^[a-z][a-z0-9]*([-_][a-z0-9]+)*$/;
/** Fields outside the languages whose value is what the editor typed, a single word included. */
const TYPED = new Set(['tags']);
const LAST_ID = /^(.*\[id=[^\]]+\])(?:\.props\.([^.[#]+))?/;

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** The path of the one value a changed path is part of: a text in a language, a prop, a field. */
function valuePath(path: string, locales: ReadonlySet<string>): string {
  if (path.endsWith('#order')) return path;
  const segments = path.split(/(?=[.[])/);
  const at = segments.findIndex((s) => s.startsWith('.') && locales.has(s.slice(1)));
  if (at >= 0) return segments.slice(0, at + 1).join('');
  const block = LAST_ID.exec(path);
  if (block) return block[2] ? `${block[1]}.props.${block[2]}` : block[1]!;
  return path.split('[')[0]!.split('.').slice(0, 2).join('.');
}

/**
 * A group of fields that came or went whole (`featured`) as its fields, which have names of their
 * own; any other path as it is.
 */
function fieldsOf(path: string, before: ContentDocument, after: ContentDocument): string[] {
  if (/[.[#]/.test(path)) return [path];
  const [was, is] = [valueAt(before, path), valueAt(after, path)];
  const group = was === undefined ? is : is === undefined ? was : null;
  return isObject(group) ? Object.keys(group).map((k) => `${path}.${k}`) : [path];
}

/**
 * The readable text of a value, as paragraphs. Inside a language every string is text; outside
 * one only what cannot be an id or the name of a setting.
 */
function paragraphsOf(value: unknown, locales: ReadonlySet<string>, text: boolean): string[] {
  const out: string[] = [];
  const inline = (node: Record<string, unknown>): string | null => {
    if (typeof node['text'] === 'string') return node['text'];
    return node['type'] === 'hardBreak' ? ' ' : null;
  };
  const walk = (v: unknown, readable: boolean): void => {
    if (typeof v === 'string') {
      if (v.trim() && !isUuid(v) && (readable || !TOKEN.test(v))) out.push(v.trim());
      return;
    }
    if (Array.isArray(v)) return v.forEach((x) => walk(x, readable));
    if (!isObject(v)) return;
    // A node of a rich text: its words when it holds any, else the nodes inside it.
    if (typeof v['type'] === 'string' && Array.isArray(v['content'])) {
      const parts = v['content'].map((n) => (isObject(n) ? inline(n) : null));
      if (parts.some((p) => p !== null)) out.push(parts.map((p) => p ?? '').join(''));
      else walk(v['content'], readable);
      return;
    }
    if (v['type'] === 'doc') return;
    for (const [k, x] of Object.entries(v))
      if (k !== 'id' && k !== 'type' && k !== 'version') walk(x, readable || locales.has(k));
  };
  walk(value, text);
  return out;
}

/** Core's changed paths between two documents, as rows for an editor, in the order of the text. */
export function changeRows(
  changes: readonly { path: string }[],
  before: ContentDocument,
  after: ContentDocument
): ChangeRow[] {
  const locales = new Set([...before.locales, ...after.locales]);
  const paths = new Set(
    changes.flatMap((c) => fieldsOf(c.path, before, after).map((path) => valuePath(path, locales)))
  );
  return [...paths].map((path): ChangeRow => {
    const order = path.endsWith('#order');
    // A block that went is named by where it stood, every other one by where it stands.
    const named = order || valueAt(after, path) !== undefined ? after : before;
    const name = labelOf(path, named);
    const row = {
      path,
      ...(name.label === 'admin.content.conflict.field.other'
        ? { label: 'admin.content.revisions.otherField' as const, params: {} }
        : name),
    };
    if (order) return { ...row, passages: [], kind: 'order' };
    const last = path.split('.').at(-1)!;
    const text = locales.has(last) || TYPED.has(last);
    const [was, is] = [valueAt(before, path), valueAt(after, path)];
    const passages = changedPassages(
      paragraphsOf(was, locales, text),
      paragraphsOf(is, locales, text)
    );
    if (passages.length) return { ...row, passages, kind: 'words' };
    return { ...row, passages, kind: locales.has(last) ? 'markup' : 'setting' };
  });
}
