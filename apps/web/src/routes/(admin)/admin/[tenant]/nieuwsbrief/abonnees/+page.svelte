<!-- Subscribers: the people on one list, with their state on it in words (not colour
     alone) and when they were first seen, on the shared overview pattern and stacked table, so
     nothing scrolls sideways at 320 CSS px. The filter is the shared bar, a GET form, and paging
     is links: the page works without JavaScript. The list starts with its work
     (admin-patterns.md, Page order): what it is waits behind the ⓘ beside the title and the
     count stands in the heading of the table. An address opens the person in Supporters, where
     their history is. -->
<script lang="ts">
  import { Badge, Field, FilterBar, OverviewPage, Select, Table } from '#lib/admin/ui/index.js';
  import { formatWhen } from '#lib/admin/format.js';
  import { plural, ui } from '../../../../../../i18n/index.js';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
  const t = $derived(ui(data.locale));
  const base = $derived(`/admin/${data.tenant.slug}`);
  const now = new Date();
  const when = (iso: string) =>
    formatWhen(iso, {
      locale: data.locale,
      zone: data.timeZone,
      now,
      relative: data.dateFormat !== 'absolute',
    });
</script>

<svelte:head
  ><title>{t('admin.newsletter.nav.subscribers')} · {data.tenant.name}</title></svelte:head
>
<OverviewPage
  title={t('admin.newsletter.nav.subscribers')}
  locale={data.locale}
  breadcrumb={[
    { label: data.tenant.name, href: `/admin/${data.tenant.slug}` },
    { label: t('admin.newsletter.nav.subscribers') },
  ]}
  listTitle={t('admin.newsletter.nav.subscribers')}
  listInfo={t('admin.newsletter.subscribers.intro')}
  empty={data.subscribers.length
    ? undefined
    : {
        title: t(
          !data.list
            ? 'admin.welcome.empty'
            : data.filtered
              ? 'admin.supporters.emptyFiltered'
              : 'admin.newsletter.subscribers.empty'
        ),
      }}
  paging={data.paging}
>
  {#snippet filters()}{#if data.list}
      <FilterBar
        label={t('admin.content.list.filter')}
        keep={data.lists.length > 1 ? [] : [['list', data.list]]}
        submit={t('admin.supporters.filter')}
        clear={data.filtered
          ? {
              href: `?${new URLSearchParams({ list: data.list })}`,
              label: t('admin.supporters.clear'),
            }
          : undefined}
      >
        {#if data.lists.length > 1}<Select
            id="subscribers-list"
            name="list"
            size="m"
            label={t('admin.supporters.list')}
            locale={data.locale}
            value={data.list}
            options={data.lists.map((l) => ({ value: l.id, label: l.label }))}
          />{/if}
        <Field
          id="subscribers-search"
          name="q"
          type="search"
          size="m"
          label={t('admin.supporters.search')}
          locale={data.locale}
          value={data.q}
          autocomplete="off"
        />
        <Select
          id="subscribers-status"
          name="status"
          size="m"
          label={t('admin.supporters.status')}
          locale={data.locale}
          value={data.status}
          options={[
            { value: '', label: t('admin.supporters.status.all') },
            { value: 'confirmed', label: t('admin.supporters.status.confirmed') },
            { value: 'pending', label: t('admin.supporters.status.pending') },
          ]}
        />
      </FilterBar>
    {/if}{/snippet}
  <Table
    id="subscribers"
    caption={t('admin.newsletter.nav.subscribers')}
    hideCaption
    stack
    count={plural(t, 'admin.newsletter.subscribers.count', data.total)}
    columns={[
      { key: 'email', label: t('admin.supporters.email') },
      { key: 'state', label: t('admin.supporters.status') },
      { key: 'first', label: t('admin.supporters.firstSeen'), time: true },
    ]}
  >
    {#snippet rows()}{#each data.subscribers as s (s.id)}
        {@const first = when(s.firstSeen)}
        <tr
          ><th scope="row" data-label={t('admin.supporters.email')} class="subscribers-email"
            ><a href="{base}/supporters/{s.id}">{s.email}</a></th
          >
          <td data-label={t('admin.supporters.status')}
            >{#if s.confirmed}{t('admin.supporters.status.confirmed')}{:else}<Badge tone="warning"
                >{t('admin.supporters.pending')}</Badge
              >{/if}</td
          >
          <td data-label={t('admin.supporters.firstSeen')} class="time"
            ><time datetime={first.iso} title={first.full}>{first.text}</time></td
          ></tr
        >
      {/each}{/snippet}
  </Table>
</OverviewPage>

<style>
  .subscribers-email {
    overflow-wrap: anywhere;
  }
</style>
