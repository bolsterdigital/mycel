// The letters that stand in for a portrait nobody uploaded: the first name's and the
// surname's. A surname starts at its first word with a capital, so "van der" and "el" are passed
// over, and the second half of a double name ("Kooijman-van den Heuvel") does not count. A name in
// a script without capitals takes its first and last word. Decorative: the name stands beside it.
// Rejected: the first letter of every word, which gives "JvdM".
const LETTER = /[\p{L}\p{N}]\p{M}*/u;

export function initials(name: string): string {
  const words = name
    .replace(/-\p{Ll}.*$/u, '')
    .split(/\s+/)
    .filter((word) => LETTER.test(word));
  const [first, ...rest] = words;
  if (!first) return '';
  const last = rest.filter((word) => /^\P{L}*\p{Lu}/u.test(word)).at(-1) ?? rest.at(-1);
  return [first, last]
    .map((word) => word?.match(LETTER)?.[0] ?? '')
    .join('')
    .toLocaleUpperCase();
}
