<!-- The form follows the archive: cover, title, description and links. Fixed link slots have
     native controls and keep their order and state without client scripts. Below the form,
     following by mail (MY-318) has its own forms: with `mailing:send` the signup form, the switch
     and a test to yourself; without it the state to read and who can change it. -->
<script lang="ts">
  import { MAX_SECTION_LINKS, pickAny, SectionLinkKind } from '@mycel/core';
  import { page } from '$app/state';
  import NotSending from '#lib/admin/email-preview/NotSending.svelte';
  import { formatWhen } from '#lib/admin/format.js';
  import ImagePlacementFields from '#lib/admin/header-fields/ImagePlacementFields.svelte';
  import { placementValues } from '#lib/admin/header-fields/placement-fields.js';
  import PodcastSettings from '#lib/admin/sections/PodcastSettings.svelte';
  import AdminScript from '#lib/admin/trusted/AdminScript.svelte';
  import {
    Actions,
    Button,
    Checkbox,
    Field,
    Fieldset,
    FormPage,
    MediaPicker,
    Notice,
    Section,
    Select,
    Fold,
  } from '#lib/admin/ui/index.js';
  import { fill, plural, refusalCopy, ui } from '../../../../../../i18n/index.js';
  import type { PageProps } from './$types';

  let { data, form: posted }: PageProps = $props();
  const t = $derived(ui(data.locale));
  // The section's own form and the follow forms post different actions; each reads only its own.
  const followPost = $derived(
    posted && 'action' in posted && (posted.action === 'follow' || posted.action === 'followTest')
      ? posted
      : null
  );
  const podcastPost = $derived(
    posted && 'action' in posted && posted.action === 'podcast' ? posted : null
  );
  const form = $derived(followPost || podcastPost ? null : posted);
  const follow = $derived(data.follow);
  const followValue = (key: string, initial = '') =>
    (followPost?.values as Record<string, string> | undefined)?.[key] ?? initial;
  const followOn = $derived(
    followPost?.values ? followPost.values['enabled'] === 'on' : !!follow?.follow?.enabled
  );
  const followList = $derived(
    follow?.forms.find((f) => f.value === followValue('formId', follow?.follow?.formId))?.label ??
      ''
  );
  const SKIPPED = {
    no_recipients: 'admin.follow.skipped.no_recipients',
    monthly_limit: 'admin.follow.skipped.monthly_limit',
    no_sending_domain: 'admin.follow.skipped.no_sending_domain',
  } as const;
  const at = (iso: string) =>
    formatWhen(iso, { locale: data.locale, zone: data.timeZone, relative: false });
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
  /** A place with a link stands in sight, an empty one in a fold. */
  const filled = (index: number) =>
    !!value(`link.${index}.url`, section?.links[index]?.url) ||
    !!value(`link.${index}.label`, section?.links[index]?.label?.[locale]);
  const kinds = $derived(
    SectionLinkKind.options.map((kind) => ({
      value: kind,
      label: t(`public.sections.kind.${kind}`),
    }))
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
  <div data-section-links>
    <Fieldset legend={t('admin.sections.links')}>
      {#each slots.filter(filled) as index (index)}{@render linkFields(index)}{/each}
      {#if !slots.every(filled)}
        <Fold label={t('admin.people.moreLinks')}>
          {#each slots.filter((index) => !filled(index)) as index (index)}
            {@render linkFields(index)}
          {/each}
        </Fold>
      {/if}
    </Fieldset>
  </div>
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
    {#if section && data.podcast}
      <PodcastSettings
        panel={data.podcast}
        failed={podcastPost}
        saved={page.url.searchParams.has('podcastSaved') && !posted}
        base={section.updatedAt}
        contentLocale={locale}
        locale={data.locale}
      />
    {/if}
    {#if follow}
      <Section
        id="follow-by-mail"
        title={t('admin.follow.title')}
        intro={t('admin.follow.intro')}
        locale={data.locale}
      >
        {#if followPost && 'confirm' in followPost && followPost.confirm}
          <Notice tone="warning">{fill(t('admin.follow.confirm'), { list: followList })}</Notice>
        {:else if followPost && 'error' in followPost && followPost.error}
          <Notice tone="error">{refusalCopy(t, followPost)}</Notice>
        {:else if page.url.searchParams.has('followSaved')}
          <Notice tone="success">{t('admin.follow.saved')}</Notice>
        {:else if page.url.searchParams.has('followTested')}
          <Notice tone="success">{t('admin.follow.tested')}</Notice>
        {/if}
        <NotSending why={follow.blocked} means="admin.follow.notSending" locale={data.locale} />
        {#if follow.follow}
          {@const f = follow.follow}
          <p>
            {#if f.enabled && f.enabledSince}
              {@const since = at(f.enabledSince)}
              {t('admin.follow.state.on')} <time datetime={since.iso}>{since.text}</time>.
            {:else}
              {t('admin.follow.state.off')}
            {/if}
            {f.form}: {plural(t, 'admin.follow.followers', f.followers)}.
          </p>
          {#if f.latest}
            {@const latestAt = at(f.latest.at)}
            <p>
              {t('admin.follow.latest')}: {f.latest.title},
              <time datetime={latestAt.iso}>{latestAt.text}</time>{#if f.latest.skipped}, {t(
                  `admin.follow.skipped.${f.latest.skipped}`
                )}{/if}.
              {#if f.latest.href}<a href={f.latest.href}>{t('admin.follow.latest.view')}</a>{/if}
            </p>
          {/if}
        {:else}
          <p>{t('admin.follow.state.none')}</p>
        {/if}
        {#if !follow.canSend}
          <p>{t('admin.follow.readOnly')}</p>
        {:else if !follow.forms.length}
          <Notice tone="info">{t('admin.follow.noForms')}</Notice>
        {:else}
          <form method="post" action="?/follow" class="ui-fields">
            {#if followPost && 'confirm' in followPost && followPost.confirm}<input
                type="hidden"
                name="confirmed"
                value="1"
              />{/if}
            <Select
              id="follow-form"
              name="formId"
              label={t('admin.follow.form')}
              hint={t('admin.follow.form.hint')}
              locale={data.locale}
              options={[{ value: '', label: t('admin.follow.form.none') }, ...follow.forms]}
              value={followValue('formId', follow.follow?.formId ?? '')}
            />
            <Checkbox
              id="follow-enabled"
              name="enabled"
              label={t('admin.follow.enabled')}
              hint={t('admin.follow.enabled.hint')}
              checked={followOn}
            />
            <Actions stack
              ><Button
                >{t(
                  followPost && 'confirm' in followPost && followPost.confirm
                    ? 'admin.follow.turnOn'
                    : 'admin.follow.save'
                )}</Button
              ></Actions
            >
          </form>
          {#if follow.follow && follow.articles.length}
            <h3>{t('admin.follow.test')}</h3>
            <p>{t('admin.follow.test.intro')}</p>
            <form method="post" action="?/followTest" class="ui-fields">
              <Select
                id="follow-test-item"
                name="itemId"
                label={t('admin.follow.test.item')}
                locale={data.locale}
                options={follow.articles}
                value={follow.articles[0]?.value ?? ''}
              />
              <Actions stack
                ><Button variant="secondary">{t('admin.follow.test.send')}</Button></Actions
              >
            </form>
          {/if}
        {/if}
      </Section>
    {/if}{/snippet}
</FormPage>

{#snippet linkFields(index: number)}
  {@const link = section?.links[index]}
  {@const name = `link.${index}`}
  {@const url = value(`${name}.url`, link?.url)}
  {@const label = value(`${name}.label`, link?.label?.[locale])}
  <div class="section-link" id="section-link-{index}">
    <Fieldset legend={fill(t('admin.sections.link'), { n: index + 1 })}>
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
{/snippet}

<style>
  .section-link:not(:has(:global(option[value='other']:checked))) .custom-label {
    display: none;
  }
</style>
