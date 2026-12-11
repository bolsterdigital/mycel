// A row carries its original position, never a submitted integration value. Unsaved row
// operations return a fresh editor draft and leave the stored definition's fingerprint alone.
import { pickAny, slugFromTitle, UseCaseError, type FormField } from '@mycel/core';
import { text } from '../admin/admin-actions.js';
import { localizedInput } from './localized-input.js';

import type { OptionRow } from '#lib/admin/forms/field-types.js';

function previousOptions(field?: FormField) {
  return field && 'options' in field ? field.options : [];
}

function invalid(): never {
  throw new UseCaseError('invalid_input', 'invalid choice rows');
}

function submittedRows(data: FormData, old?: FormField): OptionRow[] {
  const previous = previousOptions(old);
  const origins = data.getAll('origin');
  const used = new Set<number>();
  if (origins.length > 50) return invalid();
  return origins.map((origin, position) => {
    if (typeof origin !== 'string') return invalid();
    const index = Number(origin);
    const option = origin === '' ? undefined : previous[index];
    if (origin && (!option || String(index) !== origin || used.has(index))) return invalid();
    if (option) used.add(index);
    return { origin, label: localizedInput(data, `option.${position}`, option?.label) };
  });
}

export function optionRows(data: FormData, old: FormField | undefined, fallback: string) {
  const previous = previousOptions(old);
  const used = new Set(previous.map((option) => option.value));
  return submittedRows(data, old).flatMap(({ origin, label }) => {
    const original = origin === '' ? undefined : previous[Number(origin)];
    if (!original && !Object.keys(label).length) return [];
    if (original) return [{ value: original.value, label }];
    const stem = slugFromTitle(pickAny(label, fallback, fallback) ?? '') || 'option';
    let value = stem;
    for (let suffix = 2; used.has(value); suffix++) value = `${stem}-${suffix}`;
    used.add(value);
    return [{ value, label }];
  });
}

export function editOptionRows(data: FormData, old?: FormField): OptionRow[] {
  const rows = submittedRows(data, old);
  const [command, indexText] = text(data, 'optionStep').split(':');
  if (command === 'add' && rows.length < 50) {
    return [...rows, { origin: '', label: {} }];
  }
  const index = Number(indexText);
  if (!Number.isInteger(index) || !rows[index]) return invalid();
  if (command === 'remove') {
    rows.splice(index, 1);
    return rows;
  }
  if (command !== 'up' && command !== 'down') return invalid();
  const target = index + (command === 'up' ? -1 : 1);
  if (!rows[target]) return invalid();
  [rows[index], rows[target]] = [rows[target]!, rows[index]!];
  return rows;
}
