<!-- One podcast. The form follows its page: title, description, cover, maker and links; then what
     podcast apps ask, of which the category is the one a feed cannot do without. Publishing stands
     apart under the form, because it opens files that listeners keep and asks for another right, with
     the feeds' addresses and what is still missing; following by mail comes last. Rejected: a switch among the fields, where
     saving a title could publish. -->
<script lang="ts">
  import { pickAny, PODCAST_CATEGORIES } from '@mycel/core';
  import { page } from '$app/state';
  import PodcastPublication from '#lib/admin/podcasts/PodcastPublication.svelte';
  import FollowByMail from '#lib/admin/follow/FollowByMail.svelte';
  import { followPosted } from '#lib/admin/follow/posted.js';
  import CoverFields from '#lib/admin/sections/CoverFields.svelte';
  import LinkSlots from '#lib/admin/sections/LinkSlots.svelte';
  import {
    Checkbox,
    Field,
    Fieldset,
    Fold,
    FormPage,
    Notice,
    Select,
  } from '#lib/admin/ui/index.js';
  import { ui } from '../../../../../../i18n/index.js';
  import type { PageProps } from './$types';

  let { data, form: posted }: PageProps = $props();
  const t = $derived(ui(data.locale));
  const base = $derived(`/admin/${data.tenant.slug}`);
  const podcast = $derived(data.podcast);
  const locale = $derived(data.editLocale ?? data.contentLocale);
  // The form and the actions under it post apart; each part reads only its own refusal.
  const followPost = $derived(followPosted(posted));
  const form = $derived(posted?.action === 'save' ? posted : null);
  const failed = $derived(
    posted && 'error' in posted && !form && !followPost ? { ...posted, error: posted.error! } : null
  );
  const value = (key: string, stored = '') => form?.values?.[key] ?? stored;
  const heading = $derived(
    podcast
      ? (pickAny(podcast.title, locale, data.tenant.defaultLocale) ?? podcast.slug)
      : t('admin.podcasts.new')
  );
  const saved = $derived(!posted && page.url.searchParams.get('done') === 'saved');
  const locked = $derived(!!podcast?.enabled && !data.panel?.canPublish);
  const support = $derived({
    url: value('supportUrl', podcast?.support?.url),
    label: value('supportLabel', podcast?.support?.label[locale]),
  });
</script>

<svelte:head><title>{heading} · {data.tenant.name}</title></svelte:head>
<FormPage
  title={heading}
  locale={data.locale}
  breadcrumb={[{ href: `${base}/podcasts`, label: t('admin.podcasts.title') }]}
  action="?/save"
  submit={t('admin.podcast.save')}
  cancel={{ href: `${base}/podcasts`, label: t('admin.people.cancel') }}
>
  {#snippet notices()}
    {#if form?.error}
      <Notice tone="error">{t(form.error)}</Notice>
    {:else if saved}
      <Notice tone="success">{t('admin.podcast.saved')}</Notice>
    {/if}
    {#if locked}<Notice tone="info" live={false}>{t('admin.podcast.locked')}</Notice>{/if}
  {/snippet}
  <input type="hidden" name="contentLocale" value={value('contentLocale', locale)} />
  <input type="hidden" name="baseUpdatedAt" value={value('baseUpdatedAt', podcast?.updatedAt)} />
  <Field
    id="podcast-title"
    name="title"
    maxlength={200}
    required={!Object.keys(podcast?.title ?? {}).some((language) => language !== locale)}
    label={t('admin.sections.name')}
    locale={data.locale}
    value={value('title', podcast?.title[locale])}
  />
  <Field id="podcast-description" label={t('admin.sections.description')} locale={data.locale}>
    {#snippet control(attributes)}
      <textarea name="description" rows="4" maxlength={4000} {...attributes}
        >{value('description', podcast?.description?.[locale])}</textarea
      >
    {/snippet}
  </Field>
  {#if data.media}
    <CoverFields
      id="podcast-cover"
      label={t('admin.sections.cover')}
      hint={t('admin.podcast.cover.hint')}
      media={data.media}
      upload={data.upload}
      stored={podcast}
      {value}
      posted={form?.values}
      {base}
      locale={data.locale}
    />
  {/if}
  <Field
    id="podcast-maker"
    name="maker"
    maxlength={200}
    size="m"
    label={t('admin.podcast.maker')}
    hint={t('admin.podcast.maker.hint')}
    locale={data.locale}
    value={value('maker', podcast?.maker ?? '')}
  />
  <Select
    id="podcast-category"
    name="category"
    label={t('admin.podcast.category')}
    locale={data.locale}
    options={[
      { value: '', label: t('admin.podcast.category.none') },
      ...PODCAST_CATEGORIES.map((category) => ({
        value: category,
        label: t(`admin.podcast.category.${category}`),
      })),
    ]}
    value={value('category', podcast?.category ?? '')}
  />
  <Select
    id="podcast-format"
    name="format"
    label={t('admin.podcast.format')}
    locale={data.locale}
    options={(['episodic', 'serial'] as const).map((format) => ({
      value: format,
      label: t(`admin.podcast.format.${format}`),
    }))}
    value={value('format', podcast?.format ?? 'episodic')}
  />
  <Checkbox
    id="podcast-explicit"
    name="explicit"
    label={t('admin.podcast.explicit')}
    hint={t('admin.podcast.explicit.hint')}
    checked={form?.values ? form.values['explicit'] === 'on' : !!podcast?.explicit}
  />
  <LinkSlots links={podcast?.links ?? []} contentLocale={locale} locale={data.locale} {value} />
  <Fieldset legend={t('admin.podcast.support')}>
    <Field
      id="podcast-support-url"
      name="supportUrl"
      type="url"
      maxlength={2048}
      label={t('admin.podcast.supportUrl')}
      hint={t('admin.podcast.supportUrl.hint')}
      locale={data.locale}
      value={support.url}
    />
    <Field
      id="podcast-support-label"
      name="supportLabel"
      maxlength={100}
      label={t('admin.podcast.supportLabel')}
      locale={data.locale}
      value={support.label}
    />
  </Fieldset>
  <Fold
    label={t('admin.podcast.address')}
    current={podcast ? `/podcasts/${podcast.slug}` : undefined}
    open={Boolean(form?.values)}
  >
    <Field
      id="podcast-slug"
      name="slug"
      size="m"
      readonly={Boolean(podcast?.enabledAt)}
      maxlength={63}
      label={t('admin.people.slug')}
      hint={t(podcast?.enabledAt ? 'admin.podcast.slug.fixed' : 'admin.podcast.slug.hint')}
      locale={data.locale}
      value={value('slug', podcast?.slug)}
    />
  </Fold>
  {#snippet after()}
    {#if podcast && data.panel}
      <PodcastPublication {podcast} panel={data.panel} {failed} locale={data.locale} />
    {/if}
    {#if podcast && data.follow}
      <FollowByMail
        kind="podcast"
        panel={data.follow}
        posted={followPost}
        off={!podcast.enabled}
        locale={data.locale}
        timeZone={data.timeZone}
      />
    {/if}
  {/snippet}
</FormPage>
