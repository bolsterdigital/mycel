<!-- The photos of a gallery as the editor arranges them: a grid of thumbnails cropped as the site
     crops them, each with one line of its description or the signal that it has none, and no field
     outside the dialog of a photo. Empty, it is a surface with one button. Photos come from one
     library for the whole gallery (PhotoPicker), are described one after the other in a dialog
     (PhotoDialog), and move or go through the menu every arranged list has (ArrangeMenu): submits
     to `arrange`, which shows the form again with nothing saved, so all of it works without
     JavaScript. With it a photo can be dragged to its place too (drag.ts), and files dropped on
     the grid are added to it, or one on a tile takes that photo's place (block-drop.js). The form
     comes back with the focus where the work goes on (`landingOf`), by the `autofocus` of HTML, and
     with the grid where it was in the window (photo-place.js).
     What is typed in a dialog shows on its tile at once: the fields stay the source, and `typed`
     only follows them. Rejected: the layout of the carousel here too (an editor needs the whole
     series in view to order it), a photo without a description that holds up a save (ADR 020 rule
     3), and one page of fields per photo (docs/architecture/admin-patterns.md § Photo grid). -->
<script lang="ts">
  import { onMount, type Snippet } from 'svelte';
  import { creditText, creditWords } from '#lib/blocks/credit.js';
  import type { Arranged } from '#lib/editor/block-form.js';
  import { fill, plural, ui } from '../../../../i18n/index.js';
  import type { MediaChoice } from '../../media-choice.js';
  import AdminScript from '../../trusted/AdminScript.svelte';
  import ArrangeMenu from '../display/ArrangeMenu.svelte';
  import Icon from '../Icon.svelte';
  import { THUMB } from '../thumb.js';
  import { dragPhotos } from './drag.js';
  import PhotoDialog from './PhotoDialog.svelte';
  import PhotoPicker from './PhotoPicker.svelte';
  import { focalClass, landingOf, photosOf, thumbOf, undescribed, type Photo } from './photos.js';
  import './photo-grid.css';

  let {
    id,
    list,
    values,
    media,
    locale,
    work,
    max,
    action,
    base,
    upload,
    arranged,
    refused = [],
    control,
  }: {
    /** The element an issue of the whole list links to. */
    id: string;
    /** The form name of the list, `b.<id>.p.images` or `new.p.images`. */
    list: string;
    values: Readonly<Record<string, string>>;
    media: readonly MediaChoice[];
    /** The language of the screen, and of the content it shows. */
    locale: string;
    work: string;
    max: number;
    /** The form action of every button that changes the list. */
    action: string;
    base: string;
    /** The operator may upload. */
    upload: boolean;
    /** What a button of a list just did; the grid takes the focus when it was one of its own. */
    arranged?: Arranged | undefined;
    /** What the last save refused in this list, by form name, in words. */
    refused?: readonly { name: string; words: string }[];
    /** The form field of one photo: its place, the field's key and the file it shows now. */
    control: Snippet<[number, string, MediaChoice | undefined]>;
  } = $props();

  const t = $derived(ui(locale));
  const p = (key: 'edit' | 'more' | 'earlier' | 'later' | 'remove' | 'drag') =>
    t(`admin.block.photos.${key}`);
  /** What changed in the dialogs since the page came, by the photo's place. */
  let typed = $state<Record<number, Partial<Photo>>>({});
  /** Images chosen from what the script fetched, which the page did not have. */
  let fetched = $state<Record<string, MediaChoice>>({});
  const stored = $derived(photosOf(values, list, work));
  const photos = $derived(stored.map((photo) => ({ ...photo, ...typed[photo.index] })));
  const held = $derived(photos.map((photo) => photo.id));
  const missing = $derived(photos.filter(undescribed));
  const landing = $derived(landingOf(arranged, list, stored));
  /** Back from a step of this grid: its first picture stands where it did, with the photos in it. */
  const back = $derived(!!landing);
  const left = $derived(arranged?.list === list ? arranged.left : []);
  const full = $derived(photos.length >= max);
  const choiceOf = (mediaId: string) => media.find((m) => m.id === mediaId) ?? fetched[mediaId];
  const dialogId = (index: number) => `${id}-${index}-photo`;
  /** Why the last save refused a photo, each reason once: two fields can share one. */
  const refusedAt = (index: number) => [
    ...new Set(refused.filter((r) => r.name.startsWith(`${list}.${index}.`)).map((r) => r.words)),
  ];
  const sourceOf = (photo: Photo, choice: MediaChoice | undefined) => {
    const credit = choice?.card ? creditText(choice.card.credit, creditWords(ui(work))) : '';
    return {
      open: refused.some((r) => r.name.startsWith(`${list}.${photo.index}.credit`)),
      current: photo.credited
        ? t('admin.block.photos.source.own')
        : credit
          ? fill(t('admin.block.photos.source.file'), { credit })
          : t('admin.block.photos.source.none'),
    };
  };

  let root: HTMLElement;
  /** A field of a dialog changed: its tile says the same. */
  function follow(input: EventTarget | null) {
    if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)) return;
    if (!input.name.startsWith(`${list}.`)) return;
    const [at = '', key, part] = input.name.slice(list.length + 1).split('.');
    const index = Number(at);
    if (key === 'alt' && part === work) typed[index] = { ...typed[index], alt: input.value };
    if (!(input instanceof HTMLInputElement)) return;
    if (key === 'decorative') typed[index] = { ...typed[index], decorative: input.checked };
    if (key === 'credit' && part === 'present')
      typed[index] = { ...typed[index], credited: input.checked };
    if (key === 'mediaId' && input.checked) {
      if (input.dataset.choice) fetched[input.value] = JSON.parse(input.dataset.choice);
      typed[index] = { ...typed[index], id: input.value };
    }
  }
  /** Opens a photo from its own tile, also from a neighbour's dialog, so closing comes back there. */
  function show(index: number, event: Event) {
    const dialog = document.getElementById(dialogId(index));
    if (!(dialog instanceof HTMLDialogElement)) return;
    event.preventDefault();
    root.querySelector<HTMLDialogElement>('dialog[open]')?.close();
    document.getElementById(`${id}-${index}-edit`)?.focus();
    dialog.showModal();
  }
  onMount(() => {
    // What the browser put back in the fields before this ran (a reload, the back button).
    for (const input of root.querySelectorAll('[name]')) follow(input);
    const enter = (event: KeyboardEvent) => {
      // Enter goes on to the next photo, as the filled button does; it never saves the page.
      if (event.key !== 'Enter' || event.isComposing) return;
      if (!(event.target instanceof HTMLInputElement)) return;
      const dialog = event.target.closest('dialog');
      const index = photos.findIndex((photo) => dialogId(photo.index) === dialog?.id);
      if (index < 0) return;
      event.preventDefault();
      if (index < photos.length - 1) show(index + 1, event);
      else dialog?.close();
    };
    root.addEventListener('keydown', enter);
    const undo = [
      dragPhotos(root, (from, to) => ({ action, value: `${list}|to|${from}|${to}` })),
      () => root.removeEventListener('keydown', enter),
    ];
    return () => undo.forEach((step) => step());
  });
</script>

<svelte:head><AdminScript src="/_admin/photo-place.js" blocking={back} /></svelte:head>

{#snippet add(first: boolean)}
  <!-- svelte-ignore a11y_autofocus (the page came back from this grid's own button) -->
  <button
    class={['ui-button', !first && 'secondary']}
    type="button"
    commandfor="{id}-library-dialog"
    command="show-modal"
    autofocus={landing?.on === 'choose'}
    ><Icon name={first ? 'image' : 'plus'} />{t(
      first ? 'admin.block.photos.choose' : 'admin.block.photos.add'
    )}</button
  >
{/snippet}

<div
  {id}
  class="ui-photos"
  role="group"
  aria-label={t('admin.block.list.images')}
  tabindex="-1"
  bind:this={root}
  oninput={(event) => follow(event.target)}
  onchange={(event) => follow(event.target)}
  data-photo-grid
  data-photo-drop={upload ? (full ? '' : `${id}-library`) : undefined}
  data-held={held.join(' ')}
  data-refused={refused.some((r) => r.name === list) ? '' : undefined}
>
  <input type="hidden" name="{list}.rows" value={stored.length} />
  {#if photos.length === 0}
    <div class="ui-photos-empty">
      {@render add(true)}
      {#if upload}<p class="ui-photos-drop">{t('admin.block.photos.drop')}</p>{/if}
      <p class="ui-hint">{fill(t('admin.block.photos.max'), { max })}</p>
    </div>
  {:else}
    <div class="ui-photos-head">
      <p>
        {plural(t, 'admin.block.photos.count', photos.length)}{#if missing.length}{' · '}<strong
            >{plural(t, 'admin.block.photos.undescribed', missing.length)}</strong
          >{/if}
      </p>
      {#if missing[0]}
        {@const first = missing[0].index}
        <!-- svelte-ignore a11y_autofocus (the page came back from this grid's own button) -->
        <button
          class="ui-button secondary"
          type="button"
          commandfor={dialogId(first)}
          command="show-modal"
          onclick={(event) => show(first, event)}
          autofocus={landing?.on === 'describe'}
          data-photos-describe>{t('admin.block.photos.describe')}</button
        >
      {/if}
    </div>
  {/if}
  {#if left.length}
    <p class="ui-photos-left" role="status">
      <Icon name="triangle-alert" />
      {fill(t('admin.block.photos.left'), { max, files: left.join(', ') })}
    </p>
  {/if}
  {#if photos.length}
    <ol class="ui-photo-grid">
      {#each photos as photo (photo.index)}
        {@const i = photo.index}
        {@const n = i + 1}
        {@const choice = choiceOf(photo.id)}
        {@const src = thumbOf(base, choice)}
        {@const words = refusedAt(i)}
        <li class="ui-photo" data-photo={i} data-refused={words.length ? '' : undefined}>
          {#if src}
            <img
              {src}
              class={focalClass(choice)}
              alt=""
              width={THUMB.choice.width}
              height={THUMB.choice.height}
              loading={back ? 'eager' : 'lazy'}
              decoding={back ? 'sync' : 'async'}
            />
          {:else}
            <p class="ui-photo-gone">
              {fill(t('admin.block.photos.gone'), { file: choice?.label ?? photo.id })}
            </p>
          {/if}
          <p class={['ui-photo-words', (words.length || undescribed(photo)) && 'attention']}>
            {#if words.length}<Icon name="triangle-alert" /><span
                >{t('admin.block.photos.refused')}</span
              >
            {:else if photo.decorative}<span>{t('admin.block.image.decorative')}</span>
            {:else if undescribed(photo)}<Icon name="triangle-alert" /><span
                >{t('admin.block.image.altMissing')}</span
              >
            {:else}<span lang={work}>{photo.alt}</span>{/if}
          </p>
          <div class="ui-photo-actions">
            <!-- svelte-ignore a11y_autofocus (the page came back from this grid's own button) -->
            <button
              id="{id}-{i}-edit"
              class="ui-photo-edit"
              type="button"
              commandfor={dialogId(i)}
              command="show-modal"
              aria-label={fill(t('admin.block.photos.editOf'), { n })}
              autofocus={landing?.on === 'photo' && landing.index === i}>{p('edit')}</button
            >
            <ArrangeMenu
              {action}
              {list}
              index={i}
              count={photos.length}
              label={fill(t('admin.block.photos.moreFor'), { n })}
              words={{
                more: p('more'),
                earlier: p('earlier'),
                later: p('later'),
                remove: p('remove'),
              }}
              focus={landing?.on === 'menu' && landing.index === i ? landing.step : undefined}
            />
          </div>
          {#if photos.length > 1}
            <!-- After the button, whose photo it lies on. Not for a screen reader or the keyboard,
                 which have the menu. -->
            <span class="ui-photo-grip" title={p('drag')} aria-hidden="true" data-photo-grip
              ><Icon name="grip-vertical" /></span
            >
          {/if}
          <input type="hidden" name="{list}.{i}.from" value={values[`${list}.${i}.from`] ?? ''} />
          <PhotoDialog
            id={dialogId(i)}
            index={i}
            count={photos.length}
            {locale}
            picture={choice?.card
              ? {
                  src: `${base}/media/${choice.id}/variant/${choice.card.file}`,
                  width: choice.card.width,
                  height: choice.card.height,
                }
              : src
                ? { src, width: THUMB.choice.width, height: THUMB.choice.height }
                : null}
            missing={fill(t('admin.block.photos.gone'), { file: choice?.label ?? photo.id })}
            refused={words}
            replaced={photo.id !== stored[i]?.id && !!photo.alt.trim()}
            source={sourceOf(photo, choice)}
            go={(step, event) => show(i + step, event)}
          >
            {#snippet field(key)}{@render control(i, key, choice)}{/snippet}
          </PhotoDialog>
        </li>
      {/each}
      {#if !full}<li class="ui-photo-add">{@render add(false)}</li>{/if}
    </ol>
    {#if full}<p class="ui-hint">{fill(t('admin.block.photos.full'), { max })}</p>{/if}
  {/if}
  {#if !full}
    <PhotoPicker
      id="{id}-library"
      {list}
      title={t(photos.length ? 'admin.block.photos.add' : 'admin.block.photos.choose')}
      {locale}
      options={media}
      {held}
      room={max - photos.length}
      {action}
      {base}
      {upload}
    />
  {/if}
</div>
