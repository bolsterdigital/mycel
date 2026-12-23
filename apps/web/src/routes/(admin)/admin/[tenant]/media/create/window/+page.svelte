<!-- Make an image in the separate image editor and store it here (MY-346); it goes once the built-in
     editor one level up has proven itself. The editor is a window of its own; static/_admin/image-creator.js talks to it, uploads through the library's own route and
     fills the list below from the <template>, so every word on this page comes from the catalog.
     Until that script runs the page says what to do instead, so also when it does not load.
     Rejected: the editor in a frame, which the admin's policy refuses and its login cannot do. -->
<script lang="ts">
  import { Button, CopyField, Notice, PageHeader } from '#lib/admin/ui/index.js';
  import AdminScript from '#lib/admin/trusted/AdminScript.svelte';
  import { ui } from '../../../../../../../i18n/index.js';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
  const t = $derived(ui(data.locale));
  const media = $derived(`/admin/${data.tenant.slug}/media`);
</script>

<svelte:head>
  <title>{t('admin.imageCreator.title')} · {data.tenant.name}</title>
  <AdminScript src="/_admin/image-creator.js" />
</svelte:head>

<main class="page admin">
  <PageHeader
    title={t('admin.imageCreator.title')}
    locale={data.locale}
    breadcrumb={[
      { label: t('admin.media.title'), href: media },
      { label: t('admin.imageEditor.title'), href: `${media}/create` },
      { label: t('admin.imageCreator.title') },
    ]}
    description={t('admin.imageCreator.lead')}
  />
  <div data-image-creator-fallback>
    <Notice>
      <p>{t('admin.imageCreator.script')}</p>
      <p><a href={media}>{t('admin.imageCreator.toMedia')}</a></p>
    </Notice>
  </div>
  <div
    hidden
    data-image-creator={data.creator.origin}
    data-project={data.creator.project}
    data-site={data.tenant.slug}
    data-media={media}
    data-blocked={t('admin.imageCreator.blocked')}
    data-saving={t('admin.imageCreator.saving')}
    data-stored={t('admin.imageCreator.stored')}
    data-signed-out={t('admin.imageCreator.signedOut')}
    data-forbidden={t('admin.imageCreator.forbidden')}
    data-too-large={t('admin.imageCreator.tooLarge')}
    data-rejected={t('admin.imageCreator.rejected')}
    data-unknown={t('admin.imageCreator.unknown')}
  >
    <p>{t('admin.imageCreator.keepOpen')}</p>
    <p><Button type="button" data-open>{t('admin.imageCreator.open')}</Button></p>
    <p role="status" data-status></p>
    <p hidden data-login>
      <a href="/admin/login?{new URLSearchParams({ return: media })}" target="_blank" rel="noopener"
        >{t('admin.imageCreator.login')}</a
      >
    </p>
    <section hidden data-results aria-labelledby="image-creator-results">
      <h2 id="image-creator-results">{t('admin.imageCreator.results')}</h2>
      <p class="ui-hint">{t('admin.imageCreator.alt.hint')}</p>
      <ul class="ui-rows"></ul>
    </section>
    <template>
      <li class="ui-row block">
        <p><a href={media}>{t('admin.imageCreator.view')}</a></p>
        <CopyField
          id="image-creator-alt"
          label={t('admin.imageCreator.alt')}
          value=""
          locale={data.locale}
        />
      </li>
    </template>
  </div>
</main>
