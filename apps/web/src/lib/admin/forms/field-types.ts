// The chooser and native editor use one closed list of field types. A query string may select
// only one of these, while saving still passes through the core definition schema.
import type { FormDefinition, FormField } from '@mycel/core';
import type { IconName } from '../ui/icons.js';

export const fieldTypes = [
  'text',
  'textarea',
  'email',
  'phone',
  'url',
  'number',
  'date',
  'choice',
  'multiple-choice',
  'checkbox',
  'consent',
  'name-consent',
  'amount',
  'hidden',
] as const satisfies readonly FormField['type'][];

/** The types a form can still take. `campaign`: whether a campaign has this form, since only then can
 *  a visitor let their name show (ADR 049). */
export const availableTypes = (form: FormDefinition, campaign: boolean) => {
  const has = (type: FormField['type']) => form.fields.some((field) => field.type === type);
  return fieldTypes.filter(
    (type) =>
      type !== 'email' &&
      !(type === 'consent' && has('consent')) &&
      !(type === 'name-consent' && (!campaign || has('name-consent'))) &&
      !(type === 'amount' && form.kind === 'donation')
  );
};

export const fieldIcons = {
  text: 'type',
  textarea: 'text',
  email: 'mail',
  phone: 'phone',
  url: 'link',
  number: 'hash',
  date: 'calendar',
  choice: 'square-chevron-down',
  'multiple-choice': 'list-checks',
  checkbox: 'square-check',
  consent: 'shield',
  'name-consent': 'circle-user',
  amount: 'euro',
  hidden: 'eye-off',
} as const satisfies Record<(typeof fieldTypes)[number], IconName>;

export interface OptionRow {
  origin: string;
  label: Record<string, string>;
}

// A refused post can contain incomplete predicates and untranslated rows. Keep the controls,
// since a validated FormField cannot represent these intermediate states.
export interface FieldDraft {
  values: Record<string, string>;
  intervals: string[];
  rows: OptionRow[];
  destination: string;
  invalidLength: boolean;
  failed: boolean;
}
