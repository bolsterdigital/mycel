<!-- The form follows the archive: cover, title, description and links. Fixed link slots have
     native controls and keep their order and state without client scripts. -->
<script lang="ts">
  import { MAX_SECTION_LINKS, pickAny, SectionLinkKind } from '@mycel/core';
  import { page } from '$app/state';
  import { formatWhen } from '#lib/admin/format.js';
  import ImagePlacementFields from '#lib/admin/header-fields/ImagePlacementFields.svelte';
  import { placementValues } from '#lib/admin/header-fields/placement-fields.js';
  import AdminScript from '#lib/admin/trusted/AdminScript.svelte';
  import { Field, Fieldset, FormPage, MediaPicker, Notice, Select } from '#lib/admin/ui/index.js';
  import { fill, ui } from '../../../../../../i18n/index.js';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
  const t = $derived(ui(data.locale));
  const base = $derived(`/admin/${data.tenant.slug}`);
  const section = $derived(data.section);
  const locale = $derived(data.editLocale ?? data.contentLocale);
  const value = (key: string, initial = '') => form?.values?.[key] ?? initial;
  const heading = $derived(
    section
      ? (pickAny(section.title, locale, data.tenant.defaultLocale) ?? section.slug)
      : t('admin.sections.new')
  );
  const imageId = $derived(value('imageId', section?.imageId));
  const cover = $derived(data.media?.find((media) => media.id === imageId));
  const placement = $derived(placementValues('imagePlacement', section?.imagePlacement));
  const frameValue = (key: string) =>
    form?.values ? (form.values[key] ?? '') : (placement[key] ?? '');
  const slots = Array.from({ length: MAX_SECTION_LINKS }, (_, index) => index);
  const kinds = $derived(
    SectionLinkKind.options.map((kind) => ({
      value: kind,
      label: t(`admin.sections.kind.${kind}`),
    }))
  );
</script>

<svelte:head><title>{heading} · {data.tenant.name}</title></svelte:head>
<FormPage
  title={heading}
  locale={data.locale}
  breadcrumb={[{ href: `${base}/sections`, label: t('admin.sections.title') }]}
  submit={t('admin.people.save')}
  cancel={{ href: `${base}/sections`, label: t('admin.people.cancel') }}
>
  {#snippet notices()}
    {#if form?.error}
      <Notice tone="error">
        {t(form.error)}
        {#if form.conflictAt}
          {@const when = formatWhen(form.conflictAt, {
            locale: data.locale,
            zone: data.timeZone,
            relative: false,
          })}
          <p>
            {t('admin.sections.lastChanged')}
            <time datetime={when.iso}>{when.text}</time>
          </p>
        {/if}
      </Notice>
    {:else if page.url.searchParams.has('saved')}
      <Notice tone="success">{t('admin.sections.saved')}</Notice>
    {/if}
  {/snippet}
  <input type="hidden" name="contentLocale" value={value('contentLocale', locale)} />
  <input type="hidden" name="baseUpdatedAt" value={value('baseUpdatedAt', section?.updatedAt)} />
  {#if data.media}
    <MediaPicker
      id="section-cover"
      name="imageId"
      label={t('admin.sections.cover')}
      locale={data.locale}
      {base}
      options={data.media}
      upload={data.upload}
      value={imageId}
    />
    {#if cover}
      <ImagePlacementFields
        name="imagePlacement"
        picker="imageId"
        media={cover}
        {base}
        locale={data.locale}
        layout="cover"
        read={frameValue}
      />
      <AdminScript src="/_admin/image-placement.js" />
    {/if}
  {/if}
  <Field
    id="section-title"
    name="title"
    maxlength={200}
    required={!Object.keys(section?.title ?? {}).some((language) => language !== locale)}
    label={t('admin.sections.name')}
    locale={data.locale}
    value={value('title', section?.title[locale])}
  />
  <Field id="section-description" label={t('admin.sections.description')} locale={data.locale}>
    {#snippet control(attributes)}
      <textarea name="description" rows="4" maxlength={2000} {...attributes}
        >{value('description', section?.description?.[locale])}</textarea
      >
    {/snippet}
  </Field>
  <details class="ui-fold" data-section-links open={Boolean(section?.links.length || form?.values)}>
    <summary>{t('admin.sections.links')}</summary>
    {#each slots as index (index)}
      {@const link = section?.links[index]}
      {@const name = `link.${index}`}
      {@const url = value(`${name}.url`, link?.url)}
      {@const label = value(`${name}.label`, link?.label?.[locale])}
      <div class="section-link" id="section-link-{index}">
        <Fieldset
          legend={fill(t('admin.sections.link'), { n: index + 1 })}
          collapsed={url || label ? undefined : false}
        >
          <Select
            id="{name}-kind"
            name="{name}.kind"
            label={t('admin.sections.kind')}
            locale={data.locale}
            options={kinds}
            value={value(`${name}.kind`, link?.kind ?? 'website')}
          />
          <Field
            id="{name}-url"
            name="{name}.url"
            type="url"
            label={t('admin.sections.url')}
            locale={data.locale}
            value={url}
          />
          <div class="custom-label">
            <Field
              id="{name}-label"
              name="{name}.label"
              maxlength={100}
              label={t('admin.sections.label')}
              locale={data.locale}
              value={label}
            />
          </div>
        </Fieldset>
      </div>
    {/each}
  </details>
  <details class="ui-fold" open={Boolean(form?.values)}>
    <summary>{t('admin.sections.settings')}</summary>
    <Field
      id="section-slug"
      name="slug"
      readonly={Boolean(section)}
      maxlength={63}
      label={t('admin.people.slug')}
      locale={data.locale}
      value={value('slug', section?.slug)}
    />
    <Field
      id="section-order"
      name="order"
      type="number"
      min={0}
      max={10000}
      required
      label={t('admin.sections.order')}
      locale={data.locale}
      value={value('order', String(section?.order ?? 0))}
    />
  </details>
</FormPage>

<style>
  .section-link:not(:has(:global(option[value='other']:checked))) .custom-label {
    display: none;
  }
</style>
