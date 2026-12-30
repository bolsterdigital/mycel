<!-- The library a gallery takes its photos from: the dialog of the MediaPicker with a box per
     image instead of a radio, so one visit adds as many as there is room for. The boxes and the
     button are ordinary form values, posted to the screen's `arrange` action, which puts a row per
     photo at the end of the list and shows the form again; without JavaScript that is all of it,
     in the order the library shows. static/_admin/media-picker.js adds search, uploading several
     files with progress per file, and the order the boxes were ticked in. An image the gallery
     already has is marked and cannot be ticked. The names of the boxes are outside the block's
     (`pickName`), so a tick is no change to the document. Rejected: a radio picker per row, which
     held the whole library once for every photo, and adding photos with a request of their own,
     which would be a second way to change the form. -->
<script lang="ts">
  import { pickName, pickOrderName } from '#lib/editor/block-form.js';
  import { fill, plural, ui } from '../../../../i18n/index.js';
  import AdminScript from '../../trusted/AdminScript.svelte';
  import type { MediaChoice } from '../../media-choice.js';
  import Dialog from '../feedback/Dialog.svelte';
  import { THUMB, thumbPath } from '../thumb.js';

  let {
    id,
    list,
    title,
    locale,
    options,
    held,
    room,
    action,
    base,
    upload,
  }: {
    id: string;
    /** The form name of the gallery's list of images. */
    list: string;
    title: string;
    locale: string;
    options: readonly MediaChoice[];
    /** The images the gallery already shows, by id. */
    held: readonly string[];
    /** How many more fit. */
    room: number;
    /** The form action the button posts to. */
    action: string;
    base: string;
    upload: boolean;
  } = $props();

  const t = $derived(ui(locale));
  const offered = $derived(options.filter((o) => !o.document && !o.audio));
  const copy = $derived(
    JSON.stringify({
      search: t('admin.media.picker.search'),
      drop: t('admin.block.photos.pick.upload'),
      more: t('admin.media.picker.more'),
      nothing: t('admin.media.picker.nothing'),
      uploading: t('admin.media.picker.uploading'),
      uploaded: t('admin.block.photos.pick.uploaded'),
      failed: t('admin.media.picker.failed'),
      searchFailed: t('admin.media.picker.searchFailed'),
      notImage: t('admin.block.drop.notImage'),
      held: t('admin.block.photos.pick.held'),
    })
  );

  let ticked = $state(0);
  /** The button was pressed with nothing ticked: the dialog stays, and says what to do. */
  let none = $state(false);
  /** An image can stand in the library and in a search's results at once: it counts once. */
  function count(event: Event & { currentTarget: HTMLElement }) {
    const boxes = event.currentTarget.querySelectorAll<HTMLInputElement>(
      'input[type="checkbox"]:checked'
    );
    ticked = new Set([...boxes].map((box) => box.value)).size;
    if (ticked) none = false;
  }
  function add(event: MouseEvent) {
    if (ticked) return;
    event.preventDefault();
    none = true;
  }
</script>

<div
  {id}
  class="ui-photo-picker"
  data-media-picker
  data-multiple
  data-name={pickName(list)}
  data-choices="{base}/media/choices"
  data-upload={upload ? `${base}/media/upload` : undefined}
  data-copy={copy}
  onchange={count}
>
  <Dialog id="{id}-dialog" {title} {locale} wide stay>
    <p class="ui-hint">{plural(t, 'admin.block.photos.pick.room', room)}</p>
    <div class="ui-media-picker-tools" data-picker-tools></div>
    <p class="ui-hint" data-picker-noscript>
      <a href="{base}/media" target="_blank">{t('admin.media.picker.uploadLink')}</a>
    </p>
    <ul class="ui-media-grid" aria-label={t('admin.media.picker.library')} data-picker-initial>
      {#each offered as o (o.id)}
        {@const taken = held.includes(o.id)}
        <li>
          <label class="ui-media-option">
            <input type="checkbox" name={pickName(list)} value={o.id} disabled={taken} />
            {#if o.thumb}
              <img
                src={thumbPath(base, o.id)}
                alt=""
                width={THUMB.choice.width}
                height={THUMB.choice.height}
                loading="lazy"
              />
            {:else}
              <span class="ui-media-option-blank"></span>
            {/if}
            <span class="ui-media-option-name">{o.label}</span>
            {#if taken}<span class="ui-hint">{t('admin.block.photos.pick.held')}</span>{/if}
          </label>
        </li>
      {/each}
    </ul>
    <ul
      class="ui-media-grid"
      aria-label={t('admin.media.picker.library')}
      data-picker-results
      hidden
    ></ul>
    {#snippet foot()}
      <button
        class="ui-button"
        type="submit"
        formaction={action}
        formnovalidate
        name="arrange"
        value="{list}|pick|0"
        onclick={add}
        data-picker-done
        >{ticked
          ? plural(t, 'admin.block.photos.pick.add', ticked)
          : t('admin.block.photos.pick.none')}</button
      >
      <span role="status"
        >{none
          ? t('admin.block.photos.pick.first')
          : ticked > room
            ? fill(t('admin.block.photos.pick.over'), { n: ticked, room })
            : ''}</span
      >
    {/snippet}
  </Dialog>
  <input type="hidden" name={pickOrderName(list)} value="" data-picker-order />
  <AdminScript src="/_admin/media-picker.js" />
</div>
