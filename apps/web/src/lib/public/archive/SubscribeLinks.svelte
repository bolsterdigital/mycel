<!-- Where to follow a section or a podcast elsewhere: ordinary links, in the editor's order. With
     `feed` the site's own podcast feed closes the row: a listener who uses one of the services finds
     it first, and the feed is for every other podcast app. Rejected: an embedded subscribe widget
     that adds third-party requests and needs JavaScript just to show a link. -->
<script lang="ts">
  import type { Section } from '@mycel/core';
  import { ui } from '../../../i18n/index.js';

  let {
    links,
    feed = null,
    support = null,
    locale,
    id = undefined,
  }: {
    links: readonly { kind: Section['links'][number]['kind']; url: string; label: string | null }[];
    feed?: string | null;
    support?: { url: string; label: string | null } | null;
    locale: string;
    /** Where a link to this row lands. */
    id?: string;
  } = $props();
  const t = $derived(ui(locale));
  const away = 'M7 17 17 7M7 7h10v10';
  const row = $derived([
    ...links.map((link) => ({
      href: link.url,
      label: link.label ?? t(`public.sections.kind.${link.kind}`),
      icon: away,
    })),
    ...(feed
      ? [
          {
            href: feed,
            label: t('public.podcasts.feed'),
            icon: 'M4 4a16 16 0 0 1 16 16M4 11a9 9 0 0 1 9 9M5 19h.01',
          },
        ]
      : []),
    ...(support
      ? [{ href: support.url, label: support.label ?? t('public.podcasts.support'), icon: away }]
      : []),
  ]);
</script>

{#if row.length}
  <nav {id} class="actions section-subscribe" aria-label={t('public.sections.subscribe')}>
    {#each row as link, i (i)}
      <a class="button secondary" href={link.href}>
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          aria-hidden="true"
          focusable="false"
        >
          <path d={link.icon} />
        </svg>
        <span>{link.label}</span>
      </a>
    {/each}
  </nav>
{/if}
