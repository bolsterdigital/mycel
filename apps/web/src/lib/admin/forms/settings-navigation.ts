// Named destinations keep draft posts tied to the current form and its return context.
import { JOINING_KINDS, type FormDefinition, type FormMailState } from '@mycel/core';

export function mailEditor(
  form: FormDefinition,
  mail: FormMailState,
  key: string,
  draft?: SettingsDraft
) {
  const config = mail.value.forms.find((entry) => entry.formId === form.id);
  const joins = JOINING_KINDS.includes(form.kind);
  if (key === 'delivery' || key === 'new') return key;
  if (
    draft &&
    ((draft.fields.command === 'action' && key === 'action:' + draft.fields.id) ||
      (draft.fields.command === 'template' && key === 'template:' + draft.fields.id) ||
      (draft.fields.command === 'receipt' && key === 'receipt') ||
      (draft.fields.command === 'confirmation' && key === 'confirmation'))
  )
    return key;
  if (key === 'confirmation' && joins) return key;
  if (key === 'receipt' && (!joins || config?.actions.some((item) => item.kind === 'receipt')))
    return key;
  if (config?.actions.some((item) => item.kind === 'notification' && key === 'action:' + item.id))
    return key;
  if (key === 'template:' || mail.value.templates.some((item) => key === 'template:' + item.id))
    return key;
  return '';
}

export function settingsContext(
  query: Pick<URLSearchParams, 'get'>,
  field: string | undefined,
  locales: readonly string[]
) {
  const params = new URLSearchParams();
  if (query.get('from') === 'list') params.set('from', 'list');
  if (field) params.set('field', field);
  const lang = query.get('previewLocale');
  if (lang && locales.includes(lang)) params.set('previewLocale', lang);
  const groups = query.get('groups');
  if (field && groups && ['none', 'conditions', 'advanced', 'conditions,advanced'].includes(groups))
    params.set('groups', groups);
  return params;
}

export function settingsDestination(base: string, context: URLSearchParams, target: string) {
  const suffix = context.size ? '?' + context : '';
  switch (target) {
    case 'confirmations':
    case 'notifications':
      return base + '/settings/' + target + suffix;
    case 'general':
      return base + '#form-settings';
    case 'fields':
      return base + suffix + (context.has('field') ? '#edit-field' : '#form-fields');
    case 'inventory':
      return base.slice(0, base.lastIndexOf('/') + 1) + '#form-' + base.split('/').at(-1);
  }
  for (const [prefix, parameter, anchor] of [
    ['edit:', 'editMail', '#form-notifications'],
    ['preview:', 'mailAction', '#form-mail-preview'],
  ] as const) {
    if (target.startsWith(prefix) && target.length > prefix.length) {
      const query = new URLSearchParams(context);
      query.set(parameter, target.slice(prefix.length));
      return base + '/settings/notifications?' + query + anchor;
    }
  }
}

export interface SettingsDraft {
  fields: Record<string, string>;
  recipients: string[];
  pending: string;
}
