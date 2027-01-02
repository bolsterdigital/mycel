// Rebuild display values only. Saving still decodes the native controls against the stored
// definition and the original fingerprint. Never follow a posted URL.
import type { FormDefinition } from '@mycel/core';
import type { FieldDraft } from '#lib/admin/forms/field-types.js';
import { FIELD_GROUPS, fieldGroups, fieldRowId } from '#lib/admin/forms/field-list.js';
import { text } from '../admin/admin-actions.js';
import { updateDefinition } from './input.js';

/** Settings as text in which the order of keys and the line ends of a post do not count. */
export const canonical = (settings: object) =>
  JSON.stringify(settings, (_, value: unknown) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)))
      : value
  ).replaceAll('\\r\\n', '\\n');

/**
 * Whether leaving this field loses nothing, so the next one opens without a question: saving it
 * would give the stored definition back, or it is a new field nobody typed in. Input that cannot be
 * saved counts as a change. Rejected: a flag from the page's script, which a page without it lacks.
 */
export function untouched(data: FormData, form: FormDefinition, fallback: string): boolean {
  if (!text(data, 'fieldId')) {
    const typed = /^(label|help|option\.\d+)\.|^(min|max|maxLength|presets|hiddenValue|required)$/;
    return (
      text(data, 'type') !== 'name-consent' &&
      ![...data].some(([key, value]) => typed.test(key) && value !== '') &&
      !text(data, 'active.mode') &&
      !text(data, 'requiredWhen.mode')
    );
  }
  const same = new FormData();
  for (const [key, value] of data) if (key !== 'step') same.append(key, value);
  same.set('command', 'field');
  try {
    return canonical(updateDefinition(same, form, fallback)) === canonical(form);
  } catch {
    return false;
  }
}

export function fieldDraft(data: FormData): FieldDraft {
  const values = Object.fromEntries(
    [...data].filter((pair): pair is [string, string] => typeof pair[1] === 'string')
  );
  const length = Number(values.maxLength);
  return {
    values,
    intervals: data.getAll('intervals').map(String),
    rows: data.getAll('origin').map((origin, i) => {
      const prefix = 'option.' + i + '.';
      return {
        origin: String(origin),
        label: Object.fromEntries(
          Object.entries(values)
            .filter(([k]) => k.startsWith(prefix))
            .map(([k, v]) => [k.slice(prefix.length), v])
        ),
      };
    }),
    destination: text(data, 'leave') || text(data, 'step'),
    invalidLength:
      !!values.maxLength && (!Number.isInteger(length) || length < 1 || length > 10000),
    failed: false,
  };
}

export function fieldDestination(
  destination: string,
  path: string,
  id: string,
  preview: string,
  labelLocale?: string,
  groups?: string
) {
  const [kind, key = ''] = destination.split(':');
  const query = new URLSearchParams();
  if (kind === 'field') query.set('field', key);
  if (kind === 'new') query.set('newField', key);
  if (kind === 'reorder') query.set('reorder', '1');
  if (preview) query.set('previewLocale', preview);
  if (kind === 'settings') {
    if (id) {
      query.set('field', id);
      // Without scripting, open every group so none can conceal the return context.
      query.set('groups', fieldGroups(groups) ?? FIELD_GROUPS.join());
    }
    return path + '/settings/confirmations?' + query.toString();
  }
  if (kind === 'general') return path + '#form-settings';
  const anchor =
    kind === 'field' || kind === 'new'
      ? labelLocale
        ? 'edit-label-' + labelLocale
        : 'edit-field'
      : kind === 'reorder'
        ? 'form-reorder-done'
        : kind === 'close' && id
          ? fieldRowId(id)
          : kind === 'close'
            ? 'form-add-field'
            : 'form-fields';
  return path + '?' + query.toString() + '#' + anchor;
}
