// Following a section or a podcast by mail in the admin: the panel under its own form, and the two
// actions that panel posts to on either screen. Core holds the rules (`mailing.follow.list|update|test`): who may see the followers, who may
// switch it on, which forms and articles qualify. Switching on asks once more, as a welcome series
// does, because from then on every article first published there mails the list.
// Rejected: a separate "follow" screen (the switch belongs next to what it mails about), the switch
// inside the section's or podcast's own form (saving a title would then need `mailing:send`, and
// switching on is a send decision of its own, ADR 018 rule 5), and the actions per route (the same
// steps twice).

import { fail, redirect, type RequestEvent } from '@sveltejs/kit';
import { can, entitled, formDefinitionName, pickAny, useCases, type Principal } from '@mycel/core';
import { act, fields, failureOf, text } from '../admin/admin-actions.js';
import { requireTenantPrincipal } from '../admin/admin.js';
import { refusalOf } from '../http/refuse.js';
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
  /** The newest published articles or episodes, for the test. */
  articles: { value: string; label: string }[];
}

type Followed = 'section' | 'podcast';
const idsOf = (kind: Followed, id: string) =>
  kind === 'section' ? { sectionId: id } : { podcastId: id };
const followOf = <T extends { sectionId: string | null; podcastId: string | null }>(
  follows: readonly T[],
  kind: Followed,
  id: string
) => follows.find((f) => (kind === 'section' ? f.sectionId : f.podcastId) === id);

/** Published articles to test with; a podcast that is off has no page to read them from. */
async function testable(
  principal: Principal,
  { kind, slug, enabled }: { kind: Followed; slug: string; enabled?: boolean },
  locale: string
) {
  const { invoker } = runtime();
  const page = { slug, locale, limit: 20 };
  if (kind === 'section')
    return (await invoker.run(useCases.getPublicSection, principal, page)).articles;
  return enabled ? (await invoker.run(useCases.getPublicPodcast, principal, page)).episodes : [];
}

/**
 * The panel of one section or podcast; null when the site has no mailing or the principal may not see who
 * follows (`supporters:read`), so the screen shows nothing about it.
 */
export async function followPanel(
  principal: Principal,
  tenant: { slug: string; defaultLocale: string },
  followed: { kind: Followed; id: string; slug: string; enabled?: boolean },
  ui: string
): Promise<FollowPanel | null> {
  if (!entitled(principal, 'mailing.enabled') || !can(principal, 'supporters:read')) return null;
  const { invoker } = runtime();
  const { follows } = await invoker.run(useCases.listFollows, principal, {});
  const found = followOf(follows, followed.kind, followed.id) ?? null;
  const { forms } = await invoker.run(useCases.listForms, principal, {});
  const signup = forms
    .filter((form) => form.kind === 'signup')
    .map((form) => {
      const name = formDefinitionName(form, ui, tenant.defaultLocale);
      return { value: form.id, label: name !== form.list ? `${name} (${form.list})` : form.list };
    });
  const articles = await testable(principal, followed, tenant.defaultLocale);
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
const FOLLOW_ISSUES: Record<string, UiKey> = {
  'mailing.follow.no-section': 'admin.follow.refused.other',
  'mailing.follow.no-podcast': 'admin.follow.refused.other',
  'mailing.follow.not-signup': 'admin.follow.refused.notSignup',
  'mailing.follow.not-mailable': 'admin.follow.refused.notMailable',
};

const followCopy = { conflict: 'admin.follow.refused.other', issues: FOLLOW_ISSUES } as const;
type FollowEvent = RequestEvent<{ tenant: string; id: string }>;

/** `follow` names the form and switches; `followTest` mails one announcement to whoever asks. */
export function followActions(kind: Followed) {
  const back = ({ params }: FollowEvent, done: 'followSaved' | 'followTested') =>
    `/admin/${params.tenant}/${kind}s/${params.id}?${done}=1#follow-by-mail`;
  return {
    follow: async (event: FollowEvent) => {
      const { request, locals, url, params } = event;
      const { principal } = await requireTenantPrincipal(locals, url, params.tenant);
      const data = await request.formData();
      const values = fields(data);
      const enabled = data.get('enabled') === 'on';
      const formId = text(data, 'formId');
      const action = 'follow' as const;
      if (!formId)
        return fail(400, { action, error: 'admin.follow.refused.noForm' as const, values });
      try {
        const { invoker } = runtime();
        const { follows } = await invoker.run(useCases.listFollows, principal, {});
        const current = followOf(follows, kind, params.id);
        if (enabled && !current?.enabled && data.get('confirmed') !== '1')
          return { action, confirm: true, values };
        await invoker.run(useCases.updateFollow, principal, {
          ...idsOf(kind, params.id),
          formId,
          enabled,
        });
      } catch (e) {
        const { status, body } = failureOf(refusalOf(e), action, followCopy);
        return fail(status, { ...body, action, values });
      }
      redirect(303, back(event, 'followSaved'));
    },
    followTest: async (event: FollowEvent) => {
      const action = 'followTest' as const;
      const result = await act(event, action, followCopy, (principal, data) =>
        runtime().invoker.run(useCases.testFollow, principal, {
          ...idsOf(kind, event.params.id),
          itemId: text(data, 'itemId'),
        })
      );
      if (result.status === 'queued') redirect(303, back(event, 'followTested'));
      return result;
    },
  };
}
