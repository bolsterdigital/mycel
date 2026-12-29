// Rebuild display values only. Saving still decodes the native controls against the stored
// definition and the original fingerprint. Never follow a posted URL.
import type { FieldDraft } from '#lib/admin/forms/field-types.js';
import { fieldRowId } from '#lib/admin/forms/field-list.js';
import { text } from '../admin/admin-actions.js';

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
  if (kind === 'preview' && id) query.set('field', id);
  if (kind === 'reorder') query.set('reorder', '1');
  // `preview:<locale>` is the one destination that chooses the language of the preview.
  const shown = kind === 'preview' ? key : preview;
  if (shown) query.set('previewLocale', shown);
  if (kind === 'settings') {
    if (id) {
      query.set('field', id);
      // Without scripting, open both groups so neither can conceal the return context.
      query.set(
        'groups',
        ['none', 'conditions', 'advanced'].includes(groups ?? '') ? groups! : 'conditions,advanced'
      );
    }
    return path + '/settings/confirmations?' + query.toString();
  }
  if (kind === 'submissions') return path + '/submissions';
  if (kind === 'inventory') return path.slice(0, path.lastIndexOf('/'));
  const anchor =
    kind === 'preview'
      ? 'public-form-preview'
      : kind === 'field' || kind === 'new'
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
