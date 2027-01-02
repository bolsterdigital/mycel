// Adjacent moves can only invert the dependency between the two neighbours. The core still
// validates the whole definition on every save, including a move from a stale browser tab.
import { pickAny, type FieldPredicate, type FormField } from '@mycel/core';
import type { ui } from '../../../i18n/index.js';

export type Direction = 'up' | 'down';

/** What stands behind a fold in the panel of a field, in its order there. */
export const FIELD_GROUPS = ['conditions', 'size', 'advanced'] as const;

/** The folds a post or an address says are open ("conditions,size", or "none"), when it names only
 *  those there are. */
export const fieldGroups = (value: string | null | undefined) =>
  value === 'none' ||
  value?.split(',').every((group) => (FIELD_GROUPS as readonly string[]).includes(group))
    ? value
    : undefined;

export const fieldKey = (field: FormField) => field.id ?? field.name;
export const fieldRowId = (key: string) => `form-field-${key}`;
export const fieldMoveId = (key: string, direction: Direction) => `${fieldRowId(key)}-${direction}`;

export function conditionAtoms(predicate: FormField['activeWhen']) {
  return predicate ? ('conditions' in predicate ? predicate.conditions : [predicate]) : [];
}

/**
 * A condition in words, "Subject equals Sighting": beside a field in the list, and as the line that
 * says how things stand under a fold. A field or an option that is gone shows its key.
 */
export function conditionText(
  predicate: FieldPredicate,
  {
    fields,
    t,
    locale,
    fallback,
  }: { fields: readonly FormField[]; t: ReturnType<typeof ui>; locale: string; fallback: string }
): string {
  const join = 'conditions' in predicate ? t(`admin.forms.conditionJoin.${predicate.op}`) : '';
  return conditionAtoms(predicate)
    .map((atom) => {
      const source = fields.find((field) => fieldKey(field) === atom.fieldId);
      const option =
        source && 'options' in source && 'value' in atom
          ? source.options.find((item) => item.value === atom.value)
          : undefined;
      return [
        (source && (pickAny(source.label, locale, fallback) ?? source.name)) || atom.fieldId,
        t(`admin.forms.${atom.op}`).toLocaleLowerCase(locale),
        ...('value' in atom
          ? [
              option
                ? (pickAny(option.label, locale, fallback) ?? option.value)
                : String(atom.value),
            ]
          : []),
      ].join(' ');
    })
    .join(` ${join} `);
}

export function fieldMove(fields: FormField[], index: number, direction: Direction) {
  const offset = direction === 'up' ? -1 : 1;
  const neighbour = fields[index + offset];
  const field = fields[index];
  if (!neighbour || !field) return null;
  const earlier = offset < 0 ? neighbour : field;
  const later = offset < 0 ? field : neighbour;
  const blocked =
    (later.type === 'name-consent' && later.nameFieldId === fieldKey(earlier)) ||
    [later.activeWhen, later.requiredWhen].some((predicate) =>
      conditionAtoms(predicate).some((atom) => atom.fieldId === fieldKey(earlier))
    );
  return { earlier, later, blocked };
}

export function fieldListHref(path: string, preview: string, reorder = false, moved?: string) {
  const query = new URLSearchParams();
  if (preview) query.set('previewLocale', preview);
  if (reorder) query.set('reorder', '1');
  if (moved) query.set('moved', moved);
  return path + '?' + query;
}
