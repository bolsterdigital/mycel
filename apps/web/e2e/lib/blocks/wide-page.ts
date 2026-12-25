// What a page in the frame layout holds beside its rows (docs/architecture/content-layout.md § Page
// layouts): the opening, headings, loose text, a list of cards, quotes, questions and calls to action. Every
// part starts on the frame or on the start of its right half, the tops of an opening and a band are
// level at the capitals, and the distance after each part is one of two. rows.ts publishes these
// parts after its rows and calls the check on every theme and width it opens.
// Rejected: a page and a test of its own, for which the run budget has no room, and reading the
// expected distance from the stylesheet's selectors, which would agree with any mistake in them:
// `AFTER` says in words which distance follows which part.
import { BLOCK_DEFINITIONS as DEFS, type Block } from '@mycel/core';
import { expect, type Page } from '@playwright/test';

const both = (nl: string, en: string) => ({ nl, en });
const prose = (...paragraphs: string[]) => ({
  type: 'doc',
  content: paragraphs.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })),
});
const part = (id: string, type: Block['type'], props: object) =>
  ({ id: `part-${id}`, type, version: DEFS[type].version, props }) as Block;
const text = (id: string, nl: string, en: string) =>
  part(id, 'rich-text', { content: both(prose(nl) as never, prose(en) as never) });
const heading = (id: string, nl: string, en: string) => part(id, 'heading', { text: both(nl, en) });
const cta = (id: string, props: object) =>
  part(id, 'cta', {
    title: both('Doe mee op vrijdag', 'Join us on Friday'),
    body: both('Vanaf acht uur staat de oven aan.', 'The oven is on from eight.'),
    actions: ['Kom bakken', 'Word donateur'].map((label) => ({
      label: both(label, label),
      target: { kind: 'url', url: 'https://example.org/' },
    })),
    ...props,
  });

export const WIDE_LEAD = both(
  'Wij zijn een vereniging van buren die samen bakken, repareren en elkaar helpen.',
  'We are an association of neighbours who bake, repair and help each other.'
);

export const PARTS: Block[] = [
  heading('news', 'Wat er speelt', 'What is going on'),
  text('intro', 'Het laatste uit de buurt.', 'The latest from the neighbourhood.'),
  part('cards', 'overview', { source: 'article', layout: 'cards', width: 'wide', limit: '3' }),
  text('all', 'Alle berichten staan in het archief.', 'Every post is in the archive.'),
  heading('long', 'Vrijwilligersvergoeding en verzekeringen', 'Volunteers and their insurance'),
  text('beside', 'Wie meehelpt, is verzekerd.', 'Everyone who helps is insured.'),
  part('quote', 'quote', {
    text: both('Je hoeft niets te kunnen.', 'You need no skills.'),
    attribution: { name: 'Fatima el Amrani' },
    variant: 'pullquote',
    width: 'wide',
  }),
  text('loose', 'Er is altijd koffie.', 'There is always coffee.'),
  part('running', 'quote', {
    text: both('Het brood is een middel.', 'The bread is a means.'),
    attribution: { name: 'Jan de Boer' },
  }),
  // Its width and alignment belong to the reading layout.
  cta('middle', { variant: 'card', width: 'content', align: 'end' }),
  part('questions', 'faq', {
    title: both('Veelgestelde vragen', 'Frequently asked questions'),
    entries: ['Moet ik lid zijn?', 'Kan ik eerst komen kijken?'].map((question) => ({
      question: both(question, question),
      answer: both(prose('Nee hoor.') as never, prose('Not at all.') as never),
    })),
  }),
  text('after', 'Tot vrijdag.', 'See you on Friday.'),
  cta('last', { variant: 'band', width: 'wide', align: 'center' }),
];

/** The distance after each part: `group` before another subject, `inside` within one. */
const AFTER = {
  news: 'inside',
  intro: 'inside',
  cards: 'inside',
  all: 'group',
  long: 'inside',
  beside: 'group',
  quote: 'group',
  loose: 'inside',
  running: 'group',
  middle: 'group',
  questions: 'group',
  after: 'group',
} as const;

const measure = (page: Page) =>
  page.evaluate(() => {
    const main = document.querySelector<HTMLElement>('main.page')!;
    /** A custom property as the page resolves it, in px. */
    const px = (value: string, of: 'width' | 'height') => {
      const probe = document.createElement('div');
      probe.style.cssText = `position:absolute;${of}:${value}`;
      main.append(probe);
      const size = probe.getBoundingClientRect()[of];
      probe.remove();
      return size;
    };
    const box = (element: Element | null) => {
      if (!element) return null;
      const { left, right, top, bottom, width } = element.getBoundingClientRect();
      const size = parseFloat(getComputedStyle(element).fontSize);
      return { left, right, top, bottom, width, size };
    };
    const rail = document.createElement('div');
    rail.className = 'width-frame';
    main.append(rail);
    const frame = rail.getBoundingClientRect();
    rail.remove();
    const second = frame.left + px('var(--half)', 'width') + px('var(--half-gap)', 'width');
    const parts = [...main.querySelectorAll<HTMLElement>(':scope > [id^="block-part-"]')];
    return {
      frame: { left: frame.left, right: frame.right },
      second,
      screen: main.getBoundingClientRect(),
      group: px('var(--row-space)', 'height'),
      inside: px('var(--row-inner)', 'height'),
      title: box(main.querySelector('.page-opening > h1'))!,
      lead: box(main.querySelector('.page-opening .lead'))!,
      parts: parts.map((element) => ({
        name: element.id.replace('block-part-', ''),
        ...box(element)!,
        band: element.classList.contains('cta'),
        // What the eye sees start: the element itself, or what stands in its band.
        starts: (element.classList.contains('cta') || element.classList.contains('quote-pullquote')
          ? [...element.children]
          : [element]
        ).map((child) => child.getBoundingClientRect().left),
        heading: box(element.querySelector(':scope > h2')),
        body: box(element.querySelector(':scope > p')),
        actions: box(element.querySelector(':scope > .actions')),
        question: box(element.querySelector(':scope > :is(h2, h3):has(+ .answer)')),
        next: element.nextElementSibling?.getBoundingClientRect().top ?? null,
      })),
      footer: box(document.querySelector('.site-footer')),
    };
  });

export async function expectWidePage(page: Page, width: number, label: string) {
  const m = await measure(page);
  const beside = width >= 1024;
  const near = (a: number, b: number) => Math.abs(a - b) <= 1;

  expect(near(m.title.left, m.frame.left), `${label}: title on the frame`).toBe(true);
  expect(near(m.lead.left, beside ? m.second : m.frame.left), `${label}: lead on its line`).toBe(
    true
  );
  if (beside)
    expect(Math.abs(m.title.top - m.lead.top), `${label}: title level with the lead`).toBeLessThan(
      2
    );
  else expect(m.lead.top, `${label}: lead under the title`).toBeGreaterThan(m.title.bottom);

  expect(m.group, `${label}: two distances`).toBeGreaterThan(2 * m.inside);
  expect(m.parts.map((p) => p.name)).toEqual([...Object.keys(AFTER), 'last']);
  for (const p of m.parts) {
    const at = `${label}: ${p.name}`;
    for (const left of p.starts)
      expect(
        near(left, m.frame.left) || (beside && near(left, m.second)),
        `${at} starts on a line, not at ${left}`
      ).toBe(true);
    if (p.name !== 'last') {
      const expected = m[AFTER[p.name as keyof typeof AFTER]];
      expect(p.next! - p.bottom, `${at}: distance to the next part`).toBeCloseTo(expected, 0);
    }
    if (!p.band) continue;
    expect(p.width, `${at} fills the screen`).toBeCloseTo(m.screen.width, 0);
    expect(near(p.heading!.left, m.frame.left), `${at}: title on the frame`).toBe(true);
    for (const own of [p.body!, p.actions!])
      expect(near(own.left, beside ? m.second : m.frame.left), `${at}: text on its line`).toBe(
        true
      );
    if (beside) expect(Math.abs(p.heading!.top - p.body!.top), `${at}: level`).toBeLessThan(2);
    else expect(p.body!.top, `${at}: text under its title`).toBeGreaterThan(p.heading!.bottom);
  }
  const last = m.parts.at(-1)!;
  expect(m.footer!.top, `${label}: the last band meets the footer`).toBeCloseTo(last.bottom, 0);
  // A question is smaller than the title of its list at every width, also on a phone.
  const { heading: list, question } = m.parts.find((p) => p.name === 'questions')!;
  expect(question!.size / list!.size, `${label}: question under its title`).toBeLessThan(0.8);
  const size = (name: string) => m.parts.find((p) => p.name === name)!.size;
  if (width === 1440) {
    expect(size('news') / size('intro'), `${label}: heading over text`).toBeGreaterThanOrEqual(2);
    expect(m.title.size, `${label}: title over heading`).toBeGreaterThan(1.4 * size('news'));
  }
}
