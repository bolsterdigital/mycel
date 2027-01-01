<!-- Settings of the newsletter: one form for who it is from, headed by what a reader sees now, and
     below it the domain the address stands on, with the way to Domains. A refused save keeps what
     was typed and says so at its field. -->
<script lang="ts">
  import NotSending from '#lib/admin/email-preview/NotSending.svelte';
  import { Field, Notice, SettingsPage, SettingsSection } from '#lib/admin/ui/index.js';
  import { fill, refusalCopy, ui } from '../../../../../../i18n/index.js';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
  const t = $derived(ui(data.locale));
  const failed = $derived(form && 'error' in form ? form : null);
  const typed = $derived(
    (failed ?? {}) as { name?: string; localPart?: string; replyTo?: string; field?: string }
  );
  const wrong = (field: string) =>
    failed && typed.field === field
      ? field === 'replyTo'
        ? t('admin.newsletter.settings.replyTo.invalid')
        : refusalCopy(t, failed)
      : undefined;
  const title = $derived(t('admin.newsletter.nav.settings'));
</script>

<svelte:head
  ><title>{failed ? `${t('error.prefix')} ` : ''}{title} · {data.tenant.name}</title></svelte:head
>
<SettingsPage {title} locale={data.locale} description={t('admin.newsletter.settings.intro')}>
  {#snippet notices()}
    {#if failed}
      <Notice tone="error" title={t('error.summary.title')}>
        <p>{wrong('replyTo') ?? refusalCopy(t, failed)}</p>
      </Notice>
    {/if}
    <NotSending why={data.blocked} locale={data.locale} />
  {/snippet}

  <SettingsSection
    id="newsletter-sender"
    title={t('admin.newsletter.overview.sender')}
    description={data.from
      ? fill(t('admin.newsletter.settings.now'), {
          from: data.from,
          replyTo: data.value.replyTo ?? data.sender ?? '',
        })
      : undefined}
    action="?/sender"
    submit={t('admin.newsletter.settings.save')}
    saved={form && 'saved' in form ? t('admin.newsletter.settings.saved') : undefined}
    unsaved={t('admin.site.unsaved')}
  >
    <!-- After a conflict the form goes on from the version stored now, which the summary names. -->
    <input type="hidden" name="baseVersion" value={data.version} />
    <Field
      id="newsletter-sender-name"
      name="name"
      label={t('admin.newsletter.settings.name')}
      locale={data.locale}
      size="m"
      maxlength={100}
      hint={fill(t('admin.newsletter.settings.name.hint'), { site: data.tenant.name })}
      value={typed.name ?? data.value.name ?? ''}
      error={wrong('name')}
    />
    {#if data.domain}
      <Field
        id="newsletter-sender-address"
        name="localPart"
        label={t('admin.newsletter.settings.address')}
        locale={data.locale}
        size="s"
        unit="@{data.domain}"
        autocapitalize="none"
        spellcheck={false}
        hint={t('admin.newsletter.settings.address.hint')}
        value={typed.localPart ?? data.value.localPart ?? ''}
        error={wrong('localPart')}
      />
    {/if}
    <Field
      id="newsletter-sender-reply"
      name="replyTo"
      type="email"
      label={t('admin.newsletter.settings.replyTo')}
      locale={data.locale}
      size="m"
      maxlength={320}
      hint={t('admin.newsletter.settings.replyTo.hint')}
      hintInline
      value={typed.replyTo ?? data.value.replyTo ?? ''}
      error={wrong('replyTo')}
    />
  </SettingsSection>

  {#if data.domains}
    <SettingsSection id="newsletter-domain" title={t('admin.domains.sending.title')}>
      <p>
        {data.sender
          ? fill(
              t(
                data.route === 'own'
                  ? 'admin.domains.sending.intro.own'
                  : 'admin.domains.sending.intro.installation'
              ),
              { sender: data.sender }
            )
          : t('admin.domains.sending.intro.none')}
      </p>
      <p>
        <a href="/admin/{data.tenant.slug}/domeinen#sending-domain"
          >{t('admin.newsletter.settings.domain')}</a
        >
      </p>
    </SettingsSection>
  {/if}
</SettingsPage>
