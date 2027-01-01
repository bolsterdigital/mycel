<!-- The revisions of one item (TODO #11 A1) on the overview pattern: newest first, when and by
     whom, and which one is the draft, live or planned. Per older revision: compare it with the
     draft, preview it (a new tab, the default locale) and put it back as the draft. Putting back
     asks nothing first, because it undoes nothing: the draft it replaces is the next row. The
     comparison stands above the list while it is asked for, with the same action in sight. -->
<script lang="ts">
  import RevisionChanges from '#lib/admin/revisions/RevisionChanges.svelte';
  import { formatPlanned } from '#lib/admin/format.js';
  import {
    Actions,
    Badge,
    Button,
    Notice,
    OverviewPage,
    RowActions,
    Section,
    Table,
  } from '#lib/admin/ui/index.js';
  import { fill, refusalCopy, ui } from '../../../../../../../i18n/index.js';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
  const t = $derived(ui(data.locale));
  const base = $derived(`/admin/${data.tenant.slug}`);
  const edit = $derived(`${base}/content/${data.item.id}`);
  const itemTitle = $derived(data.item.title || t('admin.content.untitled'));
  const title = $derived(t('admin.content.revisions'));
  const now = new Date();
  const when = (iso: string) =>
    formatPlanned(iso, {
      locale: data.locale,
      zone: data.timeZone,
      now,
      relative: data.dateFormat !== 'absolute',
    });
  type Row = (typeof data.revisions)[number];
  const label = (r: Row) =>
    fill(t('admin.content.revisions.by'), { when: when(r.at).text, who: r.who });
  const from = $derived(data.compared?.from.id || data.revisions[1]?.id || '');
  const to = $derived(data.compared?.to.id || data.revisions[0]?.id || '');
  const failed = $derived(form && 'error' in form ? form : null);
  /** The languages after a state, only where the item has more than one. */
  const inLocales = (locales: string[]) =>
    data.item.locales.length > 1 ? ` (${locales.join(', ')})` : '';
  const restoredNote = (r: Row) => {
    const source = data.revisions.find((x) => x.id === r.restoredFrom);
    return source
      ? fill(t('admin.navigation.revision.restoredFrom'), { when: when(source.at).text })
      : t('admin.navigation.revision.restored');
  };
</script>

{#snippet rowActions(r: Row)}
  <Button
    variant="link"
    href="{base}/preview/item/{data.item.id}?revision={r.id}&locale={data.item.defaultLocale}"
    target="_blank"
    aria-label="{t('admin.content.revisions.preview')}: {label(r)}"
    >{t('admin.content.preview.title')}</Button
  >
  {#if r.id !== data.item.latest}
    <Button
      variant="link"
      href="?from={r.id}&to={data.item.latest}#changes"
      aria-label="{t('admin.content.revisions.compareDraft')}: {label(r)}"
      >{t('admin.content.revisions.compare')}</Button
    >
    {#if data.canWrite}
      <Button
        variant="link"
        form="restore-revision"
        name="revisionId"
        value={r.id}
        aria-label="{t('admin.navigation.restore')}: {label(r)}"
        >{t('admin.content.revisions.restore')}</Button
      >
    {/if}
  {/if}
{/snippet}

<svelte:head>
  <title>{title} · {itemTitle} · {t('admin.title')}</title>
</svelte:head>

<OverviewPage
  {title}
  locale={data.locale}
  breadcrumb={[{ label: itemTitle, href: edit }, { label: title }]}
  description={t('admin.content.revisions.intro')}
  listTitle={title}
  paging={data.next ? { next: `?after=${data.next}` } : undefined}
>
  {#snippet notices()}
    {#if failed}
      <Notice tone="error" title={t('admin.content.revisions.error.title')}
        ><p>{refusalCopy(t, failed)}</p></Notice
      >
    {/if}
  {/snippet}
  {#snippet intro()}
    {#if data.compared}
      {@const { from, to, rows } = data.compared}
      <Section
        id="changes"
        title={t('admin.content.revisions.changes')}
        intro={fill(t('admin.content.revisions.between'), {
          from: when(from.at).text,
          to: when(to.at).text,
        })}
        locale={data.locale}
      >
        <RevisionChanges {rows} locale={data.locale} />
        {#if data.canWrite && from.id !== data.item.latest && to.id === data.item.latest && rows.length}
          <Actions>
            <Button variant="secondary" form="restore-revision" name="revisionId" value={from.id}
              >{fill(t('admin.content.revisions.restoreFrom'), {
                when: when(from.at).text,
              })}</Button
            >
          </Actions>
        {/if}
      </Section>
    {/if}
  {/snippet}

  <form id="restore-revision" method="post" action="?/restore">
    <input type="hidden" name="baseRevisionId" value={data.item.latest} />
  </form>
  <Table
    id="revisions"
    caption={title}
    hideCaption
    stack
    columns={[
      { key: 'when', label: t('admin.navigation.column.when') },
      { key: 'who', label: t('admin.content.revisions.column.who') },
      { key: 'state', label: t('admin.content.revisions.column.state') },
      {
        key: 'actions',
        label: t('admin.content.list.column.actions'),
        class: 'ui-row-actions-cell',
      },
    ]}
  >
    {#snippet rows()}
      {#each data.revisions as r (r.id)}
        {@const at = when(r.at)}
        {@const latest = r.id === data.item.latest}
        <tr>
          <th scope="row">
            <time datetime={at.iso} title={at.full}>{at.text}</time>
            <RowActions menu={t('admin.content.row.menu')} name={label(r)}
              >{@render rowActions(r)}</RowActions
            >
          </th>
          <td data-label={t('admin.content.revisions.column.who')}>{r.who}</td>
          <td
            data-label={r.live.length || r.planned.length || r.restoredFrom || latest
              ? t('admin.content.revisions.column.state')
              : undefined}
          >
            {#if r.live.length}<Badge tone="success"
                >{t('admin.content.revisions.live')}{inLocales(r.live)}</Badge
              >{/if}
            {#if r.planned.length}<Badge tone="info"
                >{t('admin.content.list.status.scheduled')}{inLocales(r.planned)}</Badge
              >{/if}
            {#if latest}<Badge>{t('admin.navigation.revision.current')}</Badge>{/if}
            {#if r.restoredFrom}{restoredNote(r)}{/if}
          </td>
          <td class="ui-row-actions-cell"><RowActions shown>{@render rowActions(r)}</RowActions></td
          >
        </tr>
      {/each}
    {/snippet}
  </Table>

  {#snippet after()}
    {#if data.revisions.length > 2}
      <form method="get" class="card">
        <h2>{t('admin.content.revisions.compareTwo')}</h2>
        {#each [['from', from], ['to', to]] as [name, selected] (name)}
          <div class="field">
            <label for="compare-{name}"
              >{t(
                name === 'from' ? 'admin.content.revisions.from' : 'admin.content.revisions.to'
              )}</label
            >
            <select id="compare-{name}" {name}>
              {#each data.revisions as r (r.id)}
                <option value={r.id} selected={r.id === selected}>{label(r)}</option>
              {/each}
            </select>
          </div>
        {/each}
        <div class="actions">
          <button type="submit">{t('admin.content.revisions.compare')}</button>
        </div>
      </form>
    {/if}
  {/snippet}
</OverviewPage>

<style>
  /* A day and its time are one word here: the rows of a list of versions differ in nothing else. */
  time {
    white-space: nowrap;
  }
</style>
