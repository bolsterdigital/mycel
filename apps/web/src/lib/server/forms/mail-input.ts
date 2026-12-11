// Each native command changes only its own part of the versioned mail settings.
// In particular, toggling delivery must keep copy, recipients, conditions and action IDs.
import { UseCaseError, type FormMailAction, type FormMailSettings } from '@mycel/core';
import { text } from '../admin/admin-actions.js';
import { checked, localizedInput, predicate } from './input.js';

function mailCopy(data: FormData, old?: FormMailAction['template']['override']) {
  return {
    subject: localizedInput(data, 'subject', old?.subject),
    text: localizedInput(data, 'text', old?.text),
  };
}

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
    formId,
    enabled: false,
    actions: [],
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
