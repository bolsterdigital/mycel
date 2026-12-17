<!-- Subscribers: the people on one list, with their state on it in words (not colour
     alone) and when they were first seen, on the shared overview pattern and stacked table, so
     nothing scrolls sideways at 320 CSS px. The filter is a GET form, paging is links: the page
     works without JavaScript. The filter's two actions stand in one wrapping group (skill
     ui-action-layout). An address opens the person in Supporters, where their history is. -->
<script lang="ts">
  import {
    Actions,
    Badge,
    Button,
    Field,
    OverviewPage,
    Select,
    Table,
  } from '#lib/admin/ui/index.js';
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
  description={t('admin.newsletter.subscribers.intro')}
  listTitle={t('admin.newsletter.nav.subscribers')}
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
  {#snippet filters()}{#if data.list}<form method="get" class="ui-fields">
        {#if data.lists.length > 1}<Select
            id="subscribers-list"
            name="list"
            label={t('admin.supporters.list')}
            locale={data.locale}
            value={data.list}
            options={data.lists.map((l) => ({ value: l.id, label: l.label }))}
          />{:else}<input type="hidden" name="list" value={data.list} />{/if}
        <Field
          id="subscribers-search"
          name="q"
          type="search"
          label={t('admin.supporters.search')}
          locale={data.locale}
          value={data.q}
          autocomplete="off"
        />
        <Select
          id="subscribers-status"
          name="status"
          label={t('admin.supporters.status')}
          locale={data.locale}
          value={data.status}
          options={[
            { value: '', label: t('admin.supporters.status.all') },
            { value: 'confirmed', label: t('admin.supporters.status.confirmed') },
            { value: 'pending', label: t('admin.supporters.status.pending') },
          ]}
        />
        <Actions
          ><Button>{t('admin.supporters.filter')}</Button><Button
            variant="link"
            href="?{new URLSearchParams({ list: data.list })}">{t('admin.supporters.clear')}</Button
          ></Actions
        >
      </form>
      <p class="subscribers-count" role="status">
        {plural(t, 'admin.newsletter.subscribers.count', data.total)}
      </p>{/if}{/snippet}
  <Table
    id="subscribers"
    caption={t('admin.newsletter.nav.subscribers')}
    hideCaption
    stack
    card
    columns={[
      { key: 'email', label: t('admin.supporters.email') },
      { key: 'state', label: t('admin.supporters.status') },
      { key: 'first', label: t('admin.supporters.firstSeen') },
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
          <td data-label={t('admin.supporters.firstSeen')}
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
  .subscribers-count {
    margin-block: var(--space-2) 0;
  }
</style>
