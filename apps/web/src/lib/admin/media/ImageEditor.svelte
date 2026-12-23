<!-- The host of the `dreamkit-image-editor` package in Media
     (docs/reference/media.md § Making an image): this site's style and photos go in, a PNG comes
     out and goes through the ordinary upload. Every image that was stored gets a row with the way to
     it and its alt text, which a file in Media has no field for.

     The editor locks "Store in Media" for an image that is already there: the button then starts
     the next one. An upload with an unknown outcome is never repeated by itself, because every
     upload makes a new item.

     The package brings its own light colours; the rules below put the admin's tokens in their
     place, so it follows the dark scheme and the admin's focus ring. -->
<script lang="ts">
  import { tick } from 'svelte';
  import {
    draftBrandProfile,
    Editor,
    en,
    nl,
    type EditorActions,
    type EditorMessages,
    type ExportImage,
    type PhotoPicker,
    type SaveResult,
  } from 'dreamkit-image-editor';
  import { Actions, Button, CopyField } from '../ui/index.js';
  import type { MediaChoice } from '../media-choice.js';
  import { fill, ui } from '../../../i18n/index.js';
  import {
    copyOrigin,
    fontSource,
    imageName,
    noPhoto,
    offerCopy,
    upload,
    type EditorStyle,
  } from './image-editor.js';
  import PhotoSource from './PhotoSource.svelte';

  let {
    style,
    choices,
    base,
    locale,
  }: { style: EditorStyle; choices: readonly MediaChoice[]; base: string; locale: string } =
    $props();
  const t = $derived(ui(locale));

  // An open design keeps the style it started with, also when the page's data is read again.
  // svelte-ignore state_referenced_locally
  const { key, logo, fonts } = style;
  // svelte-ignore state_referenced_locally
  const [first, ...others] = style.profiles.map((profile) => draftBrandProfile.parse(profile));
  const messages: EditorMessages = $derived({
    ...(locale === 'nl' ? nl : en),
    unreadable: () => t('admin.imageEditor.fontsFailed'),
    unavailable: () => t('admin.imageEditor.fontsFailed'),
    logoFailed: t('admin.imageEditor.logoFailed'),
  });

  interface Stored {
    id: string;
    title: string;
    alt: string;
    photo: { id: string; confirmed: boolean } | null;
    origin: 'done' | 'busy' | 'failed';
    /** Asked for again by hand, so the row also says that it worked. */
    retried?: boolean;
  }
  let round = $state(0);
  let photo = $state(noPhoto());
  let stored = $state<Stored[]>([]);
  let signedOut = $state(false);
  let progress = $state(0);
  let host: HTMLElement;

  async function origin(row: Stored) {
    if (!row.photo) return;
    row.origin = 'busy';
    row.origin = (await copyOrigin(base, row.id, row.photo)) ? 'done' : 'failed';
  }

  /** The button goes once it worked, so what took its place gets the focus. */
  async function retry(row: Stored, at: Element | null) {
    row.retried = true;
    await origin(row);
    await tick();
    if (row.origin === 'done') at?.querySelector<HTMLElement>('[data-origin-done]')?.focus();
  }

  async function save(image: ExportImage): Promise<SaveResult> {
    const used =
      photo.shown && photo.facts ? { id: photo.facts.id, confirmed: photo.confirmed } : null;
    signedOut = false;
    progress = 0;
    const file = new File([image.bytes], imageName(image.title), { type: 'image/png' });
    const sent = await upload(`${base}/media/upload`, file, (percent) => (progress = percent));
    if (!sent.choice) {
      signedOut = sent.reason === 'signed-out';
      return { message: sent.error || t(`admin.imageEditor.${REASONS[sent.reason ?? 'unknown']}`) };
    }
    stored.unshift({
      id: sent.choice.id,
      title: image.title,
      alt: image.alt,
      photo: used,
      origin: used ? 'busy' : 'done',
    });
    await origin(stored[0]!);
    return {
      message: t('admin.imageEditor.stored'),
      complete: { label: t('admin.imageEditor.again'), action: () => void again() },
    };
  }
  const REASONS = {
    'signed-out': 'signedOut',
    forbidden: 'forbidden',
    'too-large': 'tooLarge',
    rejected: 'rejected',
    unknown: 'unknown',
  } as const;

  /** A new, empty design. The button that asked for it goes, so the first field takes the focus. */
  async function again() {
    photo = noPhoto();
    round += 1;
    await tick();
    host.querySelector('textarea')?.focus();
  }

  async function readLogo() {
    const response = await fetch(logo ?? '');
    if (!response.ok) throw new Error('logo unavailable');
    return response.blob();
  }
</script>

{#snippet photoPicker(picker: PhotoPicker)}
  <PhotoSource {picker} {photo} {choices} {base} {locale} />
{/snippet}

{#snippet actions({ save, download }: EditorActions)}
  {#if save?.busy}
    <progress max="100" value={progress} aria-label={t('admin.imageEditor.saving')}></progress>
  {/if}
  <Actions>
    {#if save}
      <Button
        type="button"
        disabled={save.disabled}
        aria-disabled={save.busy}
        aria-describedby={save.descriptionId}
        onclick={() => void save.run()}>{save.label}</Button
      >
    {/if}
    <Button variant="secondary" type="button" disabled={download.disabled} onclick={download.run}
      >{download.label}</Button
    >
  </Actions>
{/snippet}

<div class="image-editor" bind:this={host} data-image-editor>
  <Editor
    contextKey="{key}:{round}"
    profiles={[first!, ...others]}
    {messages}
    {photoPicker}
    {actions}
    showHeading={false}
    initialTitle=""
    initialCaption=""
    resolveFont={async (font) => fontSource({ fonts }, font)}
    resolveLogo={readLogo}
    saveAction={{
      label: t('admin.imageEditor.save'),
      hint: t('admin.imageEditor.save.public'),
      busyLabel: t('admin.imageEditor.saving'),
      save,
    }}
  />
  {#if signedOut || photo.problem === 'signedOut'}
    <p>
      <a
        href="/admin/login?{new URLSearchParams({ return: `${base}/media` })}"
        target="_blank"
        rel="noopener">{t('admin.imageEditor.login')}</a
      >
    </p>
  {/if}
  {#if stored.length}
    <section aria-labelledby="stored-images">
      <h2 id="stored-images">{t('admin.imageEditor.results')}</h2>
      <p class="ui-hint">{t('admin.imageEditor.alt.hint')}</p>
      <ul class="ui-rows">
        {#each stored as row (row.id)}
          <li class="ui-row block" {@attach (node) => void offerCopy(node)}>
            <p>
              <a href="{base}/media/{row.id}"
                >{fill(t('admin.imageEditor.view'), { title: row.title })}</a
              >
            </p>
            <CopyField
              id="alt-{row.id}"
              label={t('admin.imageEditor.alt')}
              value={row.alt}
              {locale}
            />
            {#if row.retried && row.origin === 'done'}
              <p role="status" tabindex="-1" data-origin-done>
                {t('admin.imageEditor.origin.done')}
              </p>
            {:else if row.origin === 'failed' || row.retried}
              {#if row.origin === 'failed'}
                <p role="alert">{t('admin.imageEditor.origin.failed')}</p>
              {/if}
              <Button
                variant="secondary"
                type="button"
                aria-disabled={row.origin === 'busy'}
                onclick={(event: MouseEvent) => {
                  if (row.origin !== 'busy')
                    void retry(row, (event.currentTarget as Element).closest('li'));
                }}>{t('admin.imageEditor.origin.retry')}</Button
              >
            {/if}
          </li>
        {/each}
      </ul>
    </section>
  {/if}
</div>

<style>
  .image-editor :global(.editor) {
    width: 100%;
    max-width: var(--admin-width);
    margin: var(--space-3) 0 var(--space-4);
    gap: var(--space-4);
  }
  /* The picker has the admin's own fields; these rules are for the package's. */
  .image-editor
    :global(
      .editor
        :is(
          textarea,
          input:not([type='radio'], [type='range']),
          button:not(.ui-button),
          .choice
        ):not(.photo-source *)
    ) {
    background: var(--color-surface-bg);
    color: var(--color-surface-fg);
    border: var(--border-width) solid var(--color-control-border);
    border-radius: var(--radius);
  }
  .image-editor :global(.editor .choice:has(:checked)) {
    background: var(--color-selected-bg);
    color: var(--color-selected-fg);
    border-color: var(--color-accent);
  }
  .image-editor :global(.editor .choice:hover) {
    border-color: var(--color-accent);
    box-shadow: inset 0 0 0 1px var(--color-accent);
  }
  .image-editor :global(.editor input:is([type='radio'], [type='range'])) {
    accent-color: var(--color-accent);
  }
  .image-editor :global(.editor input[type='range']) {
    background: transparent;
    border: 0;
    padding-inline: 0;
  }
  .image-editor :global(.editor :focus-visible),
  .image-editor :global(.editor .choice:has(:focus-visible)) {
    outline-color: var(--color-focus);
  }
  .image-editor :global(.editor :is([role='status'], .unusable, figcaption)) {
    color: var(--color-text);
  }
  progress {
    width: 100%;
  }
</style>
