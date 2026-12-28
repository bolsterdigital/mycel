// The podcast panel under a section's own form (ADR 040): what `content.podcast.get` says per
// language of the site, with the address of each feed, and the posted form as the input of
// `content.podcast.update`. Core holds the rules; who may switch it on is `content:publish`.
// Rejected: the switch inside the section's form, which an editor without that capability saves.
import { can, useCases, type PodcastInput, type Principal } from '@mycel/core';
import type { UiKey } from '../../../../i18n/index.js';
import { loaded, text } from '../../admin/admin-actions.js';
import { podcastPath } from '../../public/podcast/feed.js';
import { runtime } from '../../runtime.js';
import { adminSiteUrls } from '../../site.js';
import { localizedEdit } from '../content-locale.js';

export async function podcastPanel(
  principal: Principal,
  tenant: { slug: string; defaultLocale: string; locales: readonly string[] },
  section: { id: string; slug: string }
) {
  const absolute = await adminSiteUrls(principal, tenant.slug);
  const views = [];
  for (const locale of tenant.locales)
    views.push({
      locale,
      ...(await loaded(
        runtime().invoker.run(useCases.getPodcast, principal, { sectionId: section.id, locale })
      )),
    });
  const { podcast, feed } = views[0]!;
  return {
    canPublish: can(principal, 'content:publish'),
    podcast,
    cover: feed.cover,
    feeds: views.map(({ locale, feed: { description, episodes, waiting } }) => ({
      locale,
      url: absolute(podcastPath(section.slug, locale, tenant.defaultLocale)),
      description,
      episodes,
      waiting,
    })),
  };
}
export type PodcastPanel = Awaited<ReturnType<typeof podcastPanel>>;

/** The posted settings; the label of the support link changes in the language being edited. */
export function postedPodcast(
  data: FormData,
  locale: string,
  previous: PodcastPanel['podcast']
): PodcastInput {
  const url = text(data, 'supportUrl').trim();
  const label = localizedEdit(previous.support?.label, locale, text(data, 'supportLabel'));
  return {
    enabled: data.get('enabled') === 'on',
    category: (text(data, 'category') || null) as PodcastInput['category'],
    explicit: data.get('explicit') === 'on',
    support: url ? { url, label } : null,
  };
}

export const PODCAST_COPY = {
  conflict: 'admin.sections.conflict',
  issues: {
    'content.podcast.category-required': 'admin.podcast.refused.category',
    'content.podcast.support-url': 'admin.podcast.refused.supportUrl',
    'i18n.localized.empty': 'admin.podcast.refused.supportLabel',
  },
} as const satisfies { conflict: UiKey; issues: Record<string, UiKey> };
