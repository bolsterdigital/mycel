export function countWords(text: string): number;
export function lengthLine(
  words: number,
  image: boolean,
  min: number,
  max: number
): 'fewBesideImage' | 'fewBesideTitle' | 'manyBesideImage' | null;
export function updateLength(note: HTMLElement, text: string, image: boolean): void;
