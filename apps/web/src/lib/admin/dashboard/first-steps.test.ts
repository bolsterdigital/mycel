// The block with the first steps as a member gets it: six links with their state in words, the
// hoster's page about a step as a link of its own that names the step, and one button to put the
// block away. Its layout at 320 CSS px and 200% text is measured over the catalogue
// (e2e/ui-gate.spec.ts) and on a filled site (e2e/lib/starter/first-steps.ts).

import { expect, it } from 'vitest';
import { render } from 'svelte/server';
import { FirstStep } from '@mycel/core';
import FirstSteps from './FirstSteps.svelte';

const block = (manual: string | null, done: readonly FirstStep[] = [], locale = 'nl') => {
  const steps = FirstStep.options.map((step) => ({
    ...{ step, done: done.includes(step), href: `/${step}` },
    manual: manual && `${manual}/${step}`,
  }));
  return render(FirstSteps, { props: { steps, locale } })
    .body.replace(/<!--[^]*?-->/g, '')
    .replace(/\s+/g, ' ');
};

it('is an ordered list of links that say how far each step is, and how many are done', () => {
  const out = block(null, ['view', 'branding']);
  expect(out).toMatch(/>Eerste stappen<\/h2> <p[^>]*>2 van 6 klaar<\/p>/);
  expect(out.match(/<ol/g)).toHaveLength(1);
  const rows = [...out.matchAll(/<li[^>]*>.*?<\/li>/g)].map(([row]) => ({
    href: /<a[^>]* href="([^"]*)"/.exec(row)![1],
    icons: [...row.matchAll(/#icon-([a-z-]+)"/g)].map(([, name]) => name),
    text: row
      .replace(/<[^>]*>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
  }));
  expect(rows).toHaveLength(6);
  expect(rows[1]).toEqual({
    href: '/branding',
    icons: ['circle-check', 'chevron-right'],
    text: 'Zet jullie logo en kleuren erin Klaar. Ze staan daarna op elke pagina.',
  });
  expect(rows[4]).toEqual({
    href: '/team',
    icons: ['circle', 'chevron-right'],
    text: 'Nodig een collega uit Nog te doen. Wie je uitnodigt, krijgt een mail om in te loggen.',
  });
  // Without a manual no row has a second link.
  expect(out.match(/<a /g)).toHaveLength(6);
  expect(out).toMatch(/<form method="post" action="\?\/hideSteps"><button[^>]*>Verberg dit blok</);
});

it('links to the manual beside each row, by the name of the step, in a new tab', () => {
  const out = block('https://docs.example.org', [], 'en');
  expect(out.match(/<a /g)).toHaveLength(12);
  const [manual] = /<a[^>]*href="https:\/\/docs\.example\.org\/team"[^>]*>[^<]*<\/a>/.exec(out)!;
  expect(manual).toContain('aria-label="Guide: Invite a colleague"');
  expect(manual).toContain('target="_blank"');
  expect(manual).toContain('aria-describedby="new-tab"');
  expect(manual).toMatch(/>Guide<\/a>$/);
});
