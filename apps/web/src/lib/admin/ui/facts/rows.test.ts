// Component tests of Rows, Row and ActionLine (admin-patterns.md, Rows in a card and Action line):
// rendered with `svelte/server`, as the admin serves it. That their card falls away inside another outline is
// measured in the browser (e2e/lib/admin/outline.ts). A file of its own: ui.test.ts is at its ceiling.
import { describe, expect, it } from 'vitest';
import { createRawSnippet, type Component } from 'svelte';
import { render } from 'svelte/server';
import { ActionLine, Row, Rows } from '../index.js';

const text = (html: string) => createRawSnippet(() => ({ render: () => `<b>${html}</b>` }));
const html = <P extends Record<string, unknown>>(component: Component<P>, props: P) =>
  render(component as Component<Record<string, unknown>>, { props }).body.replace(
    /<!--[^]*?-->/g,
    ''
  );

describe('Rows', () => {
  it('is a list, ordered when the order says something', () => {
    expect(html(Rows, { children: text('x') })).toBe('<ul class="ui-rows"><b>x</b></ul>');
    expect(html(Rows, { ordered: true, children: text('x') })).toMatch(/^<ol class="ui-rows">/);
  });
});

describe('Row', () => {
  it('puts what it is first, then its state, then the time', () => {
    const out = html(Row, { children: text('Mail'), state: text('Waiting'), time: text('14:02') });
    expect(out).toMatch(
      /^<li class="ui-row"><span class="ui-row-what"><b>Mail<\/b><\/span><span class="ui-row-state"><b>Waiting<\/b><\/span><span class="ui-row-time"><b>14:02<\/b><\/span>/
    );
  });
  it('leaves out a state or time the row does not have', () => {
    expect(html(Row, { children: text('Mail') })).not.toMatch(/ui-row-(state|time)/);
  });
  it('holds anything as a block and carries the attributes of its row', () => {
    const out = html(Row, { block: true, id: 'step-dns', children: text('DNS') });
    expect(out).toMatch(/^<li id="step-dns" class="ui-row block"><b>DNS<\/b>\s*<\/li>$/);
  });
});

describe('ActionLine', () => {
  it('is a sentence with one outlined link, whose label says where it goes', () => {
    const out = html(ActionLine, {
      href: '/clear',
      action: 'Clear them',
      children: text('4 left'),
    });
    expect(out.replaceAll(/\s+/g, ' ')).toMatch(
      /^<div class="ui-action-line"><p><b>4 left<\/b><\/p> <a class="ui-button secondary" href="\/clear">Clear them<\/a><\/div>$/
    );
  });
});
