<!-- The campaigns of a site on the overview pattern: per campaign its landing page's
     title (to the page's editor, where the campaign panel is), kind, participation, where the page
     is published and the count, which links to the campaign's result. One primary action: a new campaign, whose kind is chosen on the
     next screen. The announcement bar is the second list here, behind a SubNav of links. Native
     links and a plain table; nothing needs JavaScript. -->
<script lang="ts">
  import { pickAny } from '@mycel/core';
  import { campaignTabs } from '#lib/admin/campaigns/tabs.js';
  import { Badge, Button, OverviewPage, SubNav, Table } from '#lib/admin/ui/index.js';
  import { fill, ui } from '../../../../../i18n/index.js';
  import { countFigures } from '#lib/campaign-count.js';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
  const t = $derived(ui(data.locale));
  const base = $derived(`/admin/${data.tenant.slug}`);
  const title = $derived(t('admin.campaign.title'));
  const tone = { draft: 'neutral', open: 'success', closed: 'warning' } as const;
</script>

<svelte:head>
  <title>{title} · {data.tenant.name} · {t('admin.title')}</title>
</svelte:head>

{#snippet create()}
  <Button href="{base}/campaigns/new">{t('admin.campaign.new')}</Button>
{/snippet}

<OverviewPage
  {title}
  locale={data.locale}
  breadcrumb={[{ label: data.tenant.name, href: base }, { label: title }]}
  listTitle={data.archived ? t('admin.campaign.archivedList') : title}
  listInfo={t('admin.campaign.intro')}
  empty={data.campaigns.length
    ? undefined
    : {
        title: t(data.archived ? 'admin.campaign.emptyArchived' : 'admin.campaign.empty'),
        icon: 'megaphone',
        body: data.archived ? undefined : t('admin.campaign.empty.body'),
        action: data.canCreate && !data.archived ? create : undefined,
      }}
>
  {#snippet actions()}
    {#if data.canCreate && data.campaigns.length}{@render create()}{/if}
    <Button
      variant="link"
      href={data.archived ? `${base}/campaigns` : `${base}/campaigns?archived=1`}
      >{t(data.archived ? 'admin.campaign.showActive' : 'admin.campaign.showArchived')}</Button
    >
  {/snippet}
  {#snippet intro()}<SubNav label={title} items={campaignTabs(t, base, 'campaigns')} />{/snippet}
  <Table
    id="campaigns"
    caption={data.archived ? t('admin.campaign.archivedList') : title}
    hideCaption={!data.archived}
    stack
    level
    columns={[
      { key: 'title', label: t('admin.campaign.column.title') },
      { key: 'kind', label: t('admin.campaign.column.kind') },
      { key: 'state', label: t('admin.campaign.column.state') },
      { key: 'page', label: t('admin.campaign.column.page') },
      { key: 'count', label: t('admin.campaign.column.count'), numeric: true },
    ]}
  >
    {#snippet rows()}
      {#each data.campaigns as c (c.id)}
        {@const figures = countFigures(c, c.goal?.target ?? null, data.locale)}
        <tr>
          <th scope="row" data-label={t('admin.campaign.column.title')}>
            {#if c.landing}<a href="{base}/content/{c.landingItemId}"
                >{pickAny(c.landing.title, data.locale, data.tenant.defaultLocale) ??
                  c.landing.slug}</a
              >{:else}{t('admin.campaign.landingTrashed')}{/if}
          </th>
          <td data-label={t('admin.campaign.column.kind')}>{t(`admin.campaign.kind.${c.kind}`)}</td>
          <td data-label={t('admin.campaign.column.state')}
            ><Badge tone={tone[c.participation.state]}
              >{t(`admin.campaign.state.${c.participation.state}`)}</Badge
            ></td
          >
          <td data-label={t('admin.campaign.column.page')}>
            {c.landing?.published.length
              ? fill(t('admin.campaign.page.published'), {
                  locales: c.landing.published.join(', '),
                })
              : t('admin.campaign.page.draft')}
          </td>
          <td class="numeric" data-label={t('admin.campaign.column.count')}>
            <a href="{base}/campaigns/{c.id}/result"
              >{figures.target === null
                ? figures.count
                : fill(t('admin.campaign.count.ofTarget'), {
                    count: figures.count,
                    target: figures.target,
                  })}</a
            >
          </td>
        </tr>
      {/each}
    {/snippet}
  </Table>
</OverviewPage>
