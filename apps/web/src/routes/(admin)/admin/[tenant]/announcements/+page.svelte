<!-- The announcement bars of a site: per bar its text (to its form), where it leads, its period in
     words, where it stands as one badge, and the one step that belongs to a row, on or off. The
     badge answers what this list is for: which one visitors see now, and which takes its place or
     comes back. Core foresees that; `words.ts` says it. The second list of Campaigns, so it has
     that title and says its own name in the tab. -->
<script lang="ts">
  import { periodWords, stateBadge, type Speaker } from '#lib/admin/announcements/words.js';
  import { campaignTabs } from '#lib/admin/campaigns/tabs.js';
  import { formatPlanned } from '#lib/admin/format.js';
  import {
    Badge,
    Button,
    Notice,
    OverviewPage,
    RowActions,
    SubNav,
    Table,
  } from '#lib/admin/ui/index.js';
  import { refusalCopy, ui } from '../../../../../i18n/index.js';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
  const t = $derived(ui(data.locale));
  const home = $derived(`/admin/${data.tenant.slug}`);
  const base = $derived(`${home}/announcements`);
  const title = $derived(t('admin.announcement.title'));
  const now = new Date();
  const speaker: Speaker = $derived({
    t,
    now,
    at: (iso) =>
      formatPlanned(iso, {
        locale: data.locale,
        zone: data.timeZone,
        now,
        relative: data.dateFormat !== 'absolute',
      }).text,
  });
</script>

<svelte:head>
  <title>{title} · {data.tenant.name} · {t('admin.title')}</title>
</svelte:head>

{#snippet create()}
  <Button href="{base}/new">{t('admin.announcement.new')}</Button>
{/snippet}

<OverviewPage
  title={t('admin.campaign.title')}
  locale={data.locale}
  breadcrumb={[{ label: data.tenant.name, href: home }, { label: t('admin.campaign.title') }]}
  listTitle={title}
  hideListTitle
  listInfo={t('admin.announcement.info')}
  actions={data.canCreate && data.bars.length ? create : undefined}
  empty={data.bars.length
    ? undefined
    : {
        title: t('admin.announcement.empty'),
        body: t('admin.announcement.empty.body'),
        icon: 'megaphone',
        action: data.canCreate ? create : undefined,
      }}
  paging={data.paging}
>
  {#snippet notices()}
    {#if form?.error}<Notice tone="error">{refusalCopy(t, form)}</Notice>
    {:else if data.done}<Notice tone="success">{t(`admin.announcement.done.${data.done}`)}</Notice
      >{/if}
  {/snippet}
  {#snippet intro()}<SubNav
      label={t('admin.campaign.title')}
      items={campaignTabs(t, home, 'announcements')}
    />{/snippet}
  <Table
    id="announcements"
    caption={title}
    hideCaption
    stack
    level
    columns={[
      { key: 'text', label: t('admin.announcement.column.text') },
      { key: 'target', label: t('admin.announcement.column.target') },
      { key: 'period', label: t('admin.announcement.column.period') },
      { key: 'state', label: t('admin.announcement.column.state') },
      ...(data.canPublish
        ? [
            {
              key: 'actions',
              label: t('admin.content.list.column.actions'),
              class: 'ui-row-actions-cell',
            },
          ]
        : []),
    ]}
  >
    {#snippet rows()}
      {#each data.bars as bar (bar.id)}
        {@const badge = stateBadge(t, bar.standing, bar.address)}
        {@const name = bar.text ?? t('admin.announcement.untitled')}
        {@const step = bar.standing.state === 'draft' ? 'publish' : 'unpublish'}
        <tr>
          <th scope="row" data-label={t('admin.announcement.column.text')}>
            {#if bar.canEdit}<a href="{base}/{bar.id}">{name}</a>{:else}{name}{/if}
          </th>
          <td data-label={t('admin.announcement.column.target')}>{bar.leadsTo}</td>
          <td data-label={t('admin.announcement.column.period')}
            >{periodWords(speaker, bar.standing)}</td
          >
          <td data-label={t('admin.announcement.column.state')}
            ><Badge tone={badge.tone}>{badge.label}</Badge></td
          >
          {#if data.canPublish}
            <td class="ui-row-actions-cell">
              <!-- One that is over is off the site by itself. -->
              {#if bar.standing.state !== 'over'}
                <form method="post">
                  <input type="hidden" name="id" value={bar.id} />
                  <input type="hidden" name="version" value={bar.version} />
                  <RowActions>
                    <Button
                      variant="link"
                      formaction="?/{step}"
                      aria-label="{t(`admin.announcement.${step}`)}: {name}"
                      >{t(`admin.announcement.${step}`)}</Button
                    >
                  </RowActions>
                </form>
              {/if}
            </td>
          {/if}
        </tr>
      {/each}
    {/snippet}
  </Table>
</OverviewPage>
