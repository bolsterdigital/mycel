<!-- The form follows the archive: cover, title, description and links. Below the form,
     following by mail (MY-318) has its own forms: with `mailing:send` the signup form, the switch
     and a test to yourself; without it the state to read and who can change it. -->
<script lang="ts">
  import { pickAny } from '@mycel/core';
  import { page } from '$app/state';
  import NotSending from '#lib/admin/email-preview/NotSending.svelte';
  import { formatWhen } from '#lib/admin/format.js';
  import CoverFields from '#lib/admin/sections/CoverFields.svelte';
  import LinkSlots from '#lib/admin/sections/LinkSlots.svelte';
  import {
    Actions,
    Button,
    Checkbox,
    Field,
    FormPage,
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
  const form = $derived(followPost ? null : posted);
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
