// Native edits only replace the locales that had a control in the submitted form.
import { text } from '../admin/admin-actions.js';

export function localizedInput(data: FormData, prefix: string, old: Record<string, string> = {}) {
  const value = { ...old };
  for (const key of new Set(data.keys())) {
    if (!key.startsWith(`${prefix}.`)) continue;
    const locale = key.slice(prefix.length + 1);
    const copy = text(data, key);
    if (copy) value[locale] = copy;
    else delete value[locale];
  }
  return value;
}
