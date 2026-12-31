<!-- Settings, General, Statistics (docs/reference/analytics.md): whether the site
     counts pageviews, and whether an act keeps how the visitor arrived (ADR 044 rule 7). Only for
     `tenant:admin`, like the retention terms. The name it counts under is the host's (rule 9) and
     is shown, never asked: without one, or with one that is no longer this site's, the section says
     that nothing is counted and who can change it. The two are apart: either works without the other. One form and one save, so no
     action group. -->
<script lang="ts">
  import type { AnalyticsSettings } from '@mycel/core';
  import { Checkbox, Notice, SettingsSection } from '../ui/index.js';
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
      site: string | null;
      counting: boolean;
    };
    locale: string;
    action: string;
    saved?: string | undefined;
    /** The posted values after a refused save, so nothing typed is lost. */
    values?: Record<string, FormDataEntryValue> | undefined;
  } = $props();

  const t = $derived(ui(locale));
</script>

<SettingsSection
  id="site-analytics"
  title={t('admin.site.analytics.title')}
  description={state.counting && state.site
    ? fill(t('admin.site.analytics.on'), { domain: state.site })
    : t('admin.site.analytics.off')}
  {action}
  submit={t('admin.site.analytics.save')}
  {saved}
  unsaved={t('admin.site.unsaved')}
>
  {#if state.value.visits && !state.counting}
    <Notice tone="warning">
      <p>
        {state.site === null
          ? t('admin.site.analytics.waiting')
          : fill(t('admin.site.analytics.stopped'), { domain: state.site })}
      </p>
    </Notice>
  {/if}
  <input
    type="hidden"
    name="baseVersion"
    value={String(values?.['baseVersion'] ?? state.version)}
  />
  <Checkbox
    id="site-analytics-visits"
    name="visits"
    label={t('admin.site.analytics.visits')}
    hint={t('admin.site.analytics.visits.hint')}
    checked={values ? values['visits'] === 'on' : state.value.visits}
  />
  <Checkbox
    id="site-analytics-arrivals"
    name="arrivals"
    label={t('admin.site.analytics.arrivals')}
    hint={t('admin.site.analytics.arrivals.hint')}
    checked={values ? values['arrivals'] === 'on' : state.value.arrivals}
  />
</SettingsSection>
