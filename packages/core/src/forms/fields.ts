// Typed fields and bounded predicates share one server vocabulary. References only point back
// in definition order, so invalid or discarded input cannot activate a later field or consent.
// Rejected: evaluating predicates over the raw browser payload or accepting arbitrary expressions.
import { z } from 'zod';
import { localized } from '../i18n/locale.js';
import { EmailAddress } from '../util/email.js';

const PHONE_PATTERN = /^\+?[\d\s().-]{3,40}$/;
const NUMBER_PATTERN = /^[+-]?(?:\d+\.?\d*|\.\d+)$/;
// A web address starts with its scheme, written out, and holds no space or control character.
// Spelled without the `i` flag because the enhancement script compiles it flagless.
const URL_PATTERN = /^[Hh][Tt][Tt][Pp][Ss]?:\/\/[^\s\u0000-\u001f\u007f]+$/;

/** The longest web address a URL field accepts, in characters after trimming. */
export const URL_MAX_LENGTH = 2000;

/**
 * Whether `text` is a web address a visitor may leave in a URL field: `http:` or `https:` with
 * `//` written out, at most `URL_MAX_LENGTH` characters, and parseable. A visitor decides the
 * value, so `javascript:`, `data:` and the like never pass, and nothing is normalised: the value
 * is kept as typed. Rejected: adding `https://` to a bare host, which would store what nobody typed.
 */
const validUrl = (text: string): boolean =>
  text.length <= URL_MAX_LENGTH && URL_PATTERN.test(text) && URL.canParse(text);

export function fieldPattern(type: string): string | undefined {
  return type === 'email'
    ? z.regexes.email.source
    : type === 'phone'
      ? PHONE_PATTERN.source
      : type === 'url'
        ? URL_PATTERN.source
        : ['number', 'amount'].includes(type)
          ? NUMBER_PATTERN.source
          : undefined;
}

const FieldId = z.string().regex(/^[a-z][a-z0-9_-]{0,63}$/);
/** A positive amount in whole cents. */
const Amount = z
  .number()
  .positive()
  .max(1_000_000)
  .refine((n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-7, 'two decimals at most');

/** The name under which an amount field with presets posts its own amount. */
export const otherAmountName = (name: string): string => `${name}-other`;

/** An explicit choice in the picker, independent of the legacy free amount input. */
export const CUSTOM_AMOUNT_CHOICE = 'other';
export const customAmountName = (name: string): string => `${name}-custom`;

/** How often a gift is given (MY-254): once, or every month or year by mandate. */
export const GiftInterval = z.enum(['once', 'month', 'year']);
export type GiftInterval = z.infer<typeof GiftInterval>;

/** The name under which an amount field with `intervals` posts the chosen one. */
export const intervalName = (name: string): string => `${name}-interval`;

/**
 * The interval a visitor chose on `field`: the posted one when the field offers it, the first
 * offered when nothing was posted, null for anything else. Without `intervals` a gift is once.
 */
export function chosenInterval(
  field: { name: string; intervals?: readonly GiftInterval[] | undefined },
  raw: Readonly<Record<string, FieldValue>>
): GiftInterval | null {
  const offered = field.intervals ?? ['once'];
  const posted = raw[intervalName(field.name)];
  if (posted === undefined || posted === '') return offered[0]!;
  return typeof posted === 'string' && (offered as readonly string[]).includes(posted)
    ? (posted as GiftInterval)
    : null;
}
const Atom = z.discriminatedUnion('op', [
  z.object({
    op: z.enum(['equals', 'not-equals']),
    fieldId: FieldId,
    value: z.union([z.string().max(4000), z.boolean(), z.number().finite()]),
  }),
  z.object({ op: z.literal('present'), fieldId: FieldId }),
]);
export const FieldPredicate = z.union([
  Atom,
  z.object({ op: z.enum(['and', 'or']), conditions: z.array(Atom).min(1).max(8) }),
]);
export type FieldPredicate = z.infer<typeof FieldPredicate>;

const common = {
  id: FieldId.optional(), // Legacy definitions acquire their original name as their stable id.
  name: z
    .string()
    .regex(/^[a-z][a-z0-9_]{0,40}$/)
    .refine(
      (s) => !['formId', 'locale', 'website', '__proto__', 'constructor', 'prototype'].includes(s)
    ),
  label: localized(z.string().min(1).max(4000)),
  help: localized(z.string().max(4000)).optional(),
  required: z.boolean(),
  activeWhen: FieldPredicate.optional(),
  requiredWhen: FieldPredicate.optional(),
  inactivePolicy: z.enum(['discard', 'reject']).optional(),
};
const option = z.object({ value: z.string().min(1).max(100), label: localized(z.string().min(1)) });
const options = z
  .array(option)
  .min(1)
  .max(50)
  .refine((a) => new Set(a.map((o) => o.value)).size === a.length);
// Only short text controls can share a compact row. Missing layout keeps the original order
// and full-width rows, including in stored definitions from before layouts existed.
const textLayout = z.enum(['compact', 'half']).optional();
export const FormField = z.discriminatedUnion('type', [
  z.object({ ...common, type: z.literal('email'), layout: textLayout }),
  // A web address (MY-319 PR 2), validated by `validUrl`; its length is fixed, not configurable.
  z.object({ ...common, type: z.literal('url'), layout: textLayout }),
  z.object({
    ...common,
    type: z.enum(['text', 'phone']),
    layout: textLayout,
    maxLength: z.number().int().min(1).max(10000).optional(),
  }),
  z.object({
    ...common,
    type: z.literal('textarea'),
    maxLength: z.number().int().min(1).max(10000).optional(),
  }),
  z.object({
    ...common,
    type: z.literal('number'),
    min: z.number().finite().optional(),
    max: z.number().finite().optional(),
  }),
  z.object({
    ...common,
    type: z.literal('amount'),
    min: z.number().finite().optional(),
    max: z.number().finite().optional(),
    /**
     * Amounts to choose from, in the field's unit (euros, two decimals at most), offered as radio
     * buttons. Without them the field is one free input.
     */
    presets: z.array(Amount).min(3).max(6).optional(),
    /**
     * With presets: whether the visitor may choose their own amount. The picker posts `other`
     * and `<name>-custom`. Legacy clients can still post `<name>-other` to override a preset.
     */
    custom: z.boolean().optional(),
    /**
     * On a donation form: how often the visitor may give, in the order offered, the first chosen
     * by default (MY-254). Posted as `<name>-interval`; absent means once only. Monthly and
     * yearly start a subscription, so they exist only where Mycel charges (brief choice 16).
     */
    intervals: z
      .array(GiftInterval)
      .min(1)
      .max(3)
      .refine((a) => new Set(a).size === a.length)
      .optional(),
  }),
  z.object({ ...common, type: z.literal('date') }),
  z.object({ ...common, type: z.enum(['choice', 'multiple-choice']), options }),
  z.object({ ...common, type: z.enum(['checkbox', 'consent']) }),
  // The consent to show a first name on the site (ADR 049): never demanded, and about the text
  // field it names. A type of its own, so nothing that looks for the list's consent finds it.
  z.object({
    ...common,
    type: z.literal('name-consent'),
    required: z.literal(false),
    nameFieldId: FieldId,
  }),
  z.object({ ...common, type: z.literal('hidden'), value: z.string().max(4000) }),
]);
export type FormField = z.infer<typeof FormField>;
export const fieldId = (field: FormField): string => field.id ?? field.name;
export const FieldValue = z.union([
  z.string().max(10000),
  z.boolean(),
  z.number().finite(),
  z.array(z.string().max(100)).max(50),
]);
export type FieldValue = z.infer<typeof FieldValue>;

export function predicateMatches(
  predicate: FieldPredicate,
  values: Readonly<Record<string, FieldValue>>
): boolean {
  if ('conditions' in predicate)
    return predicate.op === 'and'
      ? predicate.conditions.every((p) => predicateMatches(p, values))
      : predicate.conditions.some((p) => predicateMatches(p, values));
  if (!Object.hasOwn(values, predicate.fieldId)) return false;
  const value = values[predicate.fieldId];
  // Missing/inactive/invalid never satisfies not-equals either.
  if (value === undefined) return false;
  if (predicate.op === 'present')
    return value !== '' && value !== false && (!Array.isArray(value) || value.length > 0);
  const equal = Array.isArray(value)
    ? value.includes(String(predicate.value))
    : value === predicate.value;
  return predicate.op === 'equals' ? equal : !equal;
}

/** Broken references, type mismatches and cycles are refused before a definition is usable. */
export function validFieldReferences(fields: FormField[]): boolean {
  const prior = new Map<string, FormField>();
  const names = new Set<string>();
  for (const field of fields) {
    if (prior.has(fieldId(field)) || names.has(field.name)) return false;
    if (
      'min' in field &&
      field.min !== undefined &&
      field.max !== undefined &&
      field.min > field.max
    )
      return false;
    if (field.type === 'amount' && field.presets) {
      if (new Set(field.presets).size !== field.presets.length) return false;
      if (field.presets.some((p) => outside(field, p))) return false;
    }
    if (field.type === 'name-consent') {
      if (field.requiredWhen || prior.get(field.nameFieldId)?.type !== 'text') return false;
    }
    for (const predicate of [field.activeWhen, field.requiredWhen]) {
      if (!predicate) continue;
      if (!validPredicateReferences(predicate, [...prior.values()])) return false;
    }
    prior.set(fieldId(field), field);
    names.add(field.name);
  }
  return true;
}

/** Shared typed references; action predicates may read validated active consent as a boolean. */
export function validPredicateReferences(
  predicate: FieldPredicate,
  fields: readonly FormField[],
  allowConsent = false
): boolean {
  for (const atom of 'conditions' in predicate ? predicate.conditions : [predicate]) {
    const target = fields.find((f) => fieldId(f) === atom.fieldId);
    if (!target || target.type === 'hidden' || (!allowConsent && target.type === 'consent'))
      return false;
    // Nothing may depend on whether someone lets their name show (ADR 049 rule 2).
    if (target.type === 'name-consent') return false;
    if (atom.op === 'present') continue;
    const kind = ['checkbox', 'consent'].includes(target.type)
      ? 'boolean'
      : ['number', 'amount'].includes(target.type)
        ? 'number'
        : 'string';
    if (typeof atom.value !== kind) return false;
    if ('options' in target && !target.options.some((o) => o.value === atom.value)) return false;
  }
  return true;
}

const outside = (field: { min?: number | undefined; max?: number | undefined }, n: number) =>
  (field.min !== undefined && n < field.min) || (field.max !== undefined && n > field.max);

function amountInput(field: FormField, raw: Record<string, FieldValue>) {
  const choice = raw[field.name];
  if (field.type !== 'amount' || !field.presets || field.custom === false)
    return { input: choice, custom: false, explicit: false };
  if (choice === CUSTOM_AMOUNT_CHOICE) {
    const amount = raw[customAmountName(field.name)];
    return {
      input: typeof amount === 'string' ? amount.replace(',', '.') : amount,
      custom: true,
      explicit: true,
    };
  }
  const legacy = raw[otherAmountName(field.name)];
  return typeof legacy === 'string' && legacy.trim() !== ''
    ? { input: legacy, custom: true, explicit: false }
    : { input: choice, custom: false, explicit: false };
}

/** One pass in dependency order; predicates consume only earlier validated, active values. */
export function evaluateFields(fields: readonly FormField[], raw: Record<string, FieldValue>) {
  const values: Record<string, FieldValue> = {};
  const byId: Record<string, FieldValue> = {};
  const errors: { field: string; message: string }[] = [];
  const activeFieldIds: string[] = [],
    requiredFieldIds: string[] = [],
    discardedFieldIds: string[] = [];
  let email = '';
  let consent = false;
  let nameConsent: { field: string; nameField: string } | null = null;
  for (const field of fields) {
    const id = fieldId(field);
    if (field.activeWhen && !predicateMatches(field.activeWhen, byId)) {
      const inactive = raw[field.name];
      if (inactive !== undefined) {
        discardedFieldIds.push(id);
        if (
          field.inactivePolicy === 'reject' &&
          inactive !== '' &&
          !(Array.isArray(inactive) && inactive.length === 0)
        )
          errors.push({ field: field.name, message: 'forms.error.inactive' });
      }
      continue;
    }
    activeFieldIds.push(id);
    const required =
      field.required || !!(field.requiredWhen && predicateMatches(field.requiredWhen, byId));
    if (required) requiredFieldIds.push(id);
    const amount = amountInput(field, raw);
    const input = field.type === 'hidden' ? field.value : amount.input;
    const text = typeof input === 'string' ? input.trim() : '';
    let value: FieldValue | undefined;
    let error: string | undefined;
    if (field.type === 'checkbox' || field.type === 'consent' || field.type === 'name-consent') {
      value = input === true || input === 'on' || input === 'true' || input === '1';
      if (
        input !== undefined &&
        ![true, false, 'on', 'true', 'false', '1', '0', ''].includes(input as string | boolean)
      )
        error = 'forms.error.value';
      else if (required && !value)
        error = field.type === 'consent' ? 'forms.error.consent.required' : 'forms.error.required';
    } else if (field.type === 'multiple-choice') {
      const choices = Array.isArray(input) ? input : text ? [text] : [];
      value = [...new Set(choices)];
      if (input !== undefined && typeof input !== 'string' && !Array.isArray(input))
        error = 'forms.error.value';
      else if (required && !value.length) error = 'forms.error.required';
      else if (choices.some((v) => !field.options.some((o) => o.value === v)))
        error = 'forms.error.value';
    } else if (input !== undefined && typeof input !== 'string' && typeof input !== 'number') {
      error = 'forms.error.value';
    } else if (!text && typeof input !== 'number') {
      if (required || amount.explicit) error = 'forms.error.required';
    } else if (field.type === 'email') {
      const parsed = EmailAddress.safeParse(text);
      if (parsed.success) value = parsed.data;
      else error = 'forms.error.email.invalid';
    } else if (field.type === 'number' || field.type === 'amount') {
      const number =
        typeof input === 'number' ? input : NUMBER_PATTERN.test(text) ? Number(text) : NaN;
      if (
        !Number.isFinite(number) ||
        (field.min !== undefined && number < field.min) ||
        (field.max !== undefined && number > field.max) ||
        (field.type === 'amount' &&
          (number < 0 ||
            Math.abs(number * 100 - Math.round(number * 100)) > 1e-7 ||
            // Without an amount of their own, only an offered one.
            (field.presets && !amount.custom && !field.presets.includes(number))))
      )
        error = 'forms.error.value';
      else value = number;
    } else if (field.type === 'date') {
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(text) ||
        !Number.isFinite(Date.parse(text)) ||
        new Date(text).toISOString().slice(0, 10) !== text
      )
        error = 'forms.error.value';
      else value = text;
    } else if (field.type === 'choice') {
      if (!field.options.some((o) => o.value === text)) error = 'forms.error.value';
      else value = text;
    } else if (field.type === 'url') {
      if (validUrl(text)) value = text;
      else error = 'forms.error.url';
    } else {
      const max =
        'maxLength' in field
          ? (field.maxLength ?? (field.type === 'textarea' ? 10000 : 4000))
          : 4000;
      if (!text || text.length > max || (field.type === 'phone' && !PHONE_PATTERN.test(text)))
        error = 'forms.error.value';
      else value = text;
    }
    if (error) errors.push({ field: field.name, message: error });
    else if (value !== undefined) {
      values[field.name] = byId[id] = value;
      if (field.type === 'email') email = String(value);
      if (field.type === 'consent' && value === true) consent = true;
      // Only about a name that was given: an inactive or empty name field leaves nothing to show.
      if (field.type === 'name-consent' && value === true && byId[field.nameFieldId]) {
        const nameField = fields.find((f) => fieldId(f) === field.nameFieldId)!.name;
        nameConsent = { field: field.name, nameField };
      }
    }
  }
  return {
    values,
    email,
    consent,
    nameConsent,
    errors,
    activeFieldIds,
    requiredFieldIds,
    discardedFieldIds,
  };
}
