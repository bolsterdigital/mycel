// What a paste in the article writer leaves: which card is the same, which is a copy and which
// stays behind, and where all of it stands. Rejected: only the browser test
// (`e2e/lib/writing/copied.ts`), which shows that one copy saves and not every place of the cursor.
import { Editor, type JSONContent } from '@tiptap/core';
import { Fragment, type Attrs, type Node as DocumentNode } from '@tiptap/pm/model';
import { AllSelection, EditorState, NodeSelection, TextSelection } from '@tiptap/pm/state';
import { describe, expect, it } from 'vitest';
import { articleExtensions } from '../article-extensions.js';
import { blocksFor, placeBlocks, remember } from './blocks.js';

const line = (text: string) => ({
  type: 'paragraph',
  ...(text ? { content: [{ type: 'text', text }] } : {}),
});
const prose = (blockId: string, ...lines: string[]) => ({
  type: 'mycelProse',
  attrs: { blockId },
  content: lines.map(line),
});
const card = (blockId: string, attrs: Attrs = {}) => ({
  type: 'mycelCard',
  attrs: { blockId, blockType: 'quote', ...attrs },
});
const list = (...items: string[]) => ({
  type: 'bulletList',
  content: items.map((text) => ({ type: 'listItem', content: [line(text)] })),
});

/** The writer's state with its plugins: TipTap adds those only with a view, which needs a page. */
function writer(content: JSONContent[], waiting: string[] = []) {
  const { state: unmounted, extensionManager } = new Editor({
    element: null,
    extensions: articleExtensions,
    content: { type: 'doc', content },
  });
  let state = EditorState.create({ doc: unmounted.doc, plugins: extensionManager.plugins });
  const known = new Map<string, Attrs>();
  remember(known, state.doc);
  const { schema } = state;
  const start = (text: string) => {
    let found = -1;
    state.doc.descendants((node, position) => {
      if (node.isTextblock && node.textContent === text) found = position + 1;
    });
    return found;
  };
  const fragment = (nodes: JSONContent[]) =>
    Fragment.from(nodes.map((node) => schema.nodeFromJSON(node)));
  const paste = (pasted: Fragment) => {
    let leftOut = false;
    state = state.apply(
      placeBlocks(state, (doc) => {
        const made = blocksFor(pasted, doc, {
          known,
          waiting: new Set(waiting),
          fieldsOf: (id) => ({ 'p.text.nl': `now in ${id}` }),
        });
        ({ leftOut } = made);
        return made.blocks;
      })
    );
    state.doc.check();
    remember(known, state.doc);
    return leftOut;
  };
  const said = (node: DocumentNode) => {
    const lines: string[] = [];
    node.descendants((child) => {
      if (child.isTextblock) lines.push(child.textContent);
    });
    return lines.join(' | ');
  };
  return {
    /** The caret in line `text`, at `offset`. */
    caret: (text: string, offset = 0) => {
      state = state.apply(
        state.tr.setSelection(TextSelection.create(state.doc, start(text) + offset))
      );
    },
    select: (from: string, to: string) => {
      const range = TextSelection.create(state.doc, start(from), start(to) + to.length);
      state = state.apply(state.tr.setSelection(range));
    },
    all: () => {
      state = state.apply(state.tr.setSelection(new AllSelection(state.doc)));
    },
    card: () => {
      let at = 0;
      state.doc.forEach((node, position) => {
        if (node.type.name === 'mycelCard') at = position;
      });
      state = state.apply(state.tr.setSelection(NodeSelection.create(state.doc, at)));
    },
    /** What the clipboard holds of the selection: ids, and nothing else of a block. */
    copied: () => {
      const { from, to } = state.selection;
      const bare = state.doc.slice(from, to, true).content.content.map((node) => {
        const { blockId, blockType } = node.attrs;
        return node.type.create({ blockId, blockType }, node.content);
      });
      return Fragment.from(bare);
    },
    cut: () => {
      state = state.apply(state.tr.deleteSelection());
    },
    type: (text: string) => {
      state = state.apply(state.tr.insertText(text));
    },
    paste: (...nodes: JSONContent[]) => paste(fragment(nodes)),
    pasteCopied: paste,
    doc: () => state.doc,
    /** Every block, a new id as `+`: `a: Een | Twee`, `q`, `+: Drie`. */
    blocks: () =>
      state.doc.children.map((node) => {
        const id = String(node.attrs.blockId);
        const name = id.length === 36 ? '+' : id;
        return node.childCount ? `${name}: ${said(node)}` : name;
      }),
  };
}

const lead = prose('', 'Voor');
const tail = prose('', 'Na');

describe('a card in what is pasted', () => {
  it('is a copy with an id of its own while the first one stands', () => {
    const w = writer([prose('a', 'Een'), card('q'), prose('b', 'Twee', 'Drie')]);
    w.select('Een', 'Twee');
    const copied = w.copied();
    w.caret('Drie', 4);
    expect(w.pasteCopied(copied)).toBe(false);
    expect(w.blocks()).toEqual(['a: Een', 'q', 'b: Twee | Drie | Een', '+', '+: Twee']);
    const { blockId, copyOf, fields } = w.doc().child(3).attrs;
    expect([copyOf, fields]).toEqual(['q', { 'p.text.nl': 'now in q' }]);
    // Pasted once more it is another copy.
    expect(w.pasteCopied(copied)).toBe(false);
    const ids = w.doc().children.map(({ attrs }) => attrs.blockId);
    expect(new Set(ids).size).toBe(ids.length);
    // And a copy of the copy copies the same saved card.
    w.paste(card(blockId));
    const copies = w.doc().children.filter(({ attrs }) => attrs.copyOf);
    expect(copies.map(({ attrs }) => attrs.copyOf)).toEqual(['q', 'q', 'q']);
  });

  it('is the card itself after a cut, and its text the block it was, with its languages', () => {
    const w = writer([
      prose('a', 'Een'),
      card('q'),
      prose('b', 'Twee'),
      card('r'),
      prose('c', 'X'),
    ]);
    w.select('Een', 'Twee');
    const copied = w.copied();
    w.cut();
    w.caret('X', 1);
    expect(w.pasteCopied(copied)).toBe(false);
    expect(w.blocks()).toEqual(['a: ', 'r', 'c: X | Een', 'q', 'b: Twee']);
    expect(w.doc().child(3).attrs.copyOf).toBe(null);
  });

  it('that was never saved takes its data along', () => {
    const newBlock = { id: 'n', type: 'quote', version: 1, props: { text: { nl: 'Stem' } } };
    const w = writer([prose('a', 'Een'), card('n', { newBlock })]);
    w.caret('Een', 3);
    w.paste(card('n'));
    const { blockId, copyOf, newBlock: data } = w.doc().child(1).attrs;
    expect(copyOf).toBe(null);
    expect(data).toEqual({ ...newBlock, id: blockId });
    expect(blockId).not.toBe('n');
  });

  it('stays behind when it is of another article, still waits for its fields or fits once', () => {
    const content = [prose('a', 'Een'), card('w'), card('p', { blockType: 'paywall' })];
    for (const id of ['elsewhere', 'w', 'p']) {
      const w = writer(content, ['w']);
      w.caret('Een', 3);
      expect(w.paste(lead, card(id), tail)).toBe(true);
      expect(w.blocks()).toEqual(['a: Een | Voor | Na', 'w', 'p']);
    }
  });
});

describe('text with a card lands at the cursor', () => {
  const at = (place: (w: ReturnType<typeof writer>) => void, ...content: JSONContent[]) => {
    const w = writer([...content, card('q')]);
    place(w);
    w.paste(lead, card('q'), tail);
    const blocks = w.blocks().slice(0, -1);
    w.type('!');
    return [blocks, w.doc().textContent.includes('Na!')];
  };

  it.each([
    ['behind a line', (w) => w.caret('Een', 3), ['a: Een | Voor', '+', '+: Na | Twee']],
    ['before the first line', (w) => w.caret('Een'), ['+: Voor', '+', 'a: Na | Een | Twee']],
    ['behind the last line', (w) => w.caret('Twee', 4), ['a: Een | Twee | Voor', '+', '+: Na']],
    ['in a line', (w) => w.caret('Een', 1), ['a: E | Voor', '+', '+: Na | en | Twee']],
    ['over a line', (w) => w.select('Een', 'Een'), ['+: Voor', '+', 'a: Na | Twee']],
    ['over both lines', (w) => w.select('Een', 'Twee'), ['a: Voor', '+', '+: Na']],
  ] as [string, (w: ReturnType<typeof writer>) => void, string[]][])('%s', (_, place, blocks) => {
    expect(at(place, prose('a', 'Een', 'Twee'))).toEqual([blocks, true]);
  });

  it('on an empty line, in a list and over the whole article', () => {
    expect(at((w) => w.caret(''), prose('a', 'Een', '', 'Twee'))).toEqual([
      ['a: Een | Voor', '+', '+: Na | Twee'],
      true,
    ]);
    const items = { ...prose('a'), content: [list('Een', 'Twee')] };
    expect(at((w) => w.caret('Een', 3), items)).toEqual([
      ['a: Een | Voor', '+', '+: Na | Twee'],
      true,
    ]);
    const w = writer([prose('a', 'Een'), card('q'), prose('b', 'Twee')]);
    w.all();
    w.paste(lead, card('q'), tail);
    expect(w.blocks()).toEqual(['a: Voor', 'q', 'b: Na']);
  });

  it('and behind a selected card, which stays', () => {
    const w = writer([prose('a', 'Een'), card('q'), prose('b', 'Twee')]);
    w.card();
    w.paste(lead, card('q'));
    expect(w.blocks()).toEqual(['a: Een', 'q', '+: Voor', '+', 'b: Twee']);
    // The caret is in the text after a card: the next key would otherwise replace the card.
    w.type('!');
    expect(w.blocks().at(-1)).toBe('b: !Twee');
  });
});
