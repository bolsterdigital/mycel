<!-- Publishing a podcast: whether it is on, per language the feed's address with what it carries, what
     podcast apps still miss, and the switch, which says beforehand that an app keeps what it
     downloaded. What is missing never blocks it; only a category does. Removing stands last and is
     refused while an article belongs to the podcast. -->
<script lang="ts">
  import { PODCAST_COVER_MIN, type Podcast } from '@mycel/core';
  import type { PodcastPanel } from '#lib/server/content/podcast/panel.js';
  import {
    Actions,
    Button,
    ConfirmAction,
    CopyField,
    Notice,
    Section,
    StatusLine,
  } from '#lib/admin/ui/index.js';
  import { fill, plural, refusalCopy, ui, type UiKey } from '../../../i18n/index.js';

  let {
    podcast,
    panel,
    failed,
    locale,
  }: {
    podcast: Podcast;
    panel: PodcastPanel;
    failed: { error: UiKey; what?: UiKey } | null;
    locale: string;
  } = $props();
  const t = $derived(ui(locale));
  const languageName = (code: string) =>
    new Intl.DisplayNames([locale], { type: 'language' }).of(code) ?? code;
  const undescribed = $derived(
    panel.feeds.filter((feed) => !feed.description).map((feed) => languageName(feed.locale))
  );
</script>

<Section
  id="publication"
  title={t('admin.podcast.publication')}
  intro={t('admin.podcast.publication.intro')}
  {locale}
>
  {#if failed}<Notice tone="error">{refusalCopy(t, failed)}</Notice>{/if}
  <StatusLine
    tone={podcast.enabled ? 'ok' : 'none'}
    text={t(podcast.enabled ? 'admin.podcast.state.on' : 'admin.podcast.state.off')}
  />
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
  {/if}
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
  {#if !panel.canPublish}
    <p>{t('admin.podcast.readOnly')}</p>
  {:else if !podcast.enabled}
    <p>{t('admin.podcast.publish.hint')}</p>
  {/if}
  <form method="post" action="?/publish">
    <input type="hidden" name="baseUpdatedAt" value={podcast.updatedAt} />
    <Actions stack>
      {#if panel.canPublish && !podcast.enabled}
        <Button>{t('admin.podcast.publish')}</Button>
      {:else if panel.page}
        <Button variant="secondary" href={panel.page}>{t('admin.podcast.view')}</Button>
      {/if}
      {#if panel.canPublish && podcast.enabled}
        <ConfirmAction
          label={t('admin.podcast.unpublish')}
          question={t('admin.podcast.unpublish.question')}
          confirm={t('admin.podcast.unpublish.confirm')}
          formaction="?/unpublish"
        />
      {/if}
      {#if panel.canPublish || !podcast.enabled}
        <ConfirmAction
          label={t('admin.podcast.remove')}
          question={t('admin.podcast.remove.question')}
          confirm={t('admin.podcast.remove.confirm')}
          formaction="?/remove"
        />
      {/if}
    </Actions>
  </form>
</Section>
