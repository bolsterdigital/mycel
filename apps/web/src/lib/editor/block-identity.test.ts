// What an edit in the article writer does to the identity of its text blocks. The save knows a
// block by its id only, so an edit that loses, doubles or nests one costs the writer a language or
// the whole save. On the editor without a page: a selection and a slice are all these edits are.
// Rejected: only the browser test (`e2e/lib/writing/replaced.ts`), which shows that one of each
// kind saves and not which block a text ends up in.
import { Editor, type JSONContent } from '@tiptap/core';
import { deleteSelection, liftEmptyBlock } from '@tiptap/pm/commands';
import { redo, undo } from '@tiptap/pm/history';
import {
  AllSelection,
  type Command,
  EditorState,
  TextSelection,
  type Transaction,
} from '@tiptap/pm/state';
import { expect, it } from 'vitest';
import { articleExtensions } from './article-extensions.js';

const line = (text: string) => ({
  type: 'paragraph',
  ...(text ? { content: [{ type: 'text', text }] } : {}),
});
const prose = (blockId: string, ...lines: string[]) => ({
  type: 'mycelProse',
  attrs: { blockId },
  content: lines.map(line),
});
const card = (blockId: string) => ({ type: 'mycelCard', attrs: { blockId, blockType: 'quote' } });

/** The writer's state with its plugins: TipTap adds those only with a view, which needs a page. */
function writer(...content: JSONContent[]) {
  const { state: unmounted, extensionManager } = new Editor({
    element: null,
    extensions: articleExtensions,
    content: { type: 'doc', content },
  });
  let state = EditorState.create({ doc: unmounted.doc, plugins: extensionManager.plugins });
  const edit = (change: (tr: Transaction) => Transaction) => {
    state = state.apply(change(state.tr));
  };
  return {
    edit,
    run: (command: Command) => command(state, (tr) => edit(() => tr)),
    all: () => edit((tr) => tr.setSelection(new AllSelection(tr.doc))),
    caret: (position: number) =>
      edit((tr) => tr.setSelection(TextSelection.create(tr.doc, position))),
    /** Where line `n` of the article starts, counted from one. */
    line: (n: number) => {
      const starts: number[] = [];
      state.doc.descendants((node, position) => {
        if (node.isTextblock) starts.push(position + 1);
      });
      return starts[n - 1]!;
    },
    doc: () => state.doc,
    /** Every block as its id and, for a text, its lines: `a: Een | Twee`. */
    blocks: () => {
      state.doc.check();
      return state.doc.children.map(({ attrs, children }) =>
        children.length
          ? `${attrs.blockId}: ${children.map((p) => p.textContent).join(' | ')}`
          : attrs.blockId
      );
    },
  };
}

it('text typed over everything takes the place of the first text, and undo gives all back', () => {
  const { all, edit, run, blocks, doc } = writer(prose('a', 'Een'), card('q'), prose('b', 'Twee'));
  all();
  edit((tr) => tr.insertText('Nieuw'));
  expect(blocks()).toEqual(['a: Nieuw']);
  expect(doc().firstChild!.attrs.newBlock).toBe(null);
  run(undo);
  expect(blocks()).toEqual(['a: Een', 'q', 'b: Twee']);
  run(redo);
  expect(blocks()).toEqual(['a: Nieuw']);
});

it('and so does what is written after everything was cut', () => {
  const { all, edit, run, blocks } = writer(prose('a', 'Een'), card('q'));
  all();
  run(deleteSelection);
  expect(blocks()).toEqual([]);
  edit((tr) => tr.insertText('Nieuw'));
  expect(blocks()).toEqual(['a: Nieuw']);
});

it('a block that was never saved stays a new one under the text that replaces it', () => {
  const newBlock = { id: 'n', type: 'rich-text', version: 1, props: { content: {} } };
  const { all, edit, blocks, doc } = writer({
    ...prose('n', 'Een'),
    attrs: { blockId: 'n', newBlock },
  });
  all();
  edit((tr) => tr.insertText('Nieuw'));
  expect(blocks()).toEqual(['n: Nieuw']);
  expect(doc().firstChild!.attrs.newBlock).toEqual(newBlock);
});

it('the first text of an empty article is a new block', () => {
  const { edit, doc } = writer();
  edit((tr) => tr.insertText('Begin'));
  const { blockId, newBlock } = doc().firstChild!.attrs;
  expect(blockId).toMatch(/^[0-9a-f-]{36}$/);
  expect(newBlock).toEqual({ id: blockId, type: 'rich-text', version: 1, props: { content: {} } });
});

it('Enter on an empty line in the middle leaves one block, with the caret where it was', () => {
  const { caret, line, run, edit, blocks } = writer(prose('a', 'Een', '', 'Drie'), card('q'));
  caret(line(2));
  expect(run(liftEmptyBlock)).toBe(true);
  expect(blocks()).toEqual(['a: Een |  | Drie', 'q']);
  edit((tr) => tr.insertText('Twee'));
  expect(blocks()).toEqual(['a: Een | Twee | Drie', 'q']);
});

it('copied paragraphs belong to the text they land in, on an empty line and in a sentence', () => {
  const { line, edit, blocks, doc } = writer(
    prose('a', 'Een', 'Twee'),
    card('q'),
    prose('b', ''),
    card('r'),
    prose('c', 'Drie')
  );
  const copied = doc().slice(line(1), line(2) + 'Twee'.length, true);
  edit((tr) => tr.replaceRange(line(4) + 'Drie'.length, line(4) + 'Drie'.length, copied));
  edit((tr) => tr.replaceRange(line(3), line(3), copied));
  expect(blocks()).toEqual(['a: Een | Twee', 'q', 'b: Een | Twee', 'r', 'c: DrieEen | Twee']);
});

it('a card put on an empty line stands between two texts, not in one', () => {
  const { line, caret, edit, blocks, doc } = writer(prose('a', 'Een', '', 'Drie'));
  caret(line(2));
  edit((tr) => tr.replaceSelectionWith(doc().type.schema.nodeFromJSON(card('q'))));
  expect(blocks()).toEqual(['a: Een | ', 'q', expect.stringMatching(/^[0-9a-f-]{36}:  \| Drie$/)]);
});

it('a text split around a card keeps its id in front and is a new block behind', () => {
  const { line, edit, blocks, doc } = writer(prose('a', 'Een', 'Twee'), card('q'));
  const { nodeSize } = doc().lastChild!;
  const end = doc().content.size;
  const between = line(2) - 1;
  edit((tr) => {
    const moved = tr.doc.lastChild!;
    return tr
      .delete(end - nodeSize, end)
      .split(between)
      .insert(between + 1, moved);
  });
  expect(blocks()).toEqual(['a: Een', 'q', expect.stringMatching(/^[0-9a-f-]{36}: Twee$/)]);
  const { blockId, newBlock } = doc().lastChild!.attrs;
  expect(newBlock.id).toBe(blockId);
});

it('text put beside another text is part of it, before it as well as after it', () => {
  const over = (...content: JSONContent[]) => {
    const { edit, blocks, doc } = writer(...content);
    let at = 0;
    doc().forEach((node, position) => {
      if (node.type.name === 'mycelCard') at = position;
    });
    const added = doc().type.schema.nodeFromJSON({ ...prose('', 'Nieuw'), attrs: {} });
    edit((tr) => tr.replaceWith(at, at + 1, added));
    return blocks();
  };
  expect(over(prose('a', 'Een'), card('q'))).toEqual(['a: Een | Nieuw']);
  expect(over(card('q'), prose('b', 'Twee'))).toEqual(['b: Nieuw | Twee']);
  // What the card held apart are two blocks still; whether they become one is for the save.
  expect(over(prose('a', 'Een'), card('q'), prose('b', 'Twee'))).toEqual([
    'a: Een | Nieuw',
    'b: Twee',
  ]);
});

it('a passage cut with its card and pasted in another text leaves no id twice', () => {
  const { line, edit, blocks, doc } = writer(
    prose('a', 'Een'),
    card('q'),
    prose('b', 'Twee'),
    card('r'),
    prose('c', 'Drie', 'Vier')
  );
  const end = line(2) + 'Twee'.length;
  const passage = doc().slice(line(1), end, true).content;
  edit((tr) => tr.delete(line(1), end));
  expect(blocks()).toEqual(['a: ', 'r', 'c: Drie | Vier']);
  // Between the two lines, as the writer pastes blocks: `c` is split around them.
  edit((tr) => tr.replaceWith(line(3) - 1, line(3) - 1, passage));
  expect(blocks()).toEqual(['a: ', 'r', 'c: Drie | Een', 'q', 'b: Twee | Vier']);
});
