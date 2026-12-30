// Component test of the admin's fold (admin-patterns.md, Fold), rendered with `svelte/server` as
// the admin serves it. That no screen has a `<details>` of its own is scripts/gates/web-rules.test.mjs;
// its look at 320 CSS px and 200% text is measured over the catalogue (e2e/ui-gate.spec.ts).
import { describe, expect, it } from 'vitest';
import { createRawSnippet, type ComponentProps } from 'svelte';
import { render } from 'svelte/server';
import { Fold } from '../index.js';

const text = (html: string) => createRawSnippet(() => ({ render: () => `<span>${html}</span>` }));
const html = (props: ComponentProps<typeof Fold>) =>
  render(Fold, { props }).body.replace(/<!--[^]*?-->/g, '');

describe('Fold', () => {
  it('is a native details with a chevron, its label and how things stand', () => {
    const out = html({
      id: 'address',
      label: 'Change address',
      current: 'about-us',
      open: true,
      class: 'hook',
      children: text('FIELD'),
    });
    expect(out).toMatch(/^<details id="address" open(="")? class="ui-fold surface hook">/);
    expect(out).toMatch(
      /<summary><svg[^>]*>.*?<\/svg><span>Change address<\/span><span class="ui-fold-current">about-us<\/span><\/summary>/
    );
    expect(out).toContain('<div class="ui-fold-body"><span>FIELD</span></div>');
  });
  it('says nothing of a state there is not, and starts closed', () => {
    const out = html({ label: 'Details', children: text('x') });
    expect(out).not.toContain('ui-fold-current');
    expect(out).not.toMatch(/^<details[^>]* open/);
  });
  it('looks like a button where it makes something new', () => {
    const out = html({ label: 'New list', button: 'primary', children: text('FORM') });
    expect(out).toMatch(
      /^<details class="ui-create">\s*<summary class="ui-button primary">New list/
    );
  });
});
