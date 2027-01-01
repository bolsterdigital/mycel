// What changed between two texts, in words: the revision screen marks the words that went and the
// words that came, with a few unchanged ones around them so a reader finds the place. Paragraphs
// are matched first and words only inside the ones that differ, so a sentence added in paragraph
// three does not disturb the other twenty. Rejected: a diff library (ADR 008 policy 1: this is
// one table and a walk back through it), and letters instead of words, which marks half words.

export interface Segment {
  kind: 'same' | 'removed' | 'added';
  text: string;
}
/** One place in the text that changed, with its surroundings. */
export type Passage = Segment[];

/** Unchanged words kept on each side of a change. */
const AROUND = 8;
/** Above this many comparisons a passage is shown as replaced whole; it was rewritten anyway. */
const MAX_CELLS = 4_000_000;

type Step = { kind: Segment['kind']; value: string };

/** The longest common subsequence of `a` and `b` as steps, what went before what came. */
function steps(a: readonly string[], b: readonly string[]): Step[] {
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (
    end < a.length - start &&
    end < b.length - start &&
    a[a.length - 1 - end] === b[b.length - 1 - end]
  )
    end++;
  const [x, y] = [a.slice(start, a.length - end), b.slice(start, b.length - end)];
  const as = (kind: Step['kind'], values: readonly string[]) =>
    values.map((value): Step => ({ kind, value }));
  return [
    ...as('same', a.slice(0, start)),
    ...(x.length * y.length > MAX_CELLS ? [...as('removed', x), ...as('added', y)] : middle(x, y)),
    ...as('same', a.slice(a.length - end)),
  ];
}

function middle(x: readonly string[], y: readonly string[]): Step[] {
  const width = y.length + 1;
  const common = new Uint32Array((x.length + 1) * width);
  for (let i = x.length - 1; i >= 0; i--)
    for (let j = y.length - 1; j >= 0; j--)
      common[i * width + j] =
        x[i] === y[j]
          ? common[(i + 1) * width + j + 1]! + 1
          : Math.max(common[(i + 1) * width + j]!, common[i * width + j + 1]!);
  const out: Step[] = [];
  let [i, j] = [0, 0];
  while (i < x.length || j < y.length) {
    if (i < x.length && j < y.length && x[i] === y[j]) {
      out.push({ kind: 'same', value: x[i]! });
      i++;
      j++;
    } else if (
      j >= y.length ||
      (i < x.length && common[(i + 1) * width + j]! >= common[i * width + j + 1]!)
    )
      out.push({ kind: 'removed', value: x[i++]! });
    else out.push({ kind: 'added', value: y[j++]! });
  }
  return out;
}

/** Words with the break between two paragraphs as a word of its own. */
const wordsOf = (paragraphs: readonly string[]): string[] =>
  paragraphs.flatMap((p, i) => [...(i ? ['\n'] : []), ...p.split(/\s+/).filter(Boolean)]);

/** Neighbouring words of one kind as one segment, and a long unchanged stretch as its edges. */
function passageOf(list: readonly Step[]): Passage {
  const runs: { kind: Step['kind']; words: string[] }[] = [];
  for (const { kind, value } of list) {
    const last = runs.at(-1);
    if (last?.kind === kind) last.words.push(value);
    else runs.push({ kind, words: [value] });
  }
  return runs.map(({ kind, words }, i) => {
    const [first, last] = [i === 0, i === runs.length - 1];
    const keep = (first ? 0 : AROUND) + (last ? 0 : AROUND);
    const shown =
      kind !== 'same' || words.length <= keep + 1
        ? words
        : [
            ...(first ? [] : words.slice(0, AROUND)),
            '…',
            ...(last ? [] : words.slice(words.length - AROUND)),
          ];
    return { kind, text: shown.join(' ').replace(/ ?\n ?/g, '\n') };
  });
}

/** The passages that differ between two texts, each given as its paragraphs; none when equal. */
export function changedPassages(before: readonly string[], after: readonly string[]): Passage[] {
  const passages: Passage[] = [];
  let [went, came]: [string[], string[]] = [[], []];
  const close = () => {
    if (went.length || came.length) passages.push(passageOf(steps(wordsOf(went), wordsOf(came))));
    [went, came] = [[], []];
  };
  for (const { kind, value } of steps(before, after)) {
    if (kind === 'same') close();
    else (kind === 'removed' ? went : came).push(value);
  }
  close();
  return passages;
}
