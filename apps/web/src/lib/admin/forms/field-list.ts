// Adjacent moves can only invert the dependency between the two neighbours. The core still
// validates the whole definition on every save, including a move from a stale browser tab.
import type { FormField } from '@mycel/core';

export type Direction = 'up' | 'down';

export const fieldKey = (field: FormField) => field.id ?? field.name;
export const fieldRowId = (key: string) => `form-field-${key}`;
export const fieldMoveId = (key: string, direction: Direction) => `${fieldRowId(key)}-${direction}`;

export function conditionAtoms(predicate: FormField['activeWhen']) {
  return predicate ? ('conditions' in predicate ? predicate.conditions : [predicate]) : [];
}

export function fieldMove(fields: FormField[], index: number, direction: Direction) {
  const offset = direction === 'up' ? -1 : 1;
  const neighbour = fields[index + offset];
  const field = fields[index];
  if (!neighbour || !field) return null;
  const earlier = offset < 0 ? neighbour : field;
  const later = offset < 0 ? field : neighbour;
  const blocked = [later.activeWhen, later.requiredWhen].some((predicate) =>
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
