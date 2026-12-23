<!-- Make an image in the house style of the site. The editor is the MIT package
     `dreamkit-image-editor`; lib/admin/media/ImageEditor.svelte is its host. It is imported after
     hydration: it draws on a canvas, so the server has nothing to render, and a failed download
     gets a sentence instead of a dead form. Until it is there the page says what works without it;
     `<noscript>` would say nothing where a script is blocked or lost.
     Rejected: the editor in a frame or a window, which needs a login and a host of its own. -->
<script lang="ts">
  import { onMount, type Component, type ComponentProps } from 'svelte';
  import type ImageEditor from '#lib/admin/media/ImageEditor.svelte';
  import { Actions, Button, Notice, PageHeader } from '#lib/admin/ui/index.js';
  import { fill, ui } from '../../../../../../i18n/index.js';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
  const t = $derived(ui(data.locale));
  const base = $derived(`/admin/${data.tenant.slug}`);
  const own = $derived(data.style?.ownFonts ?? []);
  const asksFirst = $derived(own.length > 0 && !data.replacedFonts);

  let Editor = $state.raw<Component<ComponentProps<typeof ImageEditor>>>();
  let failed = $state(false);
  onMount(() => {
    import('#lib/admin/media/ImageEditor.svelte').then(
      (module) => (Editor = module.default),
      () => (failed = true)
    );
  });
</script>

<svelte:head>
  <title>{t('admin.imageEditor.title')} · {data.tenant.name}</title>
</svelte:head>

<main class="page admin">
  <PageHeader
    title={t('admin.imageEditor.title')}
    locale={data.locale}
    breadcrumb={[
      { label: t('admin.media.title'), href: `${base}/media` },
      { label: t('admin.imageEditor.title') },
    ]}
    description={t('admin.imageEditor.lead')}
  />
  {#if !data.style}
    <Notice tone="warning"><p>{t('admin.imageEditor.changed')}</p></Notice>
  {:else}
    {#if own.length}
      <Notice tone="warning" live={false} title={t('admin.imageEditor.ownFont.title')}>
        <ul>
          {#each own as font (font.role)}
            <li>{fill(t(`admin.imageEditor.ownFont.${font.role}`), font)}</li>
          {/each}
        </ul>
        <p>{t('admin.imageEditor.ownFont.why')}</p>
        {#if asksFirst}
          <Actions>
            <Button href="?fonts=theme">{t('admin.imageEditor.ownFont.continue')}</Button>
          </Actions>
        {/if}
      </Notice>
    {/if}
    {#if !data.style.chosen}
      <Notice live={false}><p>{t('admin.imageEditor.default')}</p></Notice>
    {/if}
    {#if !asksFirst}
      {#if Editor}
        <Editor style={data.style} choices={data.choices} {base} locale={data.locale} />
      {:else if failed}
        <Notice tone="error"><p>{t('admin.imageEditor.failed')}</p></Notice>
      {:else}
        <Notice live={false}>
          <p>{t('admin.imageEditor.loading')}</p>
          <p><a href="{base}/media">{t('admin.imageEditor.toMedia')}</a></p>
        </Notice>
      {/if}
    {/if}
  {/if}
  {#if data.window}
    <p><a href="{base}/media/create/window">{t('admin.imageEditor.window')}</a></p>
  {/if}
</main>
