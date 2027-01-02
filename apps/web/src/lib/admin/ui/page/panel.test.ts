// The panel beside a list: what a screen reader and a page without styles get. Whether head, foot
// and list stay in sight is measured in a browser (`besideTheList` in e2e/lib/forms/builder.ts).
import { createRawSnippet } from 'svelte';
import { render } from 'svelte/server';
import { expect, it } from 'vitest';
import { Panel, PanelPage } from '../index.js';

const html = (text: string) => createRawSnippet(() => ({ render: () => `<p>${text}</p>` }));

it('names the panel after the open item and keeps close, fields and save in that order', () => {
  const { body } = render(Panel, {
    props: {
      id: 'item',
      kind: 'Text',
      title: 'Name',
      close: html('CLOSE'),
      foot: html('SAVE'),
      children: html('FIELDS'),
    },
  });
  expect(body).toMatch(/<section id="item"[^>]* aria-labelledby="item-title"/);
  expect(body).toContain('<h2 id="item-title">Name</h2>');
  expect(body).toMatch(/CLOSE[^]*FIELDS[^]*SAVE/);
});

it('puts the list before the panel, and is a plain page when nothing is open', () => {
  const open = render(PanelPage, { props: { panel: html('PANEL'), children: html('LIST') } }).body;
  expect(open).toContain('ui-panel-page');
  expect(open).toMatch(/LIST[^]*PANEL/);
  const closed = render(PanelPage, { props: { children: html('LIST') } }).body;
  expect(closed).not.toContain('ui-panel');
  expect(closed).toContain('LIST');
});
