<!-- Where an article belongs: its sections (ADR 012 rule 1) and, on a site that has one, its podcast (ADR 046 rule 2).
     The editor says whether it is an episode or news; the site draws an episode with its player. The
     fields that a choice makes pointless are hidden by :has(), so also without JavaScript, and what
     they still post is dropped by the server. Rejected: reading the kind off the recording, where a
     forgotten file makes an episode news without a word.
     The section a card names is a choice of its own, the others are boxes under it, which show once
     the site has two sections. Rejected: one list of boxes, in which nobody sees which comes first;
     and leaving the chosen one out of the boxes, which needs a script to follow the choice. -->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import { Choices, Field, Select } from '#lib/admin/ui/index.js';
  import { ui } from '../../../i18n/index.js';
  import EpisodeAudio from './EpisodeAudio.svelte';
  import type { EpisodeFile } from './episode-audio-upload.js';

  type Values = Record<string, string | string[]>;

  let {
    locale,
    sections,
    podcasts,
    form,
    children,
  }: {
    /** The admin's language. */
    locale: string;
    sections: readonly { id: string; title: string }[];
    podcasts: {
      /** Empty for a site without a podcast and for an edition: then nothing about one shows. */
      choices: readonly { id: string; title: string }[];
      /** The MP3 the article names, and how large another may be. */
      audio: { stored: EpisodeFile | null; maxBytes: number };
    };
    /** The edit form's values: one, a list (`served`: as the server sent it), and what was refused. */
    form: {
      v: (key: string) => string;
      list: (key: string, from?: Values) => string[];
      served: Values;
      flagged: (name: string) => boolean;
    };
    /** What stands under the choice of a section. */
    children?: Snippet;
  } = $props();
  const t = $derived(ui(locale));
  const v = (key: string) => form.v(key);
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
{#if sections.length > 1}
  <div id="alsoSections">
    <input type="hidden" name="alsoSectionsShown" value="1" />
    <Choices
      id="also-section"
      name="alsoSectionIds"
      type="checkbox"
      searchable
      legend={t('admin.content.field.alsoSections')}
      hint={t('admin.content.field.alsoSections.hint')}
      {locale}
      invalid={form.flagged('alsoSections')}
      selected={form.list('alsoSectionIds')}
      first={form.list('alsoSectionIds', form.served)}
      options={sections.map((s) => ({ value: s.id, label: s.title }))}
    />
  </div>
{/if}
{#if podcasts.choices.length}
  <div class="article-podcast">
    <Select
      id="podcastId"
      name="podcastId"
      label={t('admin.podcast.article')}
      {locale}
      invalid={form.flagged('podcastId')}
      value={v('podcastId')}
      options={options(t('admin.podcast.article.none'), podcasts.choices)}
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
      <div class="of-episode">
        <EpisodeAudio
          {locale}
          stored={podcasts.audio.stored}
          audioId={v('podcastAudio')}
          removing={!!v('podcastAudioRemove')}
          maxBytes={podcasts.audio.maxBytes}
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
