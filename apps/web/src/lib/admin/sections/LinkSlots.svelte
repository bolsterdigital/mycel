<!-- The subscription links of a section or a podcast as fixed places: native controls that keep their
     order and state without client scripts. A place with a link stands in sight, an empty one in a
     fold. Rejected: a row that a script adds, which is not there without one. -->
<script lang="ts">
  import { MAX_SECTION_LINKS, SectionLinkKind, type Section } from '@mycel/core';
  import { Field, Fieldset, Fold, Select } from '#lib/admin/ui/index.js';
  import { fill, ui } from '../../../i18n/index.js';

  let {
    links,
    contentLocale,
    locale,
    value,
  }: {
    links: Section['links'];
    /** The language of the link texts being edited. */
    contentLocale: string;
    /** The admin's language. */
    locale: string;
    /** What a refused save posted for this field, else what is stored. */
    value: (key: string, stored?: string) => string;
  } = $props();
  const t = $derived(ui(locale));
  const slots = Array.from({ length: MAX_SECTION_LINKS }, (_, index) => index);
  const filled = (index: number) =>
    !!value(`link.${index}.url`, links[index]?.url) ||
    !!value(`link.${index}.label`, links[index]?.label?.[contentLocale]);
  const kinds = $derived(
    SectionLinkKind.options.map((kind) => ({
      value: kind,
      label: t(`public.sections.kind.${kind}`),
    }))
  );
</script>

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

{#snippet linkFields(index: number)}
  {@const link = links[index]}
  {@const name = `link.${index}`}
  {@const url = value(`${name}.url`, link?.url)}
  {@const label = value(`${name}.label`, link?.label?.[contentLocale])}
  <div class="section-link" id="section-link-{index}">
    <Fieldset legend={fill(t('admin.sections.link'), { n: index + 1 })}>
      <Select
        id="{name}-kind"
        name="{name}.kind"
        label={t('admin.sections.kind')}
        {locale}
        options={kinds}
        value={value(`${name}.kind`, link?.kind ?? 'website')}
      />
      <Field
        id="{name}-url"
        name="{name}.url"
        type="url"
        label={t('admin.sections.url')}
        {locale}
        value={url}
      />
      <div class="custom-label">
        <Field
          id="{name}-label"
          name="{name}.label"
          maxlength={100}
          label={t('admin.sections.label')}
          {locale}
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
