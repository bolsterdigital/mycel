<!-- The photo of an image that is being made, from Media. The shared MediaPicker chooses;
     the server says whether the photo may be used; only then does the editor get its pixels. The
     previous photo goes at once, so an image never shows one photo while the page names another. A
     photo whose licence does not allow adapting stays out until the editor confirms it. -->
<script lang="ts">
  import { onMount } from 'svelte';
  import type { PhotoPicker } from 'dreamkit-image-editor';
  import { MediaPicker } from '../ui/index.js';
  import type { MediaChoice } from '../media-choice.js';
  import { fill, ui } from '../../../i18n/index.js';
  import { photoFacts, photoFile, type PhotoState } from './image-editor.js';

  let {
    picker,
    photo,
    choices,
    base,
    locale,
  }: {
    picker: PhotoPicker;
    /** The host's own state, changed here. */
    photo: PhotoState;
    choices: readonly MediaChoice[];
    base: string;
    locale: string;
  } = $props();
  const t = $derived(ui(locale));
  const or = (value: string) => value || t('admin.imageEditor.photo.unknown');

  onMount(() => {
    photo.shown = true;
    return () => {
      photo.shown = false;
    };
  });

  async function choose(id: string) {
    const turn = ++photo.turn;
    picker.remove();
    Object.assign(photo, {
      chosen: id,
      facts: null,
      confirmed: false,
      problem: null,
      refused: '',
      fetching: id !== '',
    });
    if (!id) return;
    const answer = await photoFacts(base, id);
    if (turn !== photo.turn) return;
    photo.fetching = false;
    if (!('facts' in answer)) {
      photo.problem = answer.problem;
      photo.refused = answer.refused ?? '';
      return;
    }
    photo.facts = answer.facts;
    if (!answer.facts.confirm) await place(turn);
  }

  async function place(turn: number) {
    if (!photo.facts) return;
    photo.problem = null;
    photo.fetching = true;
    const file = await photoFile(photo.facts);
    if (turn !== photo.turn) return;
    photo.fetching = false;
    if (file) await picker.select(file);
    else photo.problem = 'photo.failed';
  }

  function confirm(checked: boolean) {
    const turn = ++photo.turn;
    photo.confirmed = checked;
    photo.fetching = false;
    if (checked) void place(turn);
    else picker.remove();
  }
</script>

<!-- `inert` while the image is stored: a photo changed now would not be the one that was sent. -->
<div class="photo-source" inert={picker.busy}>
  <MediaPicker
    id="image-photo"
    name="photo"
    label={t('admin.imageEditor.photo')}
    {locale}
    value={photo.chosen}
    options={choices}
    {base}
    upload
    onchange={(id) => void choose(id)}
  />
  {#if photo.facts}
    <p class="ui-hint" data-photo-facts>
      {fill(t('admin.imageEditor.photo.facts'), {
        maker: or(photo.facts.maker),
        source: or(photo.facts.source),
        licence: or(photo.facts.licence),
      })}
    </p>
    {#if photo.facts.confirm}
      <div class="ui-choice">
        <input
          type="checkbox"
          id="image-photo-confirm"
          aria-describedby="image-photo-confirm-hint"
          checked={photo.confirmed}
          onchange={(event) => confirm(event.currentTarget.checked)}
        />
        <label for="image-photo-confirm">{t('admin.imageEditor.photo.confirm')}</label>
        <p class="ui-hint ui-choice-hint" id="image-photo-confirm-hint">
          {t('admin.imageEditor.photo.confirm.hint')}
        </p>
      </div>
    {/if}
  {/if}
  <p role="status">{photo.fetching ? t('admin.imageEditor.photo.loading') : ''}</p>
  {#if photo.refused || photo.problem}
    <p role="alert" class="ui-error">
      {photo.refused || (photo.problem && t(`admin.imageEditor.${photo.problem}`))}
    </p>
  {/if}
</div>
