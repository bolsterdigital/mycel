// The form page with two ways to save: which button comes first in sight, and which one a key takes.
// A browser submits a form on Enter with the first submit button in the document, shown or not
// (HTML § Implicit submission), so the order below is the behaviour. The page with one way to save
// is `../ui.test.ts`; the key itself is pressed in `e2e/lib/announcement/admin.ts`.
import { createRawSnippet } from 'svelte';
import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import { FormPage } from '../index.js';

describe('FormPage with a careful second way to save', () => {
  const body = render(FormPage, {
    props: {
      title: 'New bar',
      locale: 'en',
      action: '?/publish',
      submit: 'Put on the site',
      second: { label: 'Save as draft', formaction: '?/save' },
      cancel: { href: '/admin/probe', label: 'Cancel' },
      children: createRawSnippet(() => ({ render: () => '<input name="text">' })),
    },
  }).body.replace(/<!--[^]*?-->/g, '');
  const buttons = [...body.matchAll(/<(button|a)\b([^>]*)>\s*([^<]+?)\s*</g)]
    .map(([, , attributes, label]) => ({ attributes: attributes!, label }))
    .filter(({ attributes }) => /ui-button|data-default-submit/.test(attributes));

  it('takes that way on Enter, through a button nobody sees, before the first field', () => {
    expect(buttons[0]!.label).toBe('Save as draft');
    expect(buttons[0]!.attributes).toMatch(/ hidden[ =>]?/);
    expect(buttons[0]!.attributes).toContain('formaction="?/save"');
    expect(body.indexOf('data-default-submit')).toBeLessThan(body.indexOf('name="text"'));
  });

  it('shows what the form is for first, then the careful way, then cancel', () => {
    expect(buttons.slice(1).map(({ label }) => label)).toEqual([
      'Put on the site',
      'Save as draft',
      'Cancel',
    ]);
    expect(buttons[1]!.attributes).not.toContain('formaction');
    expect(buttons[2]!.attributes).toContain('formaction="?/save"');
  });
});
