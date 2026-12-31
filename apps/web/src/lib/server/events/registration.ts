// What the editor of an event offers for registering: the site's forms an event can use, and how
// many people the chosen one brought in. The count and the list are the form's own submissions,
// since one form belongs to one event. Rejected: a participants screen beside that list, with a
// second export and a second filter for the same rows.
import {
  can,
  formDefinitionName,
  REGISTRATION_KINDS,
  useCases,
  type ContentDocument,
  type Principal,
} from '@mycel/core';
import { runtime } from '../runtime.js';

export interface RegistrationChoices {
  forms: { id: string; label: string }[];
  /** The saved form's submissions; null without one or without the right to read them. */
  participants: { formId: string; total: number } | null;
}

export async function registrationChoices(
  principal: Principal,
  locale: string,
  doc: ContentDocument
): Promise<RegistrationChoices | null> {
  if (doc.type !== 'page' || doc.profile !== 'event') return null;
  const { invoker } = runtime();
  // `form.list` is a writer's; whoever only reads keeps the saved choice (`EventFields`).
  const forms =
    can(principal, 'forms:read') && can(principal, 'content:write')
      ? (await invoker.run(useCases.listForms, principal, {})).forms
          .filter((form) => REGISTRATION_KINDS.includes(form.kind))
          .map((form) => ({ id: form.id, label: formDefinitionName(form, locale) }))
      : [];
  const registration = doc.event?.registration;
  if (registration?.kind !== 'form' || !can(principal, 'supporters:read'))
    return { forms, participants: null };
  const { formId } = registration;
  const { total } = await invoker.run(useCases.listFormSubmissions, principal, {
    formId,
    limit: 1,
  });
  return { forms, participants: { formId, total } };
}
