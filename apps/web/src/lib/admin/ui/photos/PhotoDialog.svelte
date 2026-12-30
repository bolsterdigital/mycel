<!-- One photo of a gallery to look at and describe: the photo large, its description first, then
     what changes less often, and at the end the maker, folded. Its fields belong to the edit form
     and keep their names, so the form's own save stores them and closing loses nothing. Previous
     and next go through the series without a trip back to the grid; they need the script, and
     without scripting the grid's buttons open each photo (photo-grid.css). Rejected: the fields on
     the tile (24 photos of fourteen fields are the wall this replaces) and a panel beside the
     grid, which leaves the photo as small as its tile and has no room on a phone. -->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import { fill, ui } from '../../../../i18n/index.js';
  import Fieldset from '../form/Fieldset.svelte';
  import Dialog from '../feedback/Dialog.svelte';

  let {
    id,
    index,
    count,
    locale,
    picture,
    missing,
    refused,
    replaced,
    source,
    field,
    go,
  }: {
    /** The dialog's id: the tile's button and its neighbours open it by this name. */
    id: string;
    index: number;
    count: number;
    locale: string;
    /** The photo at the size of the dialog, or null when it cannot be shown. */
    picture: { src: string; width: number; height: number } | null;
    /** What is said instead of a photo that cannot be shown. */
    missing: string;
    /** Why the last save refused this photo. */
    refused: readonly string[];
    /** Another file was chosen here since the page came, under the description of the old one. */
    replaced: boolean;
    /** Who made it, as the fold says it before it opens; and whether a refusal is in there. */
    source: { current: string; open: boolean };
    /** The form field of this photo, by its key. */
    field: Snippet<[string]>;
    /** Shows the photo this many places on. */
    go: (step: 1 | -1, event: Event) => void;
  } = $props();

  const t = $derived(ui(locale));
  const last = $derived(index === count - 1);
</script>

<Dialog {id} title={fill(t('admin.block.photos.photo'), { n: index + 1 })} {locale} stay>
  <div class="ui-photo-fields">
    {#if picture}
      <!-- Lazy: a closed dialog has no box, so the browser fetches it when the dialog opens. -->
      <img
        class="ui-photo-large"
        src={picture.src}
        alt=""
        width={picture.width}
        height={picture.height}
        loading="lazy"
      />
    {:else}
      <p class="ui-hint">{missing}</p>
    {/if}
    {#each refused as words (words)}<p class="ui-error">{words}</p>{/each}
    <!-- A file dropped on the tile has its progress and Undo after this line (drop-replace.js). -->
    <p class="ui-hint" role="status" data-photo-shown>
      {replaced ? t('admin.block.photos.replaced') : ''}
    </p>
    {@render field('alt')}
    {@render field('decorative')}
    {@render field('caption')}
    {@render field('mediaId')}
    <Fieldset
      legend={t('admin.block.photos.source')}
      collapsed={!source.open}
      current={source.current}>{@render field('credit')}</Fieldset
    >
  </div>
  {#snippet foot()}
    <span class="ui-photo-place"
      >{fill(t('admin.block.photos.place'), { n: index + 1, count })}</span
    >
    <button
      class="ui-button secondary ui-photo-step"
      type="button"
      disabled={index === 0}
      onclick={(event) => go(-1, event)}>{t('admin.block.photos.previous')}</button
    >
    <button
      class={['ui-button', 'ui-photo-step', last && 'secondary']}
      type="button"
      disabled={last}
      onclick={(event) => go(1, event)}>{t('admin.block.photos.next')}</button
    >
    <button
      class={['ui-button', !last && 'secondary']}
      type="button"
      commandfor={id}
      command="close">{t('admin.media.picker.done')}</button
    >
  {/snippet}
</Dialog>
