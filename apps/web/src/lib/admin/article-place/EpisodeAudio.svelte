<!-- The MP3 of an episode in the article's form (ADR 046 rules 3 and 4). Choosing a file uploads it
     at once, in parts, and puts its id in the form; the article names it when the editor saves, and
     a visitor hears it when the editor publishes. So nothing here changes what is online, and a file
     that is never saved goes by itself after a day.
     Taking the file out is a checkbox, which goes with the save like every other choice and works
     without JavaScript. Uploading needs a script: a form post would have to carry the whole
     recording in one request.
     Rejected: a button that removes at once (the published version still names the file), and
     letting a save during an upload through (the page would leave and the upload with it). -->
<script lang="ts">
  import { onMount } from 'svelte';
  import { page } from '$app/state';
  import { Button, Checkbox, Field } from '#lib/admin/ui/index.js';
  import { formatBytes } from '#lib/admin/format.js';
  import { clockTime } from '#lib/blocks/recording.js';
  import { fill, ui } from '../../../i18n/index.js';
  import { postTo, uploadEpisode, type EpisodeFile } from './episode-audio-upload.js';

  let {
    locale,
    audioId,
    removing,
    stored,
    maxBytes,
  }: {
    locale: string;
    /** What the form says now: the saved file, or a later one from a refused save. */
    audioId: string;
    removing: boolean;
    /** The file the article names. */
    stored: EpisodeFile | null;
    maxBytes: number;
  } = $props();
  const t = $derived(ui(locale));
  /** Takes the upload; with a file's id behind it, plays that file. */
  const route = $derived(`/admin/${page.params.tenant}/podcasts/audio`);

  let ready = $state(false);
  let uploaded = $state<EpisodeFile | null>(null);
  let busy = $state(false);
  let share = $state(0);
  let error = $state('');
  let status = $state('');
  /** An upload that lost its connection, to go on with. */
  let lost = $state<{ chosen: File; file: EpisodeFile | null } | null>(null);
  let input = $state<HTMLInputElement>();
  let field = $state<HTMLInputElement>();
  let stop = false;
  let request: XMLHttpRequest | undefined;
  let running: Promise<void> | undefined;

  const id = $derived(uploaded?.id ?? audioId);
  const file = $derived(uploaded ?? (stored?.id === audioId ? stored : null));
  const max = $derived(formatBytes(maxBytes, locale));

  onMount(() => {
    ready = true;
    const hold = (event: Event) => {
      if (busy) event.preventDefault();
    };
    window.addEventListener('beforeunload', hold);
    return () => window.removeEventListener('beforeunload', hold);
  });
  // The browser refuses a save meanwhile and says why at the field; the edit screen opens the fold
  // or tab it stands in, as for any refused control.
  $effect(() => input?.setCustomValidity(busy ? t('admin.podcast.audio.wait') : ''));

  /** Gives the storage of a file nobody will name back now rather than after a day. */
  function discard(old: EpisodeFile | null) {
    if (!old) return;
    const data = new FormData();
    data.set('delete', old.id);
    void fetch(route, { method: 'POST', body: data }).catch(() => {});
  }

  function halt() {
    stop = true;
    request?.abort();
  }

  /** Another file while one is on its way takes its place. */
  async function choose() {
    const chosen = input?.files?.[0];
    if (!chosen) return;
    if (busy) {
      halt();
      await running;
    }
    running = send(chosen);
  }

  async function send(chosen: File, from: EpisodeFile | null = null) {
    error = '';
    lost = null;
    if (chosen.size > maxBytes) {
      error = fill(t('admin.podcast.audio.tooLarge'), { max });
      return;
    }
    busy = true;
    stop = false;
    share = 0;
    status = fill(t('admin.podcast.audio.uploading'), { name: chosen.name });
    const upload = await uploadEpisode(
      chosen,
      postTo(route, (xhr) => (request = xhr)),
      {
        from,
        progress: (now) => (share = now),
        stopped: () => stop,
      }
    );
    busy = false;
    status = '';
    if (upload.outcome === 'ready') {
      discard(uploaded);
      uploaded = upload.file;
      status = t('admin.podcast.audio.done');
      if (input) input.value = '';
      // The edit screen counts what a person changes; this changed the form in their name.
      queueMicrotask(() => field?.dispatchEvent(new Event('change', { bubbles: true })));
    } else if (upload.outcome === 'lost') {
      lost = { chosen, file: upload.file };
      error = t('admin.podcast.audio.lost');
    } else {
      discard(upload.file);
      if (upload.outcome === 'stopped') status = t('admin.podcast.audio.stopped');
      else error = upload.outcome.error;
      if (input) input.value = '';
    }
  }
</script>

<div class="episode-audio">
  <input type="hidden" name="podcastAudio" value={id} bind:this={field} />
  {#if id}
    <div class="current">
      <p class="name">
        {#if file}
          <strong>{file.filename}</strong>
          <span>{clockTime(file.seconds ?? 0)}, {formatBytes(file.bytes, locale)}</span>
        {:else}
          <strong>{t('admin.podcast.audio.new')}</strong>
        {/if}
      </p>
      <audio
        controls
        preload="none"
        src="{route}/{id}"
        aria-label={fill(t('admin.podcast.audio.listen'), { name: file?.filename ?? '' })}
      ></audio>
      {#key id}
        <Checkbox
          id="podcastAudioRemove"
          name="podcastAudioRemove"
          label={t('admin.podcast.audio.remove')}
          checked={removing && !uploaded}
        />
      {/key}
    </div>
  {/if}
  {#if ready}
    <Field
      id="podcastAudioFile"
      label={t(id ? 'admin.podcast.audio.replace' : 'admin.podcast.audio')}
      {locale}
      hint={fill(t('admin.podcast.audio.hint'), { max })}
      hintInline
      {error}
    >
      {#snippet control(attributes)}
        <input
          class="ui-filedrop"
          type="file"
          accept="audio/mpeg,.mp3"
          {...attributes}
          bind:this={input}
          onchange={() => void choose()}
        />
      {/snippet}
    </Field>
    {#if busy}
      <progress max="1" value={share} aria-label={status}></progress>
      <Button type="button" variant="secondary" onclick={halt}
        >{t('admin.podcast.audio.stop')}</Button
      >
    {:else if lost}
      <Button
        type="button"
        variant="secondary"
        onclick={() => lost && (running = send(lost.chosen, lost.file))}
        >{t('admin.podcast.audio.resume')}</Button
      >
    {/if}
    <!-- An error already stands at the field; here it is only spoken. -->
    <p class={['status', error && 'ui-visually-hidden']} role="status">{error || status}</p>
  {:else}
    <p class="ui-hint">{t('admin.podcast.audio.scriptRequired')}</p>
  {/if}
</div>

<style>
  .episode-audio,
  .current {
    display: grid;
    gap: var(--space-1);
    justify-items: start;
  }
  .episode-audio > :global(.ui-field),
  progress,
  audio {
    inline-size: 100%;
    min-inline-size: 0;
  }
  audio {
    max-inline-size: 32rem;
  }
  .current {
    inline-size: 100%;
  }
  .name {
    display: flex;
    flex-wrap: wrap;
    column-gap: var(--space-1);
    margin: 0;
    overflow-wrap: anywhere;
  }
  .status {
    margin: 0;
  }
</style>
