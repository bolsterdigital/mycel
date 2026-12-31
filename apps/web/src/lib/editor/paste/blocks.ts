// Puts pasted text and cards at the cursor of the article writer. The clipboard names a card by its
// id only, so what a card is comes from the article itself: a card that was cut returns, one that
// still stands is copied, and one of another article stays behind. ProseMirror keeps an id as it
// was copied, and a card twice under one id is a document the save refuses.
// Rejected: the card's data on the clipboard. The browser would then hand the server a block to
// trust, and a card of another site could name media and forms this site does not have.
import { Fragment, type Attrs, type Node as DocumentNode } from '@tiptap/pm/model';
import {
  NodeSelection,
  Selection,
  TextSelection,
  type EditorState,
  type Transaction,
} from '@tiptap/pm/state';

/** The one card an article takes once (core `insertableBlockTypes`), so it has no copy. */
const ONCE = 'paywall';

/** Adds every block of the document to what is known of this article, by id. */
export function remember(known: Map<string, Attrs>, doc: DocumentNode): void {
  doc.forEach(({ attrs }) => known.set(attrs.blockId, attrs));
}

/**
 * A card with the content of `card` under an id of its own. One that was never saved carries its
 * data along; of a saved one the server copies the block (`copyOf`), in every language, and
 * `fields` holds what its form says now, as that may not be saved yet.
 */
function copyOf(card: Attrs, fieldsOf: (blockId: string) => Record<string, string>): Attrs {
  const blockId = crypto.randomUUID();
  if (card.newBlock) return { ...card, blockId, newBlock: { ...card.newBlock, id: blockId } };
  if (card.copyOf) return { ...card, blockId };
  return { ...card, blockId, copyOf: card.blockId, fields: fieldsOf(card.blockId) };
}

export interface Article {
  /** Every block this article has or had since the screen opened, by id. */
  known: ReadonlyMap<string, Attrs>;
  /** Cards whose fields are still to be filled in: these cannot be copied. */
  waiting: ReadonlySet<string>;
  /** What a saved card's form says now, by the name of the field within the block. */
  fieldsOf: (blockId: string) => Record<string, string>;
}

/**
 * Pasted nodes as blocks for `doc`, and whether a card had to stay behind. A text whose own block is
 * gone was cut and brings that block back, with its other languages. Any other text comes without
 * an id: the writer's identity plugin knows which block it belongs to.
 */
export function blocksFor(
  pasted: Fragment,
  doc: DocumentNode,
  { known, waiting, fieldsOf }: Article
): { blocks: DocumentNode[]; leftOut: boolean } {
  const prose = doc.type.schema.nodes.mycelProse!;
  const standing = new Set<string>(doc.children.map(({ attrs }) => attrs.blockId));
  const blocks: DocumentNode[] = [];
  let leftOut = false;
  pasted.forEach((node) => {
    const id: string = node.attrs.blockId ?? '';
    const own = standing.has(id) ? undefined : known.get(id);
    if (node.type.name === 'mycelCard') {
      const card = known.get(id);
      if (own) blocks.push(node.type.create(own));
      else if (!card || card.blockType === ONCE || waiting.has(id)) leftOut = true;
      else blocks.push(node.type.create(copyOf(card, fieldsOf)));
    } else {
      const lines = node.type === prose ? node.content : Fragment.from(node);
      const last = blocks.at(-1);
      // Where a card stayed behind, the texts around it are one.
      if (last?.type === prose) blocks[blocks.length - 1] = last.copy(last.content.append(lines));
      else blocks.push(prose.create(own, lines));
    }
    standing.add(id);
  });
  return { blocks, leftOut };
}

/**
 * Puts blocks where the cursor is, a text in two around them. An empty line makes place for them
 * and at the start or end of a line nothing is split, so no empty line is left behind. Selected
 * words make place too; a selected card stays, and the blocks come after it. The cursor ends
 * behind the last pasted text, or in the text after a card. `blocksIn` gets the document after the
 * selection made place.
 */
export function placeBlocks(
  state: EditorState,
  blocksIn: (doc: DocumentNode) => readonly DocumentNode[]
): Transaction {
  const { tr } = state;
  if (!(tr.selection instanceof NodeSelection)) tr.deleteSelection();
  const blocks = blocksIn(tr.doc);
  let at = tr.selection.to;
  const $line = tr.doc.resolve(at);
  if ($line.depth && !$line.parent.childCount) {
    let depth = $line.depth;
    while (depth > 1 && $line.node(depth - 1).childCount === 1) depth -= 1;
    at = $line.before(depth);
    tr.delete(at, $line.after(depth));
  }
  for (let $at = tr.doc.resolve(at); $at.depth; $at = tr.doc.resolve(at)) {
    if (at === $at.end()) at = $at.after();
    else if (at === $at.start()) at = $at.before();
    else break;
  }
  const behind = tr.doc.content.size - at;
  tr.replaceWith(at, at, blocks);
  const $end = tr.doc.resolve(tr.doc.content.size - behind);
  const text = blocks.at(-1)?.type.name === 'mycelProse' ? -1 : 1;
  const caret = Selection.findFrom($end, text, true) ?? Selection.findFrom($end, -text, true);
  return (caret instanceof TextSelection ? tr.setSelection(caret) : tr).scrollIntoView();
}
