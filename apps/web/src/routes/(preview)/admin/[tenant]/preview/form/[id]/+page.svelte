<!-- A form on its own as the site shows it, inside the frame of the form builder. What it is and
     that it cannot be sent stands beside the frame, in the admin's language. -->
<script lang="ts">
  import Form from '#lib/blocks/Form.svelte';
  import { ui } from '../../../../../../../i18n/index.js';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
</script>

<svelte:head>
  {#each data.theme.preload as font (font)}
    <link rel="preload" href={font} as="font" type="font/woff2" crossorigin="anonymous" />
  {/each}
  <link rel="stylesheet" href={data.theme.href} />
  <title>{ui(data.admin)('admin.forms.publicPreview')}</title>
</svelte:head>

<main class="page">
  <Form
    form={data.form}
    variant="default"
    width="content"
    model={data.model}
    state={null}
    preview=""
  />
</main>
