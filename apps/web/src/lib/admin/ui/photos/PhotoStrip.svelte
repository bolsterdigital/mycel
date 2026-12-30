<!-- A gallery at rest: its first photos cropped as the site crops them, how many there are and
     how the page lays them out. At most eight, because a closed block is there to recognise and
     not to read; the rest is a number. A photo that cannot be shown keeps its place and says so
     under the strip, as an image block does. When the block closes, edit-screen.js takes over the
     pictures its grid shows by then (`data-rest-photo`). Rejected: the descriptions as a list (what
     stood here, which shows words where the page shows photos) and the layout drawn in small. -->
<script lang="ts">
  import { plural, ui } from '../../../../i18n/index.js';
  import type { MediaChoice } from '../../media-choice.js';
  import { THUMB } from '../thumb.js';
  import { focalClass, photosOf, thumbOf } from './photos.js';
  import './photo-grid.css';

  let {
    list,
    values,
    media,
    locale,
    work,
    base,
    layout,
  }: {
    /** The form name of the list, whose values say what is shown. */
    list: string;
    values: Readonly<Record<string, string>>;
    media: readonly MediaChoice[];
    locale: string;
    work: string;
    base: string;
    /** The choices that say how the page lays the photos out, by the name of their field. */
    layout: readonly { from: string; label: string }[];
  } = $props();

  const SHOWN = 8;
  const t = $derived(ui(locale));
  const photos = $derived(
    photosOf(values, list, work).map((photo) => {
      const choice = media.find((m) => m.id === photo.id);
      return { index: photo.index, choice, src: thumbOf(base, choice) };
    })
  );
  const gone = $derived(photos.filter((photo) => !photo.src).length);
</script>

<div class="ui-photo-strip">
  {#if photos.length}
    <!-- Decorative here: the block's name and the line under it say what this is. -->
    <div class="ui-photo-strip-photos" aria-hidden="true">
      {#each photos.slice(0, SHOWN) as { index, choice, src } (index)}
        {#if src}
          <img
            {src}
            class={focalClass(choice)}
            alt=""
            width={THUMB.choice.width}
            height={THUMB.choice.height}
            loading="lazy"
            decoding="async"
            data-rest-photo={index}
          />
        {:else}
          <span class="ui-photo-strip-gone"></span>
        {/if}
      {/each}
      {#if photos.length > SHOWN}
        <span class="ui-photo-strip-more">+{photos.length - SHOWN}</span>
      {/if}
    </div>
    <p>
      {plural(
        t,
        'admin.block.photos.count',
        photos.length
      )}{#each layout as part (part.from)}{' · '}<span data-rest-option={part.from}
          >{part.label}</span
        >{/each}
    </p>
    {#if gone}<p class="ui-hint">{plural(t, 'admin.block.photos.goneCount', gone)}</p>{/if}
  {:else}
    <p class="ui-hint">{t('admin.block.photos.empty')}</p>
  {/if}
</div>
