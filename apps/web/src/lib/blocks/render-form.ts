// Public pages and the builder share the same projection of a definition. Preview callers can
// omit posting credentials because the preview never submits.
import {
  fieldPattern,
  pick,
  translate,
  URL_MAX_LENGTH,
  type FormDefinition,
  type ProofChallenge,
} from '@mycel/core';
import { amountChoices, membershipChoices } from './amount-field.js';
import type { RenderForm } from './model.js';

export function toRenderForm(
  found: {
    form: FormDefinition;
    startedToken?: string;
    proof?: ProofChallenge;
    version?: string;
    arrival?: string | null;
    membership?: Parameters<typeof membershipChoices>[0];
  } | null,
  locale: string,
  fallback: string
): RenderForm | null {
  if (!found) return null;
  const { form, startedToken, proof } = found;
  // Form copy has its own locales and falls back to the tenant default, as the probe did; the
  // page content around it needs no fallback, it is already one locale.
  const text = (value: Partial<Record<string, string>>) => pick(value, locale, fallback) ?? '';
  return {
    formId: form.id,
    version: found.version,
    ...membershipChoices(found.membership, locale, fallback),
    conditionalHelp: form.fields.some((f) => f.activeWhen || f.requiredWhen)
      ? translate(locale, 'forms.conditional.help')
      : undefined,
    startedToken,
    proof,
    ...(found.arrival ? { arrival: found.arrival } : {}),
    submitLabel: text(form.submitLabel),
    thankYou: text(form.thankYou),
    fields: form.fields.map((f) => ({
      id: f.id ?? f.name,
      pattern: fieldPattern(f.type),
      baseRequired: f.required,
      activeWhen: f.activeWhen,
      requiredWhen: f.requiredWhen,
      name: f.name,
      type: f.type,
      ...('layout' in f ? { layout: f.layout } : {}),
      label: text(f.label),
      required: f.required && !f.activeWhen,
      conditional: !!(f.activeWhen || f.requiredWhen),
      help: f.help ? text(f.help) : undefined,
      ...('options' in f
        ? { options: f.options.map((o) => ({ value: o.value, label: text(o.label) })) }
        : {}),
      ...('value' in f ? { value: f.value } : {}),
      ...(f.type === 'number' || f.type === 'amount' ? { min: f.min, max: f.max } : {}),
      ...('maxLength' in f ? { maxLength: f.maxLength } : {}),
      ...(f.type === 'url' ? { maxLength: URL_MAX_LENGTH } : {}),
      ...amountChoices(f, locale),
    })),
  };
}
