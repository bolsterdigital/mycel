// A condition in words is what a fold and a row say instead of the controls behind them, so the
// words follow the labels and the options as they are called now. Moving a field is covered with
// the definition it belongs to (lib/server/forms/editor.test.ts).
import { describe, expect, it } from 'vitest';
import type { FormField } from '@mycel/core';
import { ui } from '../../../i18n/index.js';
import { conditionText } from './field-list.js';

const fields: FormField[] = [
  {
    id: 'subject',
    name: 'subject',
    type: 'choice',
    label: { nl: 'Onderwerp', en: 'Subject' },
    required: false,
    options: [
      { value: 'sighting', label: { nl: 'Waarneming', en: 'Sighting' } },
      { value: 'other', label: { nl: 'Iets anders', en: 'Something else' } },
    ],
  },
  { name: 'email', type: 'email', label: { nl: 'E-mailadres', en: 'Email' }, required: true },
];
const words = (predicate: Parameters<typeof conditionText>[0], locale = 'nl') =>
  conditionText(predicate, { fields, t: ui(locale), locale, fallback: 'nl' });

describe('a condition in words', () => {
  it('names the field and the option in the language of the admin', () => {
    const sighting = { op: 'equals', fieldId: 'subject', value: 'sighting' } as const;
    expect(words(sighting)).toBe('Onderwerp gelijk aan Waarneming');
    expect(words(sighting, 'en')).toBe('Subject equals Sighting');
  });
  it('joins more than one, and says nothing of a value that is not compared', () => {
    expect(
      words({
        op: 'or',
        conditions: [
          { op: 'not-equals', fieldId: 'subject', value: 'other' },
          { op: 'present', fieldId: 'email' },
        ],
      })
    ).toBe('Onderwerp niet gelijk aan Iets anders of E-mailadres is ingevuld');
  });
  it('falls back to the key of a field and the value of an option that are gone', () => {
    expect(words({ op: 'equals', fieldId: 'gone', value: 'x' })).toBe('gone gelijk aan x');
    expect(words({ op: 'equals', fieldId: 'subject', value: 'gone' })).toBe(
      'Onderwerp gelijk aan gone'
    );
  });
});
