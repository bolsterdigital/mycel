<!-- The selection and all three optional frames are native form fields. The two scaled previews
     share the public positioning rules and follow the stored form values on a server render. -->
<script lang="ts">
  import { ImageFraming, type ImagePlacement } from '@mycel/core';
  import { ui } from '../../../i18n/index.js';
  import type { MediaChoice } from '../media-choice.js';
  import FramePreviews from './FramePreviews.svelte';
  import { framingFrom } from './placement-fields.js';
  import { Button, Checkbox, Choices, Field, Fieldset, Fold } from '#lib/admin/ui/index.js';

  let {
    name,
    picker,
    media,
    base,
    locale,
    layout,
    read,
    fallback = '',
    suggest,
  }: {
    name: string;
    picker: string;
    media: MediaChoice;
    base: string;
    locale: string;
    layout: 'person' | 'overview' | 'cover' | 'split' | 'standard' | 'compact';
    read: (key: string) => string;
    fallback?: string;
    /** Where a crop of the saved image can be asked for; absent where none can be. */
    suggest?: string | undefined;
  } = $props();

  const t = $derived(ui(locale));
  const matching = $derived(read(`${name}.mediaId`) === media.id);
  const stored = (key: string) => (matching ? read(key) : '');
  const framing = (slot: string) => {
    const result = ImageFraming.safeParse(framingFrom(stored, `${name}.${slot}`));
    return result.success ? result.data : undefined;
  };
  const placement: ImagePlacement = $derived({
    mediaId: media.id,
    framing: framing('framing'),
    narrow: framing('narrow'),
    wide: framing('wide'),
  });
  const focal = $derived(media.focal ?? { x: 0.5, y: 0.5 });
  const reset = $derived(stored(`${name}.reset`) === 'on');
  const source = $derived(
    focal.mode === 'auto' ? t('admin.placement.sourceAuto') : t('admin.placement.sourceMedia')
  );
</script>

{#snippet controls(slot: 'framing' | 'narrow' | 'wide', label: string)}
  {@const key = `${name}.${slot}`}
  {@const mode = stored(`${key}.mode`) || 'inherit'}
  <div class="placement-controls" data-placement-slot={slot}>
    <Choices
      id="{key}-mode"
      name="{key}.mode"
      legend={label}
      {locale}
      selected={[mode]}
      options={(['inherit', 'auto', 'manual', 'full'] as const).map((value) => ({
        value,
        label: t(
          value === 'inherit' && slot !== 'framing'
            ? 'admin.placement.same'
            : `admin.placement.${value}`
        ),
      }))}
    />
    <div class="placement-position">
      {#each ['x', 'y'] as const as axis (axis)}
        <Field
          id="{key}.{axis}"
          name="{key}.{axis}"
          type="number"
          label={t(`admin.placement.${axis}`)}
          {locale}
          min="0"
          max="100"
          step="any"
          inputmode="decimal"
          value={stored(`${key}.${axis}`) || '50'}
        />
      {/each}
    </div>
  </div>
{/snippet}

<Fold
  class="image-placement"
  label={t('admin.placement.label')}
  data-image-placement
  data-picker={picker}
  data-layout={layout}
  data-fallback={fallback}
  data-focal={focal.mode}
>
  <p class="ui-hint" data-placement-source>{source}</p>
  <p class="ui-hint" data-placement-replaced hidden>{t('admin.placement.replaced')}</p>
  <div data-placement-fields>
    <input type="hidden" name="{name}.shown" value="on" />
    <input type="hidden" name="{name}.mediaId" value={media.id} data-placement-media />
    <FramePreviews {media} {base} {locale} placement={reset ? undefined : placement} />
    {#if suggest}
      <div class="placement-suggest">
        <Button variant="secondary" href={suggest}>{t('admin.assist.crop')}</Button>
        <p class="ui-hint">{t('admin.assist.crop.saved')}</p>
      </div>
    {/if}
    <p class="ui-hint">{t('admin.placement.hint')}</p>
    {@render controls('framing', t('admin.placement.general'))}
    <Fieldset legend={t('admin.placement.exceptions')}>
      {@render controls('narrow', t('admin.placement.narrow'))}
      {@render controls('wide', t('admin.placement.wide'))}
    </Fieldset>
    <div data-placement-reset>
      <Checkbox
        id="{name}-reset"
        name="{name}.reset"
        label={t('admin.placement.reset')}
        checked={reset}
      />
    </div>
  </div>
</Fold>

<style>
  :global(.image-placement) {
    min-width: 0;
    margin-block: 0.75rem;
  }
  .placement-suggest {
    display: grid;
    gap: 0.25rem;
    justify-items: start;
    margin-block: 0.75rem;
  }
  .placement-position {
    display: grid;
    gap: 0.75rem;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 10rem), 1fr));
  }
  :global(.image-placement) :global(.ui-choice > label) {
    display: flex;
    align-items: center;
    min-block-size: 44px;
    min-inline-size: 44px;
    hyphens: none;
    overflow-wrap: normal;
  }
  .placement-controls:not(:has(:global(input[type='radio'][value='manual']:checked)))
    .placement-position {
    display: none;
  }
  .placement-position {
    margin-block-start: 0.5rem;
  }
</style>
