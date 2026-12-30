<!-- The podcasts of the site: which are on, and when each last changed. -->
<script lang="ts">
  import { pickAny } from '@mycel/core';
  import { formatWhen } from '#lib/admin/format.js';
  import { Badge, Button, OverviewPage, Table } from '#lib/admin/ui/index.js';
  import { ui } from '../../../../../i18n/index.js';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
  const t = $derived(ui(data.locale));
  const site = $derived(`/admin/${data.tenant.slug}`);
  const base = $derived(`${site}/podcasts`);
  const title = $derived(t('admin.podcasts.title'));
</script>

<svelte:head><title>{title} · {data.tenant.name}</title></svelte:head>

{#snippet create()}
  <Button href="{base}/new">{t('admin.podcasts.new')}</Button>
{/snippet}

<OverviewPage
  {title}
  locale={data.locale}
  breadcrumb={[{ label: data.tenant.name, href: site }, { label: title }]}
  listTitle={title}
  empty={data.podcasts.length
    ? undefined
    : {
        title: t('admin.podcasts.empty'),
        icon: 'mic',
        body: t('admin.podcasts.empty.body'),
        action: data.write ? create : undefined,
      }}
>
  {#snippet actions()}
    {#if data.write && data.podcasts.length}{@render create()}{/if}
  {/snippet}
  <Table
    id="podcasts"
    caption={title}
    hideCaption
    stack
    columns={[
      { key: 'name', label: t('admin.sections.name') },
      { key: 'state', label: t('admin.podcasts.state') },
      { key: 'changed', label: t('admin.podcasts.changed'), time: true },
    ]}
  >
    {#snippet rows()}
      {#each data.podcasts as podcast (podcast.id)}
        {@const name =
          pickAny(podcast.title, data.contentLocale, data.tenant.defaultLocale) ?? podcast.slug}
        {@const when = formatWhen(podcast.updatedAt, { locale: data.locale, zone: data.timeZone })}
        <tr>
          <th scope="row" data-label={t('admin.sections.name')}>
            {#if data.write}<a href="{base}/{podcast.id}">{name}</a>{:else}{name}{/if}
          </th>
          <td data-label={t('admin.podcasts.state')}>
            <Badge tone={podcast.enabled ? 'success' : 'neutral'}
              >{t(podcast.enabled ? 'admin.podcast.on' : 'admin.podcast.off')}</Badge
            >
          </td>
          <td class="time" data-label={t('admin.podcasts.changed')}>
            <time datetime={when.iso} title={when.full}>{when.text}</time>
          </td>
        </tr>
      {/each}
    {/snippet}
  </Table>
</OverviewPage>
