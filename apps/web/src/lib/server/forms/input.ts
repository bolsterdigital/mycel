// Native controls decode to the same typed registry inputs as HTTP and MCP. Rejected: raw JSON
// editors or trusting hidden inputs for tenant context, recipients or confirmed consent.
import {
  UseCaseError,
  pickAny,
  slugFromTitle,
  type FormDefinition,
  type FormField,
} from '@mycel/core';
import { text } from '../admin/admin-actions.js';
import type { FieldPredicate } from '@mycel/core';
import { optionRows } from './options.js';
import { localizedInput } from './localized-input.js';
export { localizedInput } from './localized-input.js';

const invalid = () => {
  throw new UseCaseError('invalid_input', 'invalid form controls');
};
export const checked = (data: FormData, key: string) => text(data, key) === 'on';
export function predicate(data: FormData, prefix: string): FieldPredicate | undefined {
  const mode = text(data, `${prefix}.mode`);
  if (!mode) return undefined;
  const atoms = Array.from({ length: 8 }, (_, i) => {
    const fieldId = text(data, `${prefix}.${i}.field`);
    if (!fieldId) return null;
    const op = text(data, `${prefix}.${i}.op`);
    if (op === 'present') return { op, fieldId } as const;
    if (op !== 'equals' && op !== 'not-equals') return invalid();
    const choice = text(data, `${prefix}.${i}.optionValue`);
    if (choice) {
      let selected: unknown;
      try {
        selected = JSON.parse(choice);
      } catch {
        return invalid();
      }
      if (
        !Array.isArray(selected) ||
        selected.length !== 2 ||
        selected[0] !== fieldId ||
        typeof selected[1] !== 'string'
      )
        return invalid();
      return { op, fieldId, value: selected[1] } as const;
    }
    const raw = text(data, `${prefix}.${i}.value`),
      type = text(data, `${prefix}.${i}.type`);
    if (type === 'boolean' && !['true', 'false'].includes(raw)) return invalid();
    if (type === 'number' && (!raw.trim() || !Number.isFinite(Number(raw)))) return invalid();
    const value = type === 'boolean' ? raw === 'true' : type === 'number' ? Number(raw) : raw;
    return { op: op as 'equals' | 'not-equals', fieldId, value };
  }).filter((x) => x !== null);
  if (!atoms.length) return invalid();
  if (mode === 'atom') return atoms.length === 1 ? atoms[0] : invalid();
  if (mode !== 'and' && mode !== 'or') return invalid();
  return { op: mode, conditions: atoms };
}
export function fieldInput(
  data: FormData,
  old?: FormField,
  fallback = 'nl',
  fields: readonly FormField[] = []
): FormField {
  const type = old?.type ?? text(data, 'type');
  const label = localizedInput(data, 'label', old?.label);
  const identity = old?.name ?? availableIdentity(pickAny(label, fallback, fallback) ?? '', fields);
  const policy = text(data, 'inactivePolicy');
  const help = localizedInput(data, 'help', old?.help);
  // An absent key follows the tenant default. An empty string stops pick() there.
  for (const [key, mode] of data) {
    if (!key.startsWith('helpMode.')) continue;
    const lang = key.slice('helpMode.'.length);
    if (mode === 'inherit' && lang !== fallback) delete help[lang];
    else if (mode === 'none' || mode === 'own')
      help[lang] = mode === 'none' ? '' : text(data, 'help.' + lang);
    else return invalid();
  }
  const field = {
    ...old,
    id: old ? old.id : identity,
    name: identity,
    type,
    label,
    help: Object.keys(help).length ? help : undefined,
    required: data.has('requiredControl') ? checked(data, 'required') : (old?.required ?? false),
    activeWhen: predicate(data, 'active'),
    requiredWhen: predicate(data, 'requiredWhen'),
    inactivePolicy: policy === 'reject' ? 'reject' : policy === 'discard' ? 'discard' : undefined,
  };
  // Only settings offered for this type change. The core validates the resulting definition.
  return {
    ...field,
    ...(['number', 'amount'].includes(type)
      ? {
          min: text(data, 'min') ? Number(text(data, 'min')) : undefined,
          max: text(data, 'max') ? Number(text(data, 'max')) : undefined,
        }
      : {}),
    // An amount's presets as typed ("10, 25, 50"; a decimal comma reads as a point); the core
    // refuses fewer than three, more than six, doubles and ones outside min and max.
    ...(type === 'amount'
      ? (() => {
          const presets = text(data, 'presets')
            .replace(/,\s+/g, ' ')
            .split(/[\s;]+/)
            .filter(Boolean)
            .map((p) => Number(p.replace(',', '.')));
          return presets.length
            ? { presets, custom: checked(data, 'custom') }
            : { presets: undefined, custom: undefined };
        })()
      : {}),
    // How often a gift may be given (MY-254), in a fixed order; once only is the default and is
    // stored as nothing, so a form that offers no choice keeps its definition and fingerprint.
    ...(type === 'amount'
      ? (() => {
          const ticked = data.getAll('intervals');
          const intervals = (['once', 'month', 'year'] as const).filter((i) => ticked.includes(i));
          return {
            intervals: intervals.length && intervals.join() !== 'once' ? intervals : undefined,
          };
        })()
      : {}),
    ...(['text', 'textarea'].includes(type)
      ? { maxLength: text(data, 'maxLength') ? Number(text(data, 'maxLength')) : undefined }
      : {}),
    ...(['email', 'phone', 'url', 'text'].includes(type)
      ? { layout: text(data, 'layout') || undefined }
      : {}),
    ...(['choice', 'multiple-choice'].includes(type)
      ? { options: optionRows(data, old, fallback) }
      : {}),
    ...(type === 'hidden' ? { value: text(data, 'hiddenValue') } : {}),
    ...(type === 'name-consent' ? { nameFieldId: text(data, 'nameFieldId') } : {}),
  } as FormField;
}
function availableIdentity(label: string, fields: readonly FormField[], first = 1): string {
  const slug = slugFromTitle(label).replaceAll('-', '_');
  const base = /^[a-z]/.test(slug) ? slug : slug ? `field_${slug}` : 'field';
  const unavailable = new Set([
    'website',
    'locale',
    'constructor',
    'prototype',
    ...fields.flatMap((field) => [field.id ?? field.name, field.name]),
  ]);
  for (let number = first; number <= unavailable.size + first; number++) {
    const suffix = number === 1 ? '' : `_${number}`;
    const identity = base.slice(0, 41 - suffix.length) + suffix;
    if (!unavailable.has(identity)) return identity;
  }
  return invalid();
}

export function updateDefinition(
  data: FormData,
  form: FormDefinition,
  fallback = 'nl'
): FormDefinition {
  const [step, stepId] = text(data, 'step').split(':');
  const command = text(data, 'command') || step,
    id = text(data, 'fieldId') || stepId;
  const fields = [...form.fields],
    index = fields.findIndex((f) => (f.id ?? f.name) === id);
  if (command === 'field') {
    if (id && index < 0) return invalid();
    const value = fieldInput(data, fields[index], fallback, fields);
    if (index >= 0) fields[index] = value;
    else fields.push(value);
  } else if (command === 'duplicate') {
    const field = fields[index];
    if (!field) return invalid();
    const identity = availableIdentity(field.name, fields, 2);
    fields.splice(index + 1, 0, { ...field, id: identity, name: identity });
  } else if (command === 'remove') {
    if (index < 0) return invalid();
    fields.splice(index, 1);
  } else if (command === 'up' || command === 'down') {
    const target = index + (command === 'up' ? -1 : 1);
    if (index < 0 || target < 0 || target >= fields.length) return invalid();
    [fields[index], fields[target]] = [fields[target]!, fields[index]!];
  } else if (command === 'settings') {
    const name = localizedInput(data, 'name', form.name);
    const kind = (text(data, 'kind') || form.kind) as FormDefinition['kind'];
    // A membership form keeps the tier it sells (MY-254 PR 4); any other kind names none.
    const { tierId, ...rest } = form;
    return {
      ...rest,
      ...(kind === 'membership' && tierId ? { tierId } : {}),
      name: Object.keys(name).length ? name : undefined,
      kind,
      list: data.has('list') ? text(data, 'list') : form.list,
      consentTextVersion: data.has('consentTextVersion')
        ? text(data, 'consentTextVersion')
        : form.consentTextVersion,
      submitLabel: localizedInput(data, 'submitLabel', form.submitLabel),
      thankYou: localizedInput(data, 'thankYou', form.thankYou),
    };
  } else return invalid();
  return { ...form, fields };
}
