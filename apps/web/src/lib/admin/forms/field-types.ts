// The chooser and native editor use one closed list of field types. A query string may select
// only one of these, while saving still passes through the core definition schema.
import type { FormField } from '@mycel/core';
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
