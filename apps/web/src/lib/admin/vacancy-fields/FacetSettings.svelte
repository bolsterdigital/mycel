<!-- Stable keys keep published references intact when an editor translates a label. -->
<script lang="ts">
  import type { SiteGeneral } from '@mycel/core';
  import { Field } from '#lib/admin/ui/index.js';
  import { ui } from '../../../i18n/index.js';
  let {
    facets,
    locale,
    locales,
  }: { facets: SiteGeneral['vacancyFacets']; locale: string; locales: string[] } = $props();
  const t = $derived(ui(locale));
</script>

<p>{t('vacancy.facetHint')}</p>
{#each ['sectors', 'regions'] as group}
  <fieldset>
    <legend>{t(group === 'sectors' ? 'vacancy.sectorsList' : 'vacancy.regionsList')}</legend>
    {#each [...(facets?.[group === 'sectors' ? 'sectors' : 'regions'] ?? []), { key: '', label: {} }] as row, i}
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
  </fieldset>
{/each}
