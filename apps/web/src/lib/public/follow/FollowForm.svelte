<!-- Following a section or a podcast by mail: its own signup form, a native form like any other;
     after a post the form's own thank-you takes its place. -->
<script lang="ts">
  import type { ComponentProps } from 'svelte';
  import Blocks from '#lib/blocks/Blocks.svelte';
  import { ui } from '../../../i18n/index.js';

  type Props = ComponentProps<typeof Blocks>;
  let {
    model,
    followed,
    formState,
    locale,
  }: {
    model: Props['model'];
    followed: boolean;
    formState: Props['formState'];
    locale: string;
  } = $props();
  const t = $derived(ui(locale));
  const form = $derived(model.blocks[0]?.type === 'form' ? model.blocks[0].form : null);
</script>

<section class="section-follow" aria-labelledby="follow-by-mail-title">
  <h2 id="follow-by-mail-title">{t('public.sections.follow')}</h2>
  {#if followed}
    <p role="status">{form?.thankYou || t('public.sections.followed')}</p>
  {:else}
    <Blocks {model} {formState} />
  {/if}
</section>
