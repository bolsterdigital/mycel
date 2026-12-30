// The podcasts in the admin (ADR 046): all of them for the list and the article's choice, what
// `content.podcast.get` says per language of the site with the address of each feed, and the posted
// form as the input of `content.podcast.create` and `.update`. Core holds the rules.
// Rejected: the state of the feed on the list, which would read every episode of every podcast.
import {
  can,
  MAX_PAGE_SIZE,
  pickAny,
  useCases,
  type ContentDocument,
  type Podcast,
  type PodcastInput,
  type Principal,
} from '@mycel/core';
import type { z } from 'zod';
import type { UiKey } from '../../../../i18n/index.js';
import { podcastFeedPath, podcastPath } from '../../../public/podcast-path.js';
import { loaded, text } from '../../admin/admin-actions.js';
import { runtime } from '../../runtime.js';
import { adminSiteUrls } from '../../site.js';
import { localizedEdit } from '../content-locale.js';
import { postedCover, postedLinks } from '../archive/cover-and-links.js';

/** Every podcast of the site, drafts included, newest first. */
export async function allPodcasts(principal: Principal): Promise<Podcast[]> {
  const podcasts: Podcast[] = [];
  let after: string | undefined;
  do {
    const page = await loaded(
      runtime().invoker.run(useCases.listPodcasts, principal, { after, limit: MAX_PAGE_SIZE })
    );
    podcasts.push(...page.podcasts);
    after = page.next ?? undefined;
  } while (after);
  return podcasts;
}

/**
 * The podcasts an article can join, by title; empty for a page and for an edition, which belongs to
 * none (ADR 046 rule 2). One an article names cannot be deleted, so its choice is always listed.
 */
export async function podcastChoices(principal: Principal, locale: string, doc: ContentDocument) {
  if (doc.type !== 'article' || doc.profile === 'edition') return [];
  return (await allPodcasts(principal))
    .map(({ id, slug, title }) => ({ id, title: pickAny(title, locale) ?? slug }))
    .sort((a, b) => a.title.localeCompare(b.title, locale));
}

export async function podcastPanel(
  principal: Principal,
  tenant: { slug: string; defaultLocale: string; locales: readonly string[] },
  podcast: Podcast
) {
  const absolute = await adminSiteUrls(principal, tenant.slug);
  const feeds = [];
  for (const locale of tenant.locales) {
    const { feed } = await loaded(
      runtime().invoker.run(useCases.getPodcast, principal, { podcastId: podcast.id, locale })
    );
    feeds.push({
      ...feed,
      locale,
      url: absolute(podcastFeedPath(podcast.slug, locale, tenant.defaultLocale)),
    });
  }
  return {
    canPublish: can(principal, 'content:publish'),
    page: podcast.enabled
      ? absolute(podcastPath(podcast.slug, tenant.defaultLocale, tenant.defaultLocale))
      : null,
    cover: feeds[0]!.cover,
    feeds,
  };
}
export type PodcastPanel = Awaited<ReturnType<typeof podcastPanel>>;

/** The posted settings; every text changes in the language being edited. */
export function postedPodcast(
  principal: Principal,
  data: FormData,
  locale: string,
  current?: Podcast
): z.input<typeof PodcastInput> {
  const read = (key: string) => text(data, key).trim();
  const description = localizedEdit(current?.description, locale, read('description'));
  const url = read('supportUrl');
  return {
    title: localizedEdit(current?.title, locale, read('title')),
    description: Object.keys(description).length ? description : undefined,
    maker: read('maker') || null,
    category: (read('category') || null) as Podcast['category'],
    explicit: data.get('explicit') === 'on',
    format: read('format') as Podcast['format'],
    links: postedLinks(data, locale, current?.links),
    support: url
      ? { url, label: localizedEdit(current?.support?.label, locale, read('supportLabel')) }
      : null,
    ...postedCover(principal, data, current),
  };
}

export const PODCAST_ISSUES: Record<string, UiKey> = {
  'content.podcast.category-required': 'admin.podcast.refused.category',
  'content.podcast.support-url': 'admin.podcast.refused.supportUrl',
  'content.podcast.slug-fixed': 'admin.podcast.refused.slug',
  'content.podcast.in-use': 'admin.podcast.refused.inUse',
  'i18n.localized.empty': 'admin.podcast.refused.supportLabel',
  'content.section.link-label-required': 'admin.sections.labelRequired',
  'content.reference.media-unknown': 'admin.sections.coverInvalid',
  'content.reference.media-not-image': 'admin.sections.coverInvalid',
};
