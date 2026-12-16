<!-- Stable keys keep published references intact when an editor translates a label. -->
<script lang="ts">
  import type { SiteGeneral } from '@mycel/core';
  import { Field, Fieldset, SettingsSection } from '#lib/admin/ui/index.js';
  import { ui } from '../../../i18n/index.js';
  let {
    version,
    action,
    saved,
    facets,
    locale,
    locales,
  }: {
    version: number;
    action: string;
    saved: string | undefined;
    facets: SiteGeneral['vacancyFacets'];
    locale: string;
    locales: string[];
  } = $props();
  const t = $derived(ui(locale));
</script>

<SettingsSection
  id="site-vacancy-facets"
  title={t('vacancy.facets')}
  {action}
  submit={t('admin.content.edit.save')}
  {saved}
  unsaved={t('admin.site.unsaved')}
>
  <input type="hidden" name="baseVersion" value={version} />
  <p>{t('vacancy.facetHint')}</p>
  {#each ['sectors', 'regions'] as const as group}
    <Fieldset legend={t(group === 'sectors' ? 'vacancy.sectorsList' : 'vacancy.regionsList')}>
      {#each [...(facets?.[group] ?? []), { key: '', label: {} }] as row, i}
        <Field id={group + i} name={group} {locale} label={t('vacancy.key')} value={row.key} />
        {#each locales as lang}
          <Field
            id={group + i + lang}
            name={group + '.' + i + '.' + lang}
            {locale}
            label={t('vacancy.label') + ' (' + lang + ')'}
            value={row.label[lang] ?? ''}
          />
        {/each}
      {/each}
    </Fieldset>
  {/each}
</SettingsSection>
