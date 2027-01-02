// Each native command changes only its own part of the versioned mail settings.
// In particular, toggling delivery must keep copy, recipients, conditions and action IDs.
import { UseCaseError, type FormMailAction, type FormMailSettings } from '@mycel/core';
import { text } from '../admin/admin-actions.js';
import { canonical } from './draft.js';
import { checked, localizedInput, predicate } from './input.js';

function mailCopy(data: FormData, old?: FormMailAction['template']['override']) {
  return {
    subject: localizedInput(data, 'subject', old?.subject),
    text: localizedInput(data, 'text', old?.text),
  };
}

/** What a notification says and when, as typed: the part its preview needs, saved or not. */
export const mailDraft = (data: FormData, old?: FormMailAction) => ({
  when: predicate(data, 'when'),
  template: reference(data, old?.template),
});

/**
 * Whether leaving a mail editor loses nothing: saving it would change nothing in what is stored, or
 * it adds a notification nobody typed in. Input that cannot be saved counts as a change.
 */
export function mailUntouched(data: FormData, saved: FormMailSettings, formId: string): boolean {
  if (text(data, 'command') === 'action' && !text(data, 'id'))
    return (
      checked(data, 'enabled') &&
      !text(data, 'when.mode') &&
      ![...data].some(
        ([key, value]) => /^(recipient$|templateId$|subject\.|text\.)/.test(key) && value !== ''
      )
    );
  const own = (value: FormMailSettings) =>
    canonical({
      templates: [...value.templates].sort((a, b) => (a.id < b.id ? -1 : 1)),
      form: filled(value.forms.find((entry) => entry.formId === formId) ?? { ...OFF, formId }),
    });
  try {
    return own(changeFormMail(saved, formId, data)) === own(saved);
  } catch {
    return false;
  }
}

/** Without the objects that hold nothing: a post gives empty texts where nothing was stored. */
function filled(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(filled);
  if (!value || typeof value !== 'object') return value;
  const kept = Object.entries(value)
    .map(([key, part]) => [key, filled(part)] as const)
    .filter(([, part]) => part !== undefined);
  return kept.length ? Object.fromEntries(kept) : undefined;
}

/** The mail of a form nobody set up yet. */
const OFF = { enabled: false, actions: [] };

function reference(data: FormData, old?: FormMailAction['template']) {
  const templateId = text(data, 'templateId');
  return {
    ...(templateId ? { templateId } : {}),
    override: mailCopy(data, old?.override),
  };
}

export function changeFormMail(saved: FormMailSettings, formId: string, data: FormData) {
  const settings = structuredClone(saved);
  const command = text(data, 'command');
  const id = text(data, 'id');
  if (command === 'template' || command === 'removeTemplate') {
    const old = settings.templates.find((template) => template.id === id);
    settings.templates = settings.templates.filter((template) => template.id !== id);
    if (command === 'template') settings.templates.push({ id, ...mailCopy(data, old) });
    return settings;
  }

  const config = settings.forms.find((entry) => entry.formId === formId) ?? {
    ...structuredClone(OFF),
    formId,
  };
  if (command === 'mailSettings') {
    config.enabled = checked(data, 'enabled');
  } else if (command === 'confirmation') {
    config.confirmation = checked(data, 'enabled')
      ? reference(data, config.confirmation)
      : undefined;
  } else if (command === 'removeAction') {
    config.actions = config.actions.filter((action) => action.id !== id);
  } else if (command === 'action' || command === 'receipt') {
    const kind = command === 'receipt' ? 'receipt' : 'notification';
    const old =
      kind === 'receipt'
        ? config.actions.find((action) => action.kind === kind)
        : config.actions.find((action) => action.id === id);
    if ((id && !old) || (old && old.kind !== kind))
      throw new UseCaseError('invalid_input', 'unknown form mail action');
    // Keep the index for a saved action. New actions use independent stable identifiers.
    const action: FormMailAction = {
      id: old?.id ?? `${kind}-${crypto.randomUUID()}`,
      kind,
      enabled: checked(data, 'enabled'),
      when: data.has('when.mode') ? predicate(data, 'when') : old?.when,
      recipients:
        kind === 'receipt'
          ? []
          : data
              .getAll('recipient')
              .map(String)
              .map((v) => v.trim())
              .filter(Boolean),
      template: reference(data, old?.template),
    };
    if (old) config.actions[config.actions.indexOf(old)] = action;
    else config.actions.push(action);
  } else {
    throw new UseCaseError('invalid_input', 'unknown form mail command');
  }
  settings.forms = [...settings.forms.filter((entry) => entry.formId !== formId), config];
  return settings;
}
