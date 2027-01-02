// Native predicate decoding is typed and bounded; locale edits preserve unoffered locales.
import { fieldDraft, fieldDestination, untouched } from './draft.js';
import { describe, it, expect } from 'vitest';
import { fieldInput, predicate, localizedInput, updateDefinition } from './input.js';
import { FormDefinition, type FormField } from '@mycel/core';
import { conditionalProbeForm } from '@mycel/core/testing';
const data = (values: Record<string, string>) => {
  const form = new FormData();
  for (const [k, v] of Object.entries(values)) form.set(k, v);
  return form;
};
describe('native form authoring input', () => {
  it('reads an amount’s presets as typed, with a decimal comma, and drops them when empty', () => {
    const amount = (presets: string, custom?: string) =>
      fieldInput(
        data({
          type: 'amount',
          id: 'amount',
          name: 'amount',
          'label.nl': 'Bedrag',
          presets,
          ...(custom ? { custom } : {}),
        })
      );
    expect(amount('10, 25, 50', 'on')).toMatchObject({ presets: [10, 25, 50], custom: true });
    expect(amount('5;12,50 20')).toMatchObject({ presets: [5, 12.5, 20], custom: false });
    expect(amount('')).toMatchObject({ presets: undefined, custom: undefined });
    // Not a list the core accepts: it refuses the field when the definition is saved.
    expect(Number.isNaN((amount('10,25,50') as { presets: number[] }).presets[0])).toBe(true);
  });
  it('retains boolean and numeric comparisons, and refuses ambiguous values', () => {
    const values = {
      'when.mode': 'and',
      'when.0.field': 'consent',
      'when.0.op': 'equals',
      'when.0.type': 'boolean',
      'when.0.value': 'true',
      'when.1.field': 'amount',
      'when.1.op': 'not-equals',
      'when.1.type': 'number',
      'when.1.value': '5',
    };
    expect(predicate(data(values), 'when')).toEqual({
      op: 'and',
      conditions: [
        { op: 'equals', fieldId: 'consent', value: true },
        { op: 'not-equals', fieldId: 'amount', value: 5 },
      ],
    });
    expect(() => predicate(data({ ...values, 'when.0.value': 'yes' }), 'when')).toThrow();
    expect(() => predicate(data({ ...values, 'when.mode': 'atom' }), 'when')).toThrow();
  });
  it('preserves all untouched locales and the stable id on a rename', () => {
    expect(
      localizedInput(data({ 'label.nl': 'Nieuw', 'label.en': 'New' }), 'label', { de: 'Alt' })
    ).toEqual({ de: 'Alt', nl: 'Nieuw', en: 'New' });
    const form = conditionalProbeForm('01900000-0000-7000-8000-00000000f000');
    const field = form.fields[0]!;
    const value = updateDefinition(
      data({
        command: 'field',
        fieldId: field.id ?? field.name,
        id: 'forged',
        name: 'new_email',
        type: 'text',
        required: 'on',
        'label.en': 'Address',
      }),
      form
    );
    expect(value.fields[0]?.id).toBe(field.id);
    expect(value.fields[0]?.name).toBe(field.name);
    expect(value.fields[0]?.type).toBe(field.type);
    expect(FormDefinition.safeParse(value).success).toBe(true);
  });
  it('generates identities and preserves option values when relabelling or reordering', () => {
    const form = conditionalProbeForm('01900000-0000-7000-8000-00000000f000');
    const submission = data({
      command: 'field',
      type: 'choice',
      'label.fr': 'Équipe',
      'label.en': 'Team',
      'option.0.fr': 'Équipe A',
      'option.1.fr': 'Équipe A',
    });
    submission.append('origin', '');
    submission.append('origin', '');
    const added = updateDefinition(submission, form, 'fr');
    const first = added.fields.at(-1)!;
    expect(first).toMatchObject({
      name: 'equipe',
      id: 'equipe',
      options: [{ value: 'equipe-a' }, { value: 'equipe-a-2' }],
    });
    const edit = data({
      command: 'field',
      type: 'amount',
      fieldId: 'equipe',
      'label.fr': 'Lieu',
      'option.0.fr': 'Deuxième',
      'option.1.fr': 'Première',
    });
    edit.append('origin', '1');
    edit.append('origin', '0');
    expect(updateDefinition(edit, added, 'fr').fields.at(-1)).toMatchObject({
      name: 'equipe',
      id: 'equipe',
      type: 'choice',
      label: { fr: 'Lieu', en: 'Team' },
      options: [
        { value: 'equipe-a-2', label: { fr: 'Deuxième' } },
        { value: 'equipe-a', label: { fr: 'Première' } },
      ],
    });
    edit.append('origin', '1');
    expect(() => updateDefinition(edit, added, 'fr')).toThrow();
  });
  it('edits definition names without losing unoffered locales or configuration', () => {
    const form = {
      ...conditionalProbeForm('01900000-0000-7000-8000-00000000f000'),
      name: { de: 'Kontakt', en: 'Old' },
    };
    const value = updateDefinition(
      data({
        command: 'settings',
        kind: form.kind,
        list: form.list,
        consentTextVersion: form.consentTextVersion,
        'name.nl': 'Contact',
        'name.en': 'Contact us',
        'submitLabel.en': form.submitLabel.en!,
        'thankYou.en': form.thankYou.en!,
      }),
      form
    );
    expect(value.name).toEqual({ de: 'Kontakt', nl: 'Contact', en: 'Contact us' });
    expect(value.fields).toEqual(form.fields);
    expect(value.id).toBe(form.id);
    expect(value.minFillSeconds).toBe(form.minFillSeconds);
  });
  it('keeps the tier of a membership form and drops it for any other kind (MY-254 PR 4)', () => {
    const tierId = '01900000-0000-7000-8000-0000000000a1';
    const form = {
      ...conditionalProbeForm('01900000-0000-7000-8000-00000000f000'),
      kind: 'membership' as const,
      tierId,
    };
    const settings = (kind: string) =>
      updateDefinition(
        data({
          command: 'settings',
          kind,
          list: form.list,
          consentTextVersion: form.consentTextVersion,
          'submitLabel.en': form.submitLabel.en!,
          'thankYou.en': form.thankYou.en!,
        }),
        form
      );
    expect(settings('membership')).toMatchObject({ kind: 'membership', tierId });
    expect(settings('contact').tierId).toBeUndefined();
  });
});

it('keeps refused controls independent of validation and never redirects to posted copy', () => {
  const post = data({
    version: 'before',
    'help.en': 'Unsaved',
    'active.mode': 'atom',
    'active.0.value': 'incomplete',
    maxLength: '-1',
    'option.0.nl': 'Anders',
    'option.1.en': 'Other',
    leave: 'field:email',
  });
  post.append('origin', '1');
  post.append('origin', '');
  expect(() => predicate(post, 'active')).toThrow();
  expect(fieldDraft(post)).toMatchObject({
    values: {
      version: 'before',
      'help.en': 'Unsaved',
      'active.0.value': 'incomplete',
      maxLength: '-1',
    },
    invalidLength: true,
    rows: [
      { origin: '1', label: { nl: 'Anders' } },
      { origin: '', label: { en: 'Other' } },
    ],
  });
  for (const value of ['', '1', '10000', '10001', '0', '0.5']) {
    post.set('maxLength', value);
    expect(fieldDraft(post).invalidLength).toBe(!['', '1', '10000'].includes(value));
  }
  expect(fieldDestination('https://outside.test', '/forms/id', 'naam', 'nl')).toBe(
    '/forms/id?previewLocale=nl#form-fields'
  );
  expect(fieldDestination('settings', '/forms/id', 'naam', 'nl', 'nl', 'size,advanced')).toBe(
    '/forms/id/settings/confirmations?previewLocale=nl&field=naam&groups=size%2Cadvanced'
  );
  expect(fieldDestination('settings', '/forms/id', 'naam', 'nl', 'nl', 'x')).toContain(
    'groups=conditions%2Csize%2Cadvanced'
  );
});

it('reads an empty help text as following the default language, and keeps one left empty on purpose', () => {
  const field = fieldInput(
    data({
      type: 'text',
      'label.nl': 'Naam',
      'help.nl': 'Bron',
      'help.de': 'Quelle',
      'help.en': '',
    })
  );
  expect(field.help).toEqual({ nl: 'Bron', de: 'Quelle' });
  const edit = (stored: FormField, en: string) => fieldInput(data({ 'help.en': en }), stored).help;
  expect(edit(field, 'New')).toEqual({ nl: 'Bron', de: 'Quelle', en: 'New' });
  const silent = { ...field, help: { nl: 'Bron', en: '' } };
  expect(edit(silent, '')).toEqual({ nl: 'Bron', en: '' });
  expect(edit(silent, 'New')).toEqual({ nl: 'Bron', en: 'New' });
});

describe('leaving a field', () => {
  const form = {
    fields: [
      { name: 'email', type: 'email', label: { nl: 'E' }, required: true },
      {
        required: false,
        type: 'textarea',
        name: 'zag',
        label: { en: 'Seen', nl: 'Gezien' },
        help: { nl: 'Regel een\nregel twee', en: '' },
        activeWhen: { op: 'present', fieldId: 'email' },
      },
    ],
  } as unknown as FormDefinition;
  const shown = {
    fieldId: 'zag',
    type: 'textarea',
    leave: 'field:email',
    'label.nl': 'Gezien',
    'label.en': 'Seen',
    'help.nl': 'Regel een\r\nregel twee',
    'help.en': '',
    requiredControl: '1',
    'active.mode': 'atom',
    'active.0.field': 'email',
    'active.0.op': 'present',
    inactivePolicy: '',
    maxLength: '',
  };
  const lost = (change: Record<string, string>) =>
    !untouched(data({ ...shown, ...change }), form, 'nl');

  it('asks nothing when the field is as it was stored', () => {
    expect(lost({})).toBe(false);
    expect(lost({ leave: '', step: 'remove:email' })).toBe(false);
  });
  it('asks after any change, also one that cannot be saved', () => {
    expect(lost({ 'label.en': 'Spotted' })).toBe(true);
    expect(lost({ required: 'on' })).toBe(true);
    expect(lost({ 'active.mode': '' })).toBe(true);
    expect(lost({ 'active.0.field': '' })).toBe(true);
    expect(lost({ fieldId: 'gone' })).toBe(true);
  });
  it('asks about a new field once something is typed in it', () => {
    const fresh = { fieldId: '', 'label.nl': '', 'label.en': '', 'help.nl': '', 'active.mode': '' };
    expect(lost(fresh)).toBe(false);
    expect(lost({ ...fresh, 'label.nl': 'Naam' })).toBe(true);
    expect(lost({ ...fresh, 'option.0.nl': 'Ja' })).toBe(true);
    expect(lost({ ...fresh, required: 'on' })).toBe(true);
    // Its words are proposed, so they are in the form before anyone typed.
    expect(lost({ ...fresh, type: 'name-consent' })).toBe(true);
  });
});
