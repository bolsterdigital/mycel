<!-- "Profile and preferences" (#88, #101), shared by `/admin/voorkeuren` (outside any site) and
     `/admin/[tenant]/profiel` (inside a site's shell, so the admin navigation stays). First the
     account (name and address from the IdP, read only) and the operator's role on each site, then
     three native selects and one save. The language list names each language in itself, so
     someone who cannot read the current one still finds their own.
     Inside a site the form also holds the mails about that site's results, in a group
     that names the site, because the rest of the form holds everywhere.
     Rejected: a copy of this form per route (the two would drift). -->
<script lang="ts">
  import type { OperatorPreferences, ResultMailSettings, Role } from '@mycel/core';
  import {
    Button,
    Checkbox,
    Fieldset,
    FormPage,
    MetaList,
    Notice,
    Section,
    Select,
  } from '#lib/admin/ui/index.js';
  import { fill, ui } from '../../i18n/index.js';

  type Props = {
    locale: string;
    data: {
      email: string;
      name: string | null;
      profileLink: string | null;
      sites: readonly { slug: string; name: string; role: Role }[];
      preferences: OperatorPreferences;
      zones: readonly { value: string; label: string }[];
      back: string;
      saved: boolean;
      /** Inside a site: the mails about its results this operator gets. */
      resultMails?: ResultMailSettings | null;
    };
    siteName?: string;
    form: { values: Record<string, unknown>; invalid: string[] } | null | undefined;
  };
  let { locale, data, form, siteName = '' }: Props = $props();
  const t = $derived(ui(locale));
  const chosen = (key: 'uiLocale' | 'timeZone' | 'dateFormat'): string =>
    String((form?.values ?? data.preferences)[key] ?? '');
  const invalid = (key: string) =>
    form?.invalid.includes(key) ? t('admin.preferences.invalid') : undefined;
</script>

<FormPage
  title={t('admin.preferences.title')}
  {locale}
  description={t('admin.preferences.description')}
  submit={t('admin.preferences.save')}
  cancel={{ href: data.back, label: t('admin.preferences.back') }}
>
  {#snippet notices()}
    {#if form}
      <Notice tone="error" title={t('error.summary.title')}>
        <p>{t('admin.preferences.invalid')}</p>
      </Notice>
    {:else if data.saved}
      <Notice tone="success"><p>{t('admin.preferences.saved')}</p></Notice>
    {/if}
  {/snippet}
  {#snippet lead()}
    <Section id="account" title={t('admin.profile.account')} {locale}>
      <MetaList
        items={[
          { term: t('admin.profile.name'), value: data.name ?? t('admin.profile.noName') },
          { term: t('admin.profile.email'), value: data.email },
        ]}
      />
      {#if data.profileLink}
        <Button href={data.profileLink} variant="link">{t('admin.profile.dreamkit')}</Button>
      {:else}
        <p class="ui-hint">{t('admin.profile.idp')}</p>
      {/if}
    </Section>
    {#if data.sites.length > 0}
      <Section id="sites" title={t('admin.profile.sites')} {locale}>
        <ul>
          {#each data.sites as site (site.slug)}
            <li>
              <a href="/admin/{site.slug}">{site.name}</a>: {t(`admin.role.${site.role}` as const)}
            </li>
          {/each}
        </ul>
      </Section>
    {/if}
  {/snippet}

  <Section id="preferences" title={t('admin.profile.preferences')} {locale}>
    <div class="ui-fields">
      <Select
        id="uiLocale"
        size="s"
        name="uiLocale"
        label={t('admin.preferences.language')}
        {locale}
        value={chosen('uiLocale')}
        error={invalid('uiLocale')}
        options={[
          { value: '', label: t('admin.preferences.language.browser') },
          { value: 'nl', label: 'Nederlands' },
          { value: 'en', label: 'English' },
        ]}
      />
      <Select
        id="timeZone"
        size="m"
        name="timeZone"
        label={t('admin.preferences.timeZone')}
        {locale}
        hint={t('admin.preferences.timeZone.hint')}
        value={chosen('timeZone')}
        error={invalid('timeZone')}
        options={[{ value: '', label: t('admin.preferences.timeZone.site') }, ...data.zones]}
      />
      <Select
        id="dateFormat"
        size="m"
        name="dateFormat"
        label={t('admin.preferences.dateFormat')}
        {locale}
        value={chosen('dateFormat')}
        error={invalid('dateFormat')}
        options={[
          { value: 'relative', label: t('admin.preferences.dateFormat.relative') },
          { value: 'absolute', label: t('admin.preferences.dateFormat.absolute') },
        ]}
      />
    </div>
  </Section>
  {#if data.resultMails}
    <Fieldset
      legend={fill(t('admin.preferences.mails'), { site: siteName })}
      hint={t('admin.preferences.mails.hint')}
    >
      <Checkbox
        id="mail-milestone"
        name="mail-milestone"
        label={t('admin.preferences.mails.milestone')}
        hint={t('admin.preferences.mails.milestone.hint')}
        checked={data.resultMails.milestone}
      />
      <Checkbox
        id="mail-closing"
        name="mail-closing"
        label={t('admin.preferences.mails.closing')}
        hint={t('admin.preferences.mails.closing.hint')}
        checked={data.resultMails.closing}
      />
      <Checkbox
        id="mail-month"
        name="mail-month"
        label={t('admin.preferences.mails.month')}
        hint={t('admin.preferences.mails.month.hint')}
        checked={data.resultMails.month}
      />
    </Fieldset>
  {/if}
</FormPage>
