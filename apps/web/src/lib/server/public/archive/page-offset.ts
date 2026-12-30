// `?offset=` of a page of cards: only the starts the page itself links to exist, so a visitor cannot
// make a new address per number. Rejected: rounding to a page (two addresses with one content).
import { refuse } from '../../http/refuse.js';

const FURTHEST = 100_000;

export function pageOffset(url: URL, size: number): number {
  const text = url.searchParams.get('offset') ?? '0';
  if (!/^\d{1,7}$/.test(text)) refuse(404);
  const offset = Number(text);
  if (offset > FURTHEST || offset % size !== 0) refuse(404);
  return offset;
}
