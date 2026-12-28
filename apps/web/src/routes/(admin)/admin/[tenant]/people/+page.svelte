<!-- One register for people and organisations, on the shared overview pattern, filter bar and
     stacked table. One filled button, for a person; an organisation is the second way in and is
     outlined (admin-patterns.md, Page header). -->
<script lang="ts">
  import { OverviewPage, Button, Field, FilterBar, Select, Table } from '#lib/admin/ui/index.js';
  import { ui } from '../../../../../i18n/index.js';
  import type { PageProps } from './$types';
  let { data }: PageProps = $props();
  const t = $derived(ui(data.locale));
  const base = $derived(`/admin/${data.tenant.slug}/people`);
  const page = (offset: number) =>
    `${base}?${new URLSearchParams({ q: data.q, kind: data.kind, group: data.group, offset: String(offset) })}`;
</script>

<svelte:head><title>{t('admin.people.title')} · {data.tenant.name}</title></svelte:head>
<OverviewPage
  title={t('admin.people.title')}
  locale={data.locale}
  breadcrumb={[
    { label: data.tenant.name, href: `/admin/${data.tenant.slug}` },
    { label: t('admin.people.title') },
  ]}
  listTitle={t('admin.people.title')}
  empty={data.people.length ? undefined : { title: t('admin.people.empty') }}
  paging={{
    ...(data.offset > 0 ? { previous: page(Math.max(0, data.offset - 50)) } : {}),
    ...(data.offset + 50 < data.total ? { next: page(data.offset + 50) } : {}),
  }}
>
  {#snippet actions()}
    {#if data.write}<Button href="{base}/new">{t('admin.people.new')}</Button><Button
        variant="secondary"
        href="{base}/new?kind=organisation">{t('admin.people.newOrganisation')}</Button
      >{/if}
    <Button variant="secondary" href="{base}/groups">{t('admin.people.groups')}</Button>
  {/snippet}
  {#snippet filters()}
    <FilterBar
      label={t('admin.content.list.filter')}
      submit={t('admin.people.filter')}
      clear={data.q || data.kind || data.group
        ? { href: base, label: t('admin.people.clear') }
        : undefined}
    >
      <Field
        id="people-search"
        name="q"
        type="search"
        size="m"
        label={t('admin.people.search')}
        locale={data.locale}
        value={data.q}
      />
      <Select
        id="people-kind"
        name="kind"
        size="m"
        label={t('admin.people.type')}
        locale={data.locale}
        value={data.kind}
        options={[
          { value: '', label: t('admin.people.type.all') },
          { value: 'person', label: t('admin.people.type.person') },
          { value: 'organisation', label: t('admin.people.type.organisation') },
        ]}
      />
      <Select
        id="people-group"
        name="group"
        size="m"
        label={t('admin.people.groups')}
        locale={data.locale}
        value={data.group}
        options={[
          { value: '', label: t('admin.people.allGroups') },
          ...data.groups.map((g) => ({ value: g.id, label: g.name })),
        ]}
      />
    </FilterBar>
  {/snippet}
  <Table
    id="people"
    caption={t('admin.people.title')}
    hideCaption
    stack
    columns={[
      { key: 'name', label: t('admin.people.name') },
      { key: 'kind', label: t('admin.people.type') },
      { key: 'page', label: t('admin.people.pagePolicy') },
    ]}
  >
    {#snippet rows()}{#each data.people as person}
        <tr
          ><th scope="row" data-label={t('admin.people.name')}
            >{#if data.write}<a href="{base}/{person.id}">{person.name}</a
              >{:else}{person.name}{/if}</th
          >
          <td data-label={t('admin.people.type')}>{t(`admin.people.type.${person.kind}`)}</td>
          <td data-label={t('admin.people.pagePolicy')}
            >{t(`admin.people.status.${data.statuses[person.id] ?? 'no-articles'}`)}</td
          ></tr
        >
      {/each}{/snippet}
  </Table>
</OverviewPage>
