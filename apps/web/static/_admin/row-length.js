// The advice under a row while its text is typed: how many words stand beside the image or
// the title, and which line of the note says so. The rule is core's `rowLength`, with the bounds and
// the lines read from the note, and row-length.test.ts holds the two together. Rejected: showing
// the count of the last save until the next one, which contradicts the text above it.

/** The words of a text as core counts them (`wordsIn`): with a letter or a digit in them. */
export const countWords = (text) =>
  text.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;

/** Which line fits, by its name in the note's data, or null when the length is in proportion. */
export function lengthLine(words, image, min, max) {
  if (words > 0 && words < min) return image ? 'fewBesideImage' : 'fewBesideTitle';
  return image && words > max ? 'manyBesideImage' : null;
}

/** Brings one note up to date; `text` is what the editor holds, `image` whether one is chosen. */
export function updateLength(note, text, image) {
  const words = countWords(text);
  const line = lengthLine(words, image, Number(note.dataset.min), Number(note.dataset.max));
  note.hidden = !line;
  note.textContent = line ? note.dataset[line].replace('{words}', String(words)) : '';
}
