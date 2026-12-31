// The line someone was writing on, kept across a save. Saving posts the form and comes back as a
// new page, which lands at a block: in a long text that is far from the line, and the caret is
// gone. So a save remembers which field had the focus, where its caret was and how high that line
// stood in the window, and the page that comes back puts all three back (edit-screen.js calls it).
// Only the place is kept, never the words, in this tab, for one return. Without a script, or when
// the line cannot be found again, the page lands at the block as before.
// Rejected: the scroll position alone, as folds and notices above the line differ after a save, and
// saving in the background, which every script of the edit screen would have to follow.

const KEY = 'mycel.save-place';

/** Every line of an editor's document that can hold a caret, in order. */
const linesOf = (doc) => {
  const lines = [];
  doc.descendants((node, pos) => {
    if (node.isTextblock) lines.push({ from: pos + 1, size: node.content.size });
  });
  return lines;
};
const shown = (element) => element.getClientRects().length > 0;
const namesakes = (form, name) => [...form.elements].filter((control) => control.name === name);

/** The control that posts a field: an editor writes to the hidden input before it. */
const controlOf = (field) =>
  field.matches('.ProseMirror') ? field.closest('.writing')?.previousElementSibling : field;

/**
 * Whether a save returns to this element. Not a dialog's field, as the dialog is closed then, nor a
 * combobox, which would open its list on getting the focus.
 */
export const isField = (element) =>
  element instanceof HTMLElement &&
  !element.closest('dialog') &&
  (element.matches('.ProseMirror')
    ? !!element.editor && !!controlOf(element)?.name
    : element.matches(
        'textarea[name], select[name], input[name]:not([type="hidden"], [type="submit"], [role="combobox"])'
      ));

/** Where the caret's line is in the window, or the field itself when it has no lines to tell. */
const boxOf = (field) =>
  field.editor
    ? field.editor.view.coordsAtPos(field.editor.state.selection.head)
    : field.getBoundingClientRect();

/** The caret as the return can find it, or null when a whole card is selected instead of text. */
const caretOf = (field) => {
  if (!field.editor) return { start: field.selectionStart, end: field.selectionEnd };
  const { doc, selection } = field.editor.state;
  const lines = linesOf(doc);
  const line = lines.findIndex(
    ({ from, size }) => selection.head >= from && selection.head <= from + size
  );
  return line < 0 ? null : { line, of: lines.length, offset: selection.head - lines[line].from };
};

/** Drops what an earlier save kept: this submit goes somewhere else. */
export function forget() {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // No storage in this browser, so nothing is kept either.
  }
}

/** Remembers the line of `field` for the return of this save. */
export function keep(form, field) {
  forget();
  if (!field || !isField(field) || !shown(field)) return;
  const caret = caretOf(field);
  if (!caret) return;
  // Also when the line was scrolled out of the window: the page then stands where it was all the same.
  const { top } = boxOf(field);
  const control = controlOf(field);
  const { name } = control;
  const nth = namesakes(form, name).indexOf(control);
  const place = { path: location.pathname, name, nth, top, ...caret };
  try {
    sessionStorage.setItem(KEY, JSON.stringify(place));
  } catch {
    // The page lands at the block then.
  }
}

const recall = () => {
  try {
    const place = JSON.parse(sessionStorage.getItem(KEY) ?? 'null');
    const saved = new URLSearchParams(location.search).has('saved');
    return saved && place?.path === location.pathname ? place : null;
  } catch {
    return null;
  }
};

/**
 * After a save: puts the caret back and returns what moves its line to where it stood, or null when
 * there is nothing to return to. `reveal` opens a block.
 */
export function giveBack(form, reveal) {
  const place = recall();
  forget();
  const control = place && namesakes(form, place.name)[place.nth];
  if (!control) return null;
  const field =
    control.type === 'hidden' ? control.nextElementSibling?.querySelector('.ProseMirror') : control;
  if (!field || !isField(field)) return null;
  const { editor } = field;
  const lines = editor && linesOf(editor.state.doc);
  // Someone else's change was merged in: the count no longer says which line it was.
  if (lines && lines.length !== place.of) return null;
  // The block it is in was open, so it opens again. Any other fold says its state while it is closed
  // (the description of an image), and comes back as the server drew it.
  const closed = field.closest('details:not([open])');
  if (closed?.matches('.ui-block-card-fold')) reveal(closed);
  if (!shown(field)) return null;
  if (editor) {
    const { from, size } = lines[place.line];
    editor.commands.setTextSelection(from + Math.min(place.offset, size));
    editor.view.focus();
  } else {
    field.focus({ preventScroll: true });
    if (typeof place.start === 'number') field.setSelectionRange(place.start, place.end);
  }
  return () => scrollBy({ top: boxOf(field).top - place.top, behavior: 'instant' });
}
