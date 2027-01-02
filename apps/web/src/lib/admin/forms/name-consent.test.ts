// The box that asks to show a first name (ADR 049), as the site and the form builder serve it: a
// visitor never finds it ticked, and an editor cannot make it required and has to say which field
// holds the name.
import { describe, expect, it, vi } from 'vitest';
import { render } from 'svelte/server';
import type { FormDefinition, FormField } from '@mycel/core';
import Form from '../../blocks/Form.svelte';
import { toRenderForm } from '../../blocks/render-form.js';
import { fieldInput } from '../../server/forms/input.js';
import Definition from './Definition.svelte';
import FieldEditor from './FieldEditor.svelte';
import { fieldMove } from './field-list.js';
import { availableTypes } from './field-types.js';

// The editor reads only the address of the page, which no test server gives it.
vi.mock('$app/state', () => ({ page: { url: new URL('http://localhost/') } }));

const name: FormField = {
  id: 'first',
  name: 'first_name',
  type: 'text',
  label: { nl: 'Voornaam' },
  required: false,
};
const box: FormField = {
  id: 'show',
  name: 'show_name',
  type: 'name-consent',
  label: { nl: 'Toon mijn voornaam' },
  required: false,
  nameFieldId: 'first',
};
const form = (fields: FormField[], kind: FormDefinition['kind'] = 'petition') =>
  ({
    id: '00000000-0000-4000-8000-000000000001',
    kind,
    list: 'news',
    fields,
    submitLabel: { nl: 'Teken' },
    thankYou: { nl: 'Dank' },
    consentTextVersion: 'v1',
    minFillSeconds: 3,
  }) as FormDefinition;
const shared = { locale: 'nl', fallback: 'nl', locales: ['nl'], version: 'v', previewLocale: 'nl' };

it('stands empty on the site, and ticked only after the visitor’s own post', () => {
  const definition = form([name, box]);
  const html = (values?: Record<string, string>) =>
    render(Form, {
      props: {
        form: toRenderForm({ form: definition }, 'nl', 'nl')!,
        variant: 'default',
        width: 'content',
        model: { locale: 'nl', copy: {} as never },
        state: values ? { formId: definition.id, values, errors: [] } : null,
      },
    } as never).body.match(/<input[^>]*name="show_name"[^>]*>/)![0];
  expect(html()).toContain('type="checkbox"');
  expect(html()).not.toMatch(/checked|required/);
  expect(html({ show_name: 'on' })).toContain('checked');
});

describe('the form builder', () => {
  const list = (fields: FormField[], campaign: boolean, nameMissing = false) =>
    render(Definition, {
      props: {
        ...shared,
        form: form(fields),
        available: availableTypes(form(fields), campaign),
        editable: true,
        selected: null,
        editing: false,
        nameMissing,
        reorder: false,
        moved: null,
        moveError: null,
      },
    }).body;
  const email: FormField = { name: 'email', type: 'email', label: { nl: 'E' }, required: true };

  it('offers the box once, and only on the form of a campaign', () => {
    const offer = 'newField=name-consent';
    expect(list([email, name], true)).toContain(offer);
    expect(list([email, name], false)).not.toContain(offer);
    expect(list([email, name, box], true)).not.toContain(offer);
  });

  it('asks for a text field first when there is none', () => {
    const body = list([email], true, true);
    expect(body).toContain('Voeg eerst een tekstveld toe');
  });

  it('proposes the words, asks which field holds the name, and has no “required”', () => {
    const editor = (kind: FormDefinition['kind']) =>
      render(FieldEditor, {
        props: { ...shared, form: form([email, name], kind), index: 2, type: 'name-consent' },
      } as never).body;
    expect(editor('petition')).toContain('Laat mijn voornaam zien op de site');
    expect(editor('donation')).toContain('Laat mijn voornaam en het bedrag zien op de site');
    expect(editor('petition')).toMatch(/<select[^>]*name="nameFieldId"/);
    expect(editor('petition')).not.toMatch(/name="required(When\.mode|Control)?"/);
  });

  it('saves the chosen field, ignores a posted “required”, and keeps the name before the box', () => {
    const data = new FormData();
    for (const [key, value] of Object.entries({
      type: 'name-consent',
      'label.nl': 'Toon mijn voornaam',
      nameFieldId: 'first',
      required: 'on',
    }))
      data.set(key, value);
    expect(fieldInput(data)).toMatchObject({ nameFieldId: 'first', required: false });
    expect(fieldMove([name, box], 0, 'down')?.blocked).toBe(true);
  });
});
