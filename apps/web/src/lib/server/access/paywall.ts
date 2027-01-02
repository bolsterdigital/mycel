// The paywall screen's reading and writing (ADR 050): what there is to choose from, and the posted
// form as the whole value `site.paywall.update` takes. Every field of every form is in the page, so
// the screen works without a script; only what the chosen form uses is read from the post, and the
// rest stays as it was stored. The words are those of one content language, as on the tier form.
// Rejected: reading every posted field, where a number emptied under one form would refuse the
// save of another, at a field that is not on the screen.
import {
  can,
  formDefinitionName,
  isSoft,
  PaywallForm,
  useCases,
  type Paywall,
  type Principal,
} from '@mycel/core';
import { text } from '../admin/admin-actions.js';
import { runtime } from '../runtime.js';

/** The signup forms a message can offer; null for who may not list forms. */
export async function signupForms(
  principal: Principal,
  locale: string,
  fallback: string
): Promise<{ id: string; name: string }[] | null> {
  if (!can(principal, 'content:write')) return null;
  const { forms } = await runtime().invoker.run(useCases.listForms, principal, {});
  return forms
    .filter((form) => form.kind === 'signup')
    .map((form) => ({ id: form.id, name: formDefinitionName(form, locale, fallback) }));
}

/** How many published articles everybody reads, and how many not. */
export async function articleCounts(principal: Principal) {
  const count = async (access: 'open' | 'closed') =>
    (
      await runtime().invoker.run(useCases.listItems, principal, {
        type: 'article',
        access,
        limit: 1,
      })
    ).total;
  const [open, closed] = await Promise.all([count('open'), count('closed')]);
  return { open, closed };
}

type Words = Paywall['message'];

/** The words in `locale` replaced by the posted ones; an empty field goes back to the proposal. */
function wordsFrom(data: FormData, name: 'message' | 'wall', stored: Words, locale: string): Words {
  const part = (key: 'title' | 'body') => {
    const { [locale]: _previous, ...rest } = (stored[key] ?? {}) as Record<string, string>;
    const value = text(data, `${name}-${key}`).trim();
    const next = value ? { ...rest, [locale]: value } : rest;
    return Object.keys(next).length ? { [key]: next } : {};
  };
  return { ...part('title'), ...part('body') };
}

/** What still exists, so that a stored choice this form does not show cannot refuse the save. */
export interface PaywallChoices {
  tierIds: readonly string[];
  subscription: boolean;
}

/** The whole setting of a posted form, in the content language it was filled in for. */
export function paywallFrom(
  data: FormData,
  stored: Paywall,
  locale: string,
  exists: PaywallChoices
): Paywall {
  const form = PaywallForm.catch('none').parse(text(data, 'form'));
  const metered = form === 'metered';
  const tierIds = data.getAll('tierIds').map(String);
  const kept = stored.newArticles;
  const keptTiers = kept?.tierIds?.filter((id) => exists.tierIds.includes(id));
  return {
    form,
    freeArticles: metered ? Number(text(data, 'freeArticles') || NaN) : stored.freeArticles,
    opensWith: metered
      ? text(data, 'opensWith') === 'subscription'
        ? 'subscription'
        : 'newsletter'
      : exists.subscription
        ? stored.opensWith
        : 'newsletter',
    newsletterFormId: data.has('newsletterFormId')
      ? text(data, 'newsletterFormId') || null
      : stored.newsletterFormId,
    newArticles:
      form === 'hard'
        ? {
            // The screen offers no other start than the lead, and keeps one a key has set.
            teaser: kept?.teaser ?? 'lead',
            ...(text(data, 'level') === 'tier'
              ? { level: 'tier', ...(tierIds.length ? { tierIds } : {}) }
              : { level: 'members' }),
          }
        : kept?.level === 'tier'
          ? keptTiers?.length
            ? { ...kept, tierIds: keptTiers }
            : null
          : kept,
    message: isSoft(form) ? wordsFrom(data, 'message', stored.message, locale) : stored.message,
    wall: wordsFrom(data, 'wall', stored.wall, locale),
  };
}

/** What was typed, for the form a refusal renders again. */
export const typedPaywall = (data: FormData) => ({
  ...Object.fromEntries(
    [
      'form',
      'freeArticles',
      'opensWith',
      'newsletterFormId',
      'level',
      'message-title',
      'message-body',
      'wall-title',
      'wall-body',
      'contentLocale',
    ].map((name) => [name, text(data, name)])
  ),
  tierIds: data.getAll('tierIds').join(','),
});
