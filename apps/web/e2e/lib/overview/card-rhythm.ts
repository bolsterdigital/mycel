// The rhythm and the order of an article card as they are painted: what belongs together stands
// close, a new part gets room, and a card's lower inset is wider than its sides
// (docs/architecture/frontend-quality.md § Distances). Under every card style: the section, the
// title, the summary and, on the card's lower edge, the facts, on one line across a row of cards
// whose titles differ in length. On a search result the facts stay under the title, and there the
// facts are closer to the title than the excerpt is to the facts.
// Measured between the content boxes, so an inset inside an element counts as the room it is, and
// relational, because CI's font is wider than a Mac's. Rejected: reading the declared margins (a
// gap, a margin and a padding add up to one distance a reader sees) and a test of its own (the
// run budget is full; the flows that already draw these cards call this).
import { expect, type Locator, type Page } from '@playwright/test';

interface Part {
  name: string;
  top: number;
  bottom: number;
  left: number;
}
interface CardMeasure {
  parts: Part[];
  /** From the card's edges to its text. */
  side: number;
  under: number;
}

const measure = (card: Locator): Promise<CardMeasure> =>
  card.evaluate((c) => {
    const box = c.getBoundingClientRect();
    const names = ['kicker', 'card-title', 'excerpt', 'meta'];
    const parts = [...c.querySelector('.campaign-card-text')!.children].map((el) => {
      const r = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return {
        name: names.find((n) => el.classList.contains(`overview-${n}`)) ?? el.className,
        top: r.top + parseFloat(style.paddingTop),
        bottom: r.bottom - parseFloat(style.paddingBottom),
        left: r.left,
      };
    });
    const title = parts.find((p) => p.name === 'card-title')!;
    return { parts, side: title.left - box.left, under: box.bottom - parts.at(-1)!.bottom };
  });

const between = ({ parts }: CardMeasure, above: string, below: string) =>
  parts.find((p) => p.name === below)!.top - parts.find((p) => p.name === above)!.bottom;

/** A row of cards of articles in a section, each with a summary, whose titles take a different
 *  number of lines. `framed`: the card has a surface or a line, so its text has side insets. */
export async function expectCardRhythm(page: Page, label: string, { framed }: { framed: boolean }) {
  const cards = await page.locator('.overview-cards .overview-card').all();
  const measured = await Promise.all(cards.map(measure));
  for (const card of measured) {
    expect(
      card.parts.map((p) => p.name),
      `${label}: the order of a card`
    ).toEqual(['kicker', 'card-title', 'excerpt', 'meta']);
    const facts = between(card, 'excerpt', 'meta');
    expect(between(card, 'kicker', 'card-title'), `${label}: section to title`).toBeLessThan(facts);
    expect(between(card, 'card-title', 'excerpt'), `${label}: title to summary`).toBeLessThan(
      facts
    );
    if (framed) expect(card.under, `${label}: under against beside`).toBeGreaterThan(card.side);
  }
  const ends = (name: string) =>
    measured.map(({ parts }) => parts.find((p) => p.name === name)!.bottom);
  const tops = measured.map(({ parts }) => parts.find((p) => p.name === 'meta')!.top);
  const titles = ends('card-title');
  expect(
    Math.max(...titles) - Math.min(...titles),
    `${label}: the titles take a different number of lines`
  ).toBeGreaterThan(10);
  expect(Math.max(...tops) - Math.min(...tops), `${label}: facts on one line`).toBeLessThan(1);
}

/** A search result: its facts under the title, closer to it than the excerpt is to them. */
export async function expectResultRhythm(result: Locator) {
  const card = await measure(result.locator('.overview-card'));
  expect(card.parts.map((p) => p.name).slice(0, 3)).toEqual(['card-title', 'meta', 'excerpt']);
  expect(between(card, 'card-title', 'meta')).toBeLessThan(between(card, 'meta', 'excerpt'));
}
