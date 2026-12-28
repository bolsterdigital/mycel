<!-- A native inventory keeps form authoring available without the interactive content editor. -->
<script lang="ts">
  import { FormKind, formDefinitionName } from '@mycel/core';
  import {
    Actions,
    Button,
    Choices,
    Field,
    Icon,
    Notice,
    PageHeader,
    RowAction,
    Section,
    Table,
  } from '#lib/admin/ui/index.js';
  import { formatWhen } from '#lib/admin/format.js';
  import { fill, ui, refusalCopy } from '../../../../../i18n/index.js';
  import type { PageProps } from './$types';
  let { data, form }: PageProps = $props();
  const t = $derived(ui(data.locale));
  // Contact first and chosen: the most asked for, and it subscribes nobody. `other` closes the
  // kinds, read after what it is not; a membership form follows once per paid tier.
  const kinds: FormKind[] = [
    'contact',
    ...FormKind.options.filter((kind) => kind !== 'membership' && kind !== 'contact'),
  ];
  const kindOptions = $derived([
    ...kinds.map((kind) => ({ value: kind, label: t(`admin.forms.option.${kind}`) })),
    ...data.paidTiers.map((tier) => ({
      value: `membership:${tier.id}`,
      label: `${t('admin.forms.option.membership')}: ${tier.name}`,
    })),
  ]);
  const columns = $derived([
    { key: 'name', label: t('admin.forms.definitionName') },
    { key: 'kind', label: t('admin.forms.kind') },
    ...(data.counts
      ? [{ key: 'count', label: t('admin.forms.recentSubmissions'), numeric: true, class: 'wrap' }]
      : []),
    { key: 'updatedAt', label: t('admin.forms.updatedAt') },
    { key: 'actions', label: t('admin.forms.rowActions') },
  ]);
</script>

{#snippet kindLabel(option: { value: string; label: string })}
  <span class="ui-choice-about">
    <span>{option.label}</span>
    <span class="ui-hint"
      >{t(`admin.forms.kind.${option.value.split(':')[0] as FormKind}.about`)}</span
    >
  </span>
{/snippet}

<svelte:head><title>{t('admin.forms.title')} · {data.tenant.name}</title></svelte:head>
<main class="page admin">
  <PageHeader
    title={t('admin.forms.title')}
    locale={data.locale}
    description={t('admin.forms.intro')}
  >
    {#snippet actions()}<Button href="#new-form">{t('admin.forms.create')}</Button>{/snippet}
  </PageHeader>
  {#if form && 'error' in form}<Notice tone="error" title={t('error.summary.title')}
      ><p>{refusalCopy(t, form)}</p></Notice
    >{/if}
  <Table id="form-inventory" caption={t('admin.forms.title')} {columns} stack hideCaption>
    {#snippet rows()}
      {#each data.forms as f, index (f.id)}
        {@const name = formDefinitionName(f, data.locale, data.tenant.defaultLocale)}
        <tr id="form-{f.id}">
          <th scope="row"
            ><RowAction href="/admin/{data.tenant.slug}/forms/{f.id}" title={name} /></th
          >
          <td data-label={t('admin.forms.kind')}>{t(`admin.forms.option.${f.kind}`)}</td>
          {#if data.counts}<td class="numeric" data-label={t('admin.forms.recentSubmissions')}
              >{data.counts[index]}</td
            >{/if}
          <td data-label={t('admin.forms.updatedAt')}>
            {#if f.updatedAt}
              {@const at = formatWhen(f.updatedAt, {
                locale: data.locale,
                zone: data.timeZone,
                relative: data.dateFormat !== 'absolute',
              })}
              <time datetime={f.updatedAt} title={at.full}>{at.text}</time>
            {:else}{t('admin.forms.dateUnknown')}{/if}
          </td>
          <td>
            <Button
              variant="quiet"
              href="/admin/{data.tenant.slug}/forms/{f.id}/settings/confirmations?from=list"
              aria-label={fill(t('admin.forms.settingsFor'), { name })}
              ><Icon name="settings" />{t('admin.forms.settings')}</Button
            >
          </td>
        </tr>
      {/each}
    {/snippet}
  </Table>
  <Section id="new-form" title={t('admin.forms.create')} locale={data.locale}>
    <form method="post" action="?/create" class="ui-fields">
      <Field
        id="form-name"
        name="name"
        label={t('admin.forms.definitionName')}
        locale={data.locale}
        required
        maxlength={200}
      />
      <Choices
        id="kind"
        name="kind"
        legend={t('admin.forms.kind')}
        locale={data.locale}
        options={kindOptions}
        selected={['contact']}
        optionLabel={kindLabel}
      />
      <Actions><Button>{t('admin.forms.create')}</Button></Actions>
    </form>
  </Section>
</main>
