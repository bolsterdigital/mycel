<!-- The form follows the archive: cover, title, description and links. Below the form,
     following by mail has its own forms (lib/admin/follow/FollowByMail.svelte). -->
<script lang="ts">
  import { pickAny } from '@mycel/core';
  import { page } from '$app/state';
  import FollowByMail from '#lib/admin/follow/FollowByMail.svelte';
  import { followPosted } from '#lib/admin/follow/posted.js';
  import { formatWhen } from '#lib/admin/format.js';
  import CoverFields from '#lib/admin/sections/CoverFields.svelte';
  import LinkSlots from '#lib/admin/sections/LinkSlots.svelte';
  import { Field, FormPage, Notice, Fold } from '#lib/admin/ui/index.js';
  import { ui } from '../../../../../../i18n/index.js';
  import type { PageProps } from './$types';

  let { data, form: posted }: PageProps = $props();
  const t = $derived(ui(data.locale));
  // The section's own form and the follow forms post different actions; each reads only its own.
  const followPost = $derived(followPosted(posted));
  const form = $derived(followPost ? null : posted);
  const base = $derived(`/admin/${data.tenant.slug}`);
  const section = $derived(data.section);
  const locale = $derived(data.editLocale ?? data.contentLocale);
  const value = (key: string, initial = '') => form?.values?.[key] ?? initial;
  const heading = $derived(
    section
      ? (pickAny(section.title, locale, data.tenant.defaultLocale) ?? section.slug)
      : t('admin.sections.new')
  );
</script>

<svelte:head><title>{heading} · {data.tenant.name}</title></svelte:head>
<FormPage
  title={heading}
  locale={data.locale}
  breadcrumb={[{ href: `${base}/sections`, label: t('admin.sections.title') }]}
  action="?/save"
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
    {:else if page.url.searchParams.has('saved') && !posted}
      <Notice tone="success">{t('admin.sections.saved')}</Notice>
    {/if}
  {/snippet}
  <input type="hidden" name="contentLocale" value={value('contentLocale', locale)} />
  <input type="hidden" name="baseUpdatedAt" value={value('baseUpdatedAt', section?.updatedAt)} />
  {#if data.media}
    <CoverFields
      id="section-cover"
      label={t('admin.sections.cover')}
      media={data.media}
      upload={data.upload}
      stored={section}
      {value}
      posted={form?.values}
      {base}
      locale={data.locale}
    />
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
  <LinkSlots links={section?.links ?? []} contentLocale={locale} locale={data.locale} {value} />
  <Fold label={t('admin.sections.settings')} open={Boolean(form?.values)}>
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
  </Fold>
  {#snippet after()}
    {#if data.follow}
      <FollowByMail
        kind="section"
        panel={data.follow}
        posted={followPost}
        locale={data.locale}
        timeZone={data.timeZone}
      />
    {/if}{/snippet}
</FormPage>
