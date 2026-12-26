<!-- Settings, General, Statistics (docs/reference/analytics.md): which Plausible site counts the
     pageviews, and whether an act keeps how the visitor arrived (ADR 044 rule 7). Only for
     `tenant:admin`, like the retention terms. An empty name is off; a name that is no longer this
     site's counts nothing, and like one that is not the primary hostname it is shown, never
     rewritten. The two are apart: either works without the other. One form and one save, so no
     action group. -->
<script lang="ts">
  import type { AnalyticsSettings } from '@mycel/core';
  import { Checkbox, Field, Notice, SettingsSection } from '../ui/index.js';
  import { fill, ui } from '../../../i18n/index.js';

  let {
    state,
    locale,
    action,
    saved,
    values,
  }: {
    state: {
      version: number;
      value: AnalyticsSettings;
      counting: boolean;
      primaryHostname: string | null;
      hostnameMismatch: boolean;
    };
    locale: string;
    action: string;
    saved?: string | undefined;
    /** The posted values after a refused save, so nothing typed is lost. */
    values?: Record<string, FormDataEntryValue> | undefined;
  } = $props();

  const t = $derived(ui(locale));
  const domain = $derived(state.value.plausibleDomain);
</script>

<SettingsSection
  id="site-analytics"
  title={t('admin.site.analytics.title')}
  description={state.counting && domain
    ? fill(t('admin.site.analytics.on'), { domain })
    : t('admin.site.analytics.off')}
  {action}
  submit={t('admin.site.analytics.save')}
  {saved}
  unsaved={t('admin.site.unsaved')}
>
  {#if domain && (!state.counting || state.hostnameMismatch)}
    <Notice tone="warning">
      <p>
        {fill(t(`admin.site.analytics.${state.counting ? 'mismatch' : 'stopped'}`), {
          domain,
          hostname: state.primaryHostname ?? '',
        })}
      </p>
    </Notice>
  {/if}
  <input
    type="hidden"
    name="baseVersion"
    value={String(values?.['baseVersion'] ?? state.version)}
  />
  <Field
    id="site-analytics-domain"
    name="plausibleDomain"
    label={t('admin.site.analytics.domain')}
    {locale}
    hint={t('admin.site.analytics.hint')}
    value={String(values?.['plausibleDomain'] ?? domain ?? '')}
    maxlength={253}
    autocomplete="off"
    spellcheck="false"
    inputmode="url"
  />
  <Checkbox
    id="site-analytics-arrivals"
    name="arrivals"
    label={t('admin.site.analytics.arrivals')}
    hint={t('admin.site.analytics.arrivals.hint')}
    checked={values ? values['arrivals'] === 'on' : state.value.arrivals}
  />
</SettingsSection>
