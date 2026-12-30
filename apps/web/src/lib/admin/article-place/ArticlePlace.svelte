<!-- Where an article belongs: its section and, on a site that has one, its podcast (ADR 046 rule 2).
     The editor says whether it is an episode or news; the site draws an episode with its player. The
     fields that a choice makes pointless are hidden by :has(), so also without JavaScript, and what
     they still post is dropped by the server. Rejected: reading the kind off the recording, where a
     forgotten file makes an episode news without a word. -->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import { Field, Select } from '#lib/admin/ui/index.js';
  import { ui } from '../../../i18n/index.js';

  let {
    locale,
    sections,
    podcasts,
    v,
    invalid = false,
    children,
  }: {
    /** The admin's language. */
    locale: string;
    sections: readonly { id: string; title: string }[];
    /** Empty for a site without a podcast and for an edition: then nothing about one shows. */
    podcasts: readonly { id: string; title: string }[];
    v: (key: string) => string;
    invalid?: boolean;
    /** What stands under the choice of a section. */
    children?: Snippet;
  } = $props();
  const t = $derived(ui(locale));
  const options = (none: string, rows: readonly { id: string; title: string }[]) => [
    { value: '', label: none },
    ...rows.map((row) => ({ value: row.id, label: row.title })),
  ];
</script>

<Select
  id="sectionId"
  name="sectionId"
  label={t('admin.content.field.section')}
  {locale}
  value={v('sectionId')}
  options={options(t('admin.content.edit.noSection'), sections)}
/>
{@render children?.()}
{#if podcasts.length}
  <div class="article-podcast">
    <Select
      id="podcastId"
      name="podcastId"
      label={t('admin.podcast.article')}
      {locale}
      {invalid}
      value={v('podcastId')}
      options={options(t('admin.podcast.article.none'), podcasts)}
    />
    <div class="of-podcast">
      <Select
        id="podcastKind"
        name="podcastKind"
        label={t('admin.podcast.article.kind')}
        hint={t('admin.podcast.article.kind.hint')}
        {locale}
        value={v('podcastKind')}
        options={(['episode', 'news'] as const).map((value) => ({
          value,
          label: t(`admin.podcast.article.kind.${value}`),
        }))}
      />
      <div class="of-episode">
        <Field
          id="podcastSeason"
          name="podcastSeason"
          type="number"
          min={1}
          max={999}
          label={t('admin.podcast.article.season')}
          {locale}
          value={v('podcastSeason')}
        />
        <Field
          id="podcastNumber"
          name="podcastNumber"
          type="number"
          min={1}
          max={99999}
          label={t('admin.podcast.article.number')}
          {locale}
          value={v('podcastNumber')}
        />
      </div>
    </div>
  </div>
{/if}

<style>
  .article-podcast,
  .of-podcast {
    display: grid;
    gap: var(--space-2);
  }
  /* Two short numbers share a line while their labels fit, and wrap otherwise. */
  .of-episode {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }
  .article-podcast:has(:global(#podcastId option[value='']:checked)) .of-podcast,
  .article-podcast:has(:global(#podcastKind option[value='news']:checked)) .of-episode {
    display: none;
  }
</style>
