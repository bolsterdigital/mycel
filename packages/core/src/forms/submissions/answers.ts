// One readable form of an answer for mail, the submissions screens and the CSV file: the label of
// a choice, yes or no for a tick, in the language asked for. Values stay stored as keys, because
// conditions, connector feeds and a later change of a label depend on them. Rejected: every reader
// looking up labels itself, which left `ja-ik-ben-er-online-bij` in all of them.
import { pickAny } from '../../i18n/locale.js';
import { t } from '../../i18n/index.js';
import type { FieldValue, FormField } from '../fields.js';

/** `field` is absent on a submission from before definitions were kept with it. */
export function answerText(
  field: FormField | undefined,
  value: FieldValue | null | undefined,
  locale: string,
  separator = ', '
): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'boolean') return t(locale, value ? 'forms.answer.yes' : 'forms.answer.no');
  const label = (key: string): string => {
    const option =
      field && 'options' in field ? field.options.find((o) => o.value === key) : undefined;
    return (option && pickAny(option.label, locale)) ?? key;
  };
  return Array.isArray(value) ? value.map(label).join(separator) : label(String(value));
}

/**
 * Every answer a visitor gave, one per line, in the order of the form. An empty optional answer
 * and a hidden field, which the visitor never saw, are left out.
 */
export function answerLines(
  fields: readonly FormField[],
  values: Readonly<Record<string, FieldValue>>,
  locale: string
): string {
  return fields
    .flatMap((field) => {
      if (field.type === 'hidden' || !Object.hasOwn(values, field.name)) return [];
      const text = answerText(field, values[field.name], locale);
      if (!text) return [];
      const label = pickAny(field.label, locale) ?? field.name;
      return [
        `${label}${/[:?]$/.test(label) ? '' : ':'}${text.includes('\n') ? '\n' : ' '}${text}`,
      ];
    })
    .join('\n');
}
