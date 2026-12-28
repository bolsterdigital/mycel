<!-- The podcast of one section (ADR 040), a form of its own below the section's: the switch, the
     fields a podcast app asks for that a section does not have, and what is still missing. The
     hint of the switch says that apps keep the audio, before anyone presses save. Rejected: asking
     once more, as following by mail does; that sends at once, and this can be switched off. -->
<script lang="ts">
  import { PODCAST_CATEGORIES, PODCAST_COVER_MIN } from '@mycel/core';
  import type { PodcastPanel } from '#lib/server/content/podcast/panel.js';
  import { fill, plural, refusalCopy, ui } from '../../../i18n/index.js';
  import { languageName } from '../format.js';
  import {
    Actions,
    Button,
    Checkbox,
    CopyField,
    Field,
    Notice,
    Section,
    Select,
  } from '../ui/index.js';

  let {
    panel,
    failed,
    saved,
    base,
    contentLocale,
    locale,
  }: {
    panel: PodcastPanel;
    /** The refused post: its message and what was typed. */
    failed: { error?: unknown; values?: Record<string, string> } | null;
    saved: boolean;
    /** The section's `updatedAt`, which the update is based on. */
    base: string;
    contentLocale: string;
    locale: string;
  } = $props();

  const t = $derived(ui(locale));
  const { podcast } = $derived(panel);
  const typed = (key: string, stored: string) =>
    failed?.values ? (failed.values[key] ?? '') : stored;
  const ticked = (key: string, stored: boolean) =>
    failed?.values ? failed.values[key] === 'on' : stored;
  const undescribed = $derived(
    panel.feeds.filter((feed) => !feed.description).map((feed) => languageName(feed.locale))
  );
  const options = $derived([
    { value: '', label: t('admin.podcast.category.none') },
    ...PODCAST_CATEGORIES.map((value) => ({ value, label: t(`admin.podcast.category.${value}`) })),
  ]);
</script>

<Section id="podcast" title={t('admin.podcast.title')} intro={t('admin.podcast.intro')} {locale}>
  {#if failed?.error}
    <Notice tone="error">{refusalCopy(t, failed)}</Notice>
  {:else if saved}
    <Notice tone="success">{t('admin.podcast.saved')}</Notice>
  {/if}
  {#if podcast.enabled}
    {#each panel.feeds as feed (feed.locale)}
      <div>
        <CopyField
          id="podcast-feed-{feed.locale}"
          label={fill(t('admin.podcast.feed'), { language: languageName(feed.locale) })}
          value={feed.url}
          {locale}
        />
        <p>
          {plural(t, 'admin.podcast.episodes', feed.episodes)}.
          {#if feed.waiting}{plural(t, 'admin.podcast.waiting', feed.waiting)}.{/if}
        </p>
      </div>
    {/each}
    {#if panel.cover !== 'ready' || undescribed.length}
      <Notice tone="warning" title={t('admin.podcast.missing')} live={false}>
        {#if panel.cover !== 'ready'}
          <p>{fill(t(`admin.podcast.cover.${panel.cover}`), { n: PODCAST_COVER_MIN })}</p>
        {/if}
        {#if undescribed.length}
          <p>{fill(t('admin.podcast.description'), { languages: undescribed.join(', ') })}</p>
        {/if}
      </Notice>
    {/if}
  {:else}
    <p>{t('admin.podcast.off')}</p>
  {/if}
  {#if panel.canPublish}
    <form method="post" action="?/podcast" class="ui-fields">
      <input type="hidden" name="baseUpdatedAt" value={typed('baseUpdatedAt', base)} />
      <input type="hidden" name="contentLocale" value={typed('contentLocale', contentLocale)} />
      <Checkbox
        id="podcast-enabled"
        name="enabled"
        label={t('admin.podcast.enabled')}
        hint={t('admin.podcast.enabled.hint')}
        checked={ticked('enabled', podcast.enabled)}
      />
      <Select
        id="podcast-category"
        name="category"
        label={t('admin.podcast.category')}
        {locale}
        {options}
        value={typed('category', podcast.category ?? '')}
      />
      <Checkbox
        id="podcast-explicit"
        name="explicit"
        label={t('admin.podcast.explicit')}
        hint={t('admin.podcast.explicit.hint')}
        checked={ticked('explicit', podcast.explicit)}
      />
      <Field
        id="podcast-support-url"
        name="supportUrl"
        type="url"
        maxlength={2048}
        label={t('admin.podcast.supportUrl')}
        hint={t('admin.podcast.supportUrl.hint')}
        {locale}
        value={typed('supportUrl', podcast.support?.url ?? '')}
      />
      <Field
        id="podcast-support-label"
        name="supportLabel"
        maxlength={100}
        label={t('admin.podcast.supportLabel')}
        {locale}
        value={typed('supportLabel', podcast.support?.label[contentLocale] ?? '')}
      />
      <Actions stack><Button>{t('admin.podcast.save')}</Button></Actions>
    </form>
  {:else}
    <p>{t('admin.podcast.readOnly')}</p>
  {/if}
</Section>
