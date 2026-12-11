// The chooser and native editor use one closed list of field types. A query string may select
// only one of these, while saving still passes through the core definition schema.
import type { FormField } from '@mycel/core';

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
  'amount',
  'hidden',
] as const satisfies readonly FormField['type'][];

export const fieldType = (value: string | null) => fieldTypes.find((type) => type === value);

export interface OptionRow {
  origin: string;
  label: Record<string, string>;
}
