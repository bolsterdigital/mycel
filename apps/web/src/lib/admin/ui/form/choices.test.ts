// A long Choices list as the server sends it: the chosen first, and above the box the search
// and the line that names them, at the size they keep when choices.js starts. What that script does
// is tested in the browser (e2e/lib/people/choices.ts), and that nothing moves by the geometry test
// of e2e/ui-gate.spec.ts. Out of ui.test.ts, which is at its ceiling (scripts/gates/file-size).
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import { Choices } from '../index.js';

const options = Array.from({ length: 9 }, (_, i) => ({ value: `a${i}`, label: `Naam ${i}` }));
/** The markup without Svelte's hydration markers. */
const list = (selected: string[] = [], shown = options, first?: string[]) =>
  render(Choices, {
    props: {
      id: 'author',
      name: 'authorIds',
      legend: 'Auteurs',
      locale: 'nl',
      type: 'checkbox',
      searchable: true,
      options: shown,
      selected,
      ...(first ? { first } : {}),
    },
  }).body.replace(/<!--[^]*?-->/g, '');
const order = (out: string) => [...out.matchAll(/value="(a\d)"/g)].map((m) => m[1]);

describe('a searchable Choices', () => {
  it('leaves a short list as it is', () => {
    const out = list(['a7'], options.slice(0, 8));
    expect(out).not.toMatch(/data-choice-picker|<script/);
    expect(order(out)[0]).toBe('a0');
  });

  it('puts the chosen first, keeping the order within both parts', () => {
    const out = list(['a5', 'a2']);
    expect(order(out)).toEqual(['a2', 'a5', 'a0', 'a1', 'a3', 'a4', 'a6', 'a7', 'a8']);
    expect(out).toMatch(/value="a2" checked/);
  });

  it('leaves a box ticked before the screen started on the row the server gave it', () => {
    const out = list(['a5', 'a7'], options, ['a5']);
    expect(order(out)).toEqual(['a5', 'a0', 'a1', 'a2', 'a3', 'a4', 'a6', 'a7', 'a8']);
    expect(out).toMatch(/value="a7" checked/);
  });

  it('gives the search its place before the script enables it, and never posts it', () => {
    const out = list();
    expect(out).not.toMatch(/data-choice-tools[^>]* hidden/);
    const search = /<input[^>]*type="search"[^>]*>/.exec(out)?.[0];
    expect(search).toContain('data-choice-search');
    expect(search).toContain(' disabled');
    expect(search).not.toContain('name=');
  });

  it('names the chosen in the first HTML, and shows no line without a choice', () => {
    const line = (selected: string[]) =>
      /<p[^>]*data-choice-chosen[^]*?<\/p>/.exec(list(selected))?.[0];
    expect(line(['a5', 'a2'])).toMatch(/Gekozen: <span[^>]*>Naam 2, Naam 5</);
    expect(line(['a5', 'a2'])).not.toMatch(/^<p[^>]* hidden/);
    expect(line([])).toMatch(/^<p[^>]* hidden/);
  });
});
