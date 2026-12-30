// Following a section by mail in the admin (MY-318 PR 2): the panel under a section's own form.
// Core holds the rules (`mailing.follow.list|update|test`): who may see the followers, who may
// switch it on, which forms and articles qualify. This file only gathers what the panel shows.
// Rejected: a separate "follow" screen per section (the switch belongs next to the section it
// mails about), and the switch inside the section's form (saving a title would then need
// `mailing:send`, and switching on is a send decision of its own, ADR 018 rule 5).

import { can, entitled, formDefinitionName, pickAny, useCases, type Principal } from '@mycel/core';
import { runtime } from '../runtime.js';
import { sendingBlocked } from './sender.js';
import type { UiKey } from '../../../i18n/index.js';

export interface FollowPanel {
  /** May switch and test (`mailing:send`); without it the panel reads only. */
  canSend: boolean;
  /** Why the site can mail nobody now, in words; null when it can. */
  blocked: UiKey | null;
  /** The signup forms to choose from, with their list. */
  forms: { value: string; label: string }[];
  follow: {
    formId: string;
    /** "Name (list)" of the chosen form, or its list. */
    form: string;
    enabled: boolean;
    enabledSince: string | null;
    followers: number;
    latest: {
      title: string;
      at: string;
      /** The edition as it went out; null when it was skipped. */
      href: string | null;
      skipped: 'monthly_limit' | 'no_recipients' | 'no_sending_domain' | null;
    } | null;
  } | null;
  /** The section's newest published articles, for the test. */
  articles: { value: string; label: string }[];
}

/**
 * The panel of one section; null when the site has no mailing or the principal may not see who
 * follows (`supporters:read`), so the screen shows nothing about it.
 */
export async function followPanel(
  principal: Principal,
  tenant: { slug: string; defaultLocale: string },
  section: { id: string; slug: string },
  ui: string
): Promise<FollowPanel | null> {
  if (!entitled(principal, 'mailing.enabled') || !can(principal, 'supporters:read')) return null;
  const { invoker } = runtime();
  const { follows } = await invoker.run(useCases.listFollows, principal, {});
  const found = follows.find((f) => f.sectionId === section.id) ?? null;
  const { forms } = await invoker.run(useCases.listForms, principal, {});
  const signup = forms
    .filter((form) => form.kind === 'signup')
    .map((form) => {
      const name = formDefinitionName(form, ui, tenant.defaultLocale);
      return { value: form.id, label: name !== form.list ? `${name} (${form.list})` : form.list };
    });
  const { articles } = await invoker.run(useCases.getPublicSection, principal, {
    slug: section.slug,
    locale: tenant.defaultLocale,
    limit: 20,
  });
  const latest = found?.latest ?? null;
  const latestTitle = latest
    ? await invoker
        .run(useCases.getItem, principal, { itemId: latest.itemId })
        .then(({ item }) => pickAny(item.title, ui, tenant.defaultLocale) ?? item.slug)
        .catch(() => latest.itemId)
    : '';
  return {
    canSend: can(principal, 'mailing:send'),
    blocked: await sendingBlocked(principal),
    forms: signup,
    follow: found && {
      formId: found.formId,
      form: signup.find((f) => f.value === found.formId)?.label ?? found.list ?? found.formId,
      enabled: found.enabled,
      enabledSince: found.enabledSince,
      followers: found.followers,
      latest: latest && {
        title: latestTitle,
        at: latest.at,
        href: latest.editionId
          ? `/admin/${tenant.slug}/content/${latest.itemId}/email?${new URLSearchParams({
              edition: latest.editionId,
            })}`
          : null,
        skipped: latest.skipped,
      },
    },
    articles: articles.map((a) => ({ value: a.id, label: a.title })),
  };
}

/** The refusals of `mailing.follow.*` in the admin's words. */
export const FOLLOW_ISSUES: Record<string, UiKey> = {
  'mailing.follow.no-section': 'admin.follow.refused.other',
  'mailing.follow.not-signup': 'admin.follow.refused.notSignup',
  'mailing.follow.not-mailable': 'admin.follow.refused.notMailable',
};
