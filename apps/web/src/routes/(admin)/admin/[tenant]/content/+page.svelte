<!-- The content list (TODO #11 A1, brief #56 § C2) on the overview pattern: pages and articles
     are separate menu items (editor trial 2026-10-28), one table row per item in the content
     locale (#66 PR 4): its title, one status badge, and the other locales as links to that
     translation, with a word where it is behind or missing (a dot alone says nothing to touch or
     a keyboard). Above the table the filter bar of the audit log: a search and one status in a
     GET form, and behind "more filters" the rest of what a list can be narrowed by, each filter
     that is on a chip that takes it off; the column headings sort, and a person picks the columns
     and the page size (`content-list.ts`). Every view is a link built by the route, so the list
     works without JavaScript; the table scrolls inside its own region on a narrow screen, never
     the page. The page title is the one visible heading (#87); "updated" is relative in the
     operator's zone, the full moment in its title. A row carries its item's id, so the way back
     from an item lands on it. A row's actions post through one form outside the table,
     which no form can wrap; `RowActions` says how they show per width. A row is one line: the
     box that selects it has a column of its own, "all" stands in that column's heading, and the
     form for several rows stands under the list and shows, with a script, once a row is
     selected. The count and the choice of columns share the line of the column headings.
     A page or article this site started with carries the badge "Example" inside its title's link
     until someone saves it, and one line above the list leads to where the examples are cleared,
     for as long as there is something to clear. -->
<script lang="ts">
  import { dateLocale } from '@mycel/core';
  import {
    ActionLine,
    Actions,
    Badge,
    Button,
    Choices,
    ConfirmAction,
    Dialog,
    Field,
    FilterBar,
    FilterChips,
    Notice,
    OverviewPage,
    RowActions,
    RowSelect,
    Select,
    Table,
    Moment,
  } from '#lib/admin/ui/index.js';
  import { formatWhen } from '#lib/admin/format.js';
  import { fill, plural, ui, type UiKey } from '../../../../../i18n/index.js';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
  import AdminScript from '#lib/admin/trusted/AdminScript.svelte';
  const t = $derived(ui(data.locale));
  const base = $derived(`/admin/${data.tenant.slug}/content`);
  const status = (s: string) => t(`admin.content.status.${s}` as UiKey);
  const TONE = {
    draft: 'neutral',
    scheduled: 'info',
    published: 'success',
    unpublished: 'warning',
    changed: 'warning',
    missing: 'neutral',
  } as const;
  const tone = (s: string) => TONE[s as keyof typeof TONE] ?? 'neutral';
  // The admin renders on the server only (csr = false), so `now` is the moment of the request.
  const now = new Date();
  const when = (iso: string) =>
    formatWhen(iso, {
      locale: data.locale,
      zone: data.timeZone,
      now,
      relative: data.dateFormat !== 'absolute',
    });
  /** What the list is of: pages, articles, or the pages with a profile (events, zones). */
  const listed = $derived(data.view.profile ?? data.type);
  const kind = $derived(t(`admin.content.filter.${listed}`));
  const number = (n: number) => new Intl.NumberFormat(data.locale).format(n);
  const count = $derived(
    plural(
      t,
      data.filtered ? 'admin.content.list.found' : `admin.content.list.count.${listed}`,
      data.total,
      { n: number(data.total) }
    )
  );
  // Without any, a reader would open a menu with nothing in it. Taking offline needs a live page.
  const nameOf = (item: (typeof data.items)[number]) => item.title || t('admin.content.untitled');
  const hasActions = (item: (typeof data.items)[number]) =>
    Boolean(item.live || item.preview || data.canWrite || data.canPublish);
  // A page on which no row has any keeps no column for them: without the row's actions the table
  // is no container, so an empty column would never give way below 58rem.
  const canBulk = $derived(data.canPublish || (data.type === 'article' && data.canWrite));
  const anyActions = $derived(data.items.some(hasActions));
  const columnLabel = (column: (typeof data.columnChoices)[number]) =>
    t(`admin.content.list.column.${column}` as const);
  /** A day of the filter, as the operator reads dates: it is a calendar day, so no zone. */
  const dayText = (value: string) =>
    new Intl.DateTimeFormat(dateLocale(data.locale), {
      dateStyle: 'medium',
      timeZone: 'UTC',
    }).format(Date.parse(`${value}T00:00:00Z`));
  const chipValue = (chip: (typeof data.chips)[number]) =>
    chip.name === 'status' && data.view.status
      ? t(`admin.content.list.status.${data.view.status}` as const)
      : chip.name === 'translation' && data.view.translation
        ? t(`admin.content.list.locale.${data.view.translation}` as const)
        : chip.name === 'access' && data.view.access
          ? t(`admin.content.list.access.${data.view.access}` as const)
          : chip.name === 'from' || chip.name === 'to'
            ? dayText(chip.value)
            : chip.value;
  /** The sentence about the examples, around how many there are on the whole site. */
  const examplesLeft = $derived(t('admin.content.examples.left').split('{count}'));
  // The filters behind the fold stay in view while one of them is on.
  const moreOn = $derived(data.chips.some((chip) => chip.name !== 'q' && chip.name !== 'status'));
  const nothing = $derived(
    data.view.q
      ? fill(t('admin.content.list.none.q'), { q: data.view.q })
      : t('admin.content.list.none')
  );
</script>

{#snippet create()}
  <form method="POST" action="?/create">
    <input type="hidden" name="type" value={data.type} />{#if data.view.profile}<input
        type="hidden"
        name="profile"
        value={data.view.profile}
      />{/if}<Button>{t(`admin.content.new.${listed}`)}</Button>
  </form>
{/snippet}

{#snippet rowActions(item: (typeof data.items)[number])}
  {@const name = item.title || t('admin.content.untitled')}
  {#if item.live}
    <a
      class="ui-button link"
      href={item.live}
      target="_blank"
      aria-label="{t('admin.content.row.site')}: {name}"
      aria-describedby="new-tab">{t('admin.content.row.site')}</a
    >
  {/if}
  {#if item.preview}
    <a
      class="ui-button link"
      href={item.preview}
      target="_blank"
      aria-label="{t('admin.content.row.preview')}: {name}"
      aria-describedby="new-tab">{t('admin.content.row.preview')}</a
    >
  {/if}
  {#if data.canWrite}
    <button
      class="ui-button link"
      type="submit"
      form="content-row-actions"
      formaction={data.links.duplicate}
      name="item"
      value={item.id}
      aria-label="{t('admin.content.row.duplicate')}: {name}"
      >{t('admin.content.row.duplicate')}</button
    >
  {/if}
  {#if data.canPublish && item.live}
    <ConfirmAction
      variant="link"
      label={t('admin.content.action.unpublish')}
      question={fill(t('admin.content.row.offline.question'), { locale: data.workLocale })}
      confirm={t('admin.content.row.offline.confirm')}
      {name}
      form="content-row-actions"
      formaction={data.links.unpublish}
      field={{ name: 'item', value: item.id }}
    />
  {/if}
  {#if data.canPublish}
    <ConfirmAction
      variant="link"
      label={t('admin.content.row.delete')}
      question={t('admin.content.row.delete.question')}
      confirm={t('admin.content.row.delete.confirm')}
      {name}
      form="content-row-actions"
      formaction={data.links.delete}
      field={{ name: 'item', value: item.id }}
    />
  {/if}
{/snippet}

{#snippet moreFilters()}
  {#if data.type === 'article'}
    <Select
      id="content-author"
      name="author"
      size="m"
      value={data.view.author ?? ''}
      options={[
        { value: '', label: t('admin.content.list.author.all') },
        ...data.authors.map((a) => ({ value: a.id, label: a.name })),
      ]}
      label={t('admin.content.list.column.author')}
      locale={data.locale}
    />
    <Select
      id="content-section"
      name="section"
      size="m"
      value={data.view.section ?? ''}
      options={[
        { value: '', label: t('admin.content.list.section.all') },
        ...data.sections.map((s) => ({ value: s.id, label: s.name })),
      ]}
      label={t('admin.content.list.column.section')}
      locale={data.locale}
    />
    <Field
      id="content-tag"
      name="tag"
      size="m"
      value={data.view.tag}
      label={t('admin.content.list.tag')}
      locale={data.locale}
    />
  {/if}
  <Field
    id="content-from"
    name="from"
    type="date"
    size="m"
    value={data.view.from}
    label={t('admin.content.list.from')}
    locale={data.locale}
  />
  <Field
    id="content-to"
    name="to"
    type="date"
    size="m"
    value={data.view.to}
    label={t('admin.content.list.to')}
    locale={data.locale}
  />
  {#if data.type === 'article'}
    <Select
      id="content-access"
      name="access"
      size="m"
      value={data.view.access ?? ''}
      options={[
        { value: '', label: t('admin.content.list.access.all') },
        { value: 'open', label: t('admin.content.list.access.open') },
        { value: 'closed', label: t('admin.content.list.access.closed') },
      ]}
      label={t('admin.content.list.access')}
      locale={data.locale}
    />
  {/if}
  {#if data.multi}
    <Select
      id="content-translation"
      name="translation"
      size="m"
      value={data.view.translation ?? ''}
      options={[
        { value: '', label: t('admin.content.list.translation.all') },
        ...data.translations.map((state) => ({
          value: state,
          label: t(`admin.content.list.translation.${state}` as const),
        })),
      ]}
      label={t('admin.content.list.translation')}
      locale={data.locale}
    />
  {/if}
{/snippet}

<svelte:head>
  <title>{kind} · {data.tenant.name} · {t('admin.title')}</title>
</svelte:head>

<OverviewPage
  title={kind}
  locale={data.locale}
  listTitle={kind}
  empty={data.items.length > 0
    ? undefined
    : data.tooBroad
      ? {
          title: t('admin.content.list.tooBroad'),
          body: fill(t('admin.content.list.tooBroad.body'), { limit: number(data.walkLimit) }),
        }
      : data.filtered
        ? { title: nothing, body: t('admin.content.list.none.body') }
        : {
            title: t(`admin.content.empty.${listed}`),
            body: data.canWrite ? t(`admin.content.empty.${listed}.body`) : undefined,
            action: data.canWrite ? create : undefined,
          }}
  paging={data.links.previous || data.links.next
    ? {
        previous: data.links.previous,
        next: data.links.next,
        position: fill(t('admin.content.list.position'), {
          from: number(data.range.from),
          to: number(data.range.to),
          total: number(data.total),
        }),
      }
    : undefined}
>
  {#snippet notices()}
    {#if form}<Notice tone="error"
        ><p>{fill(t(form.error), form as unknown as Record<string, string>)}</p></Notice
      >{/if}
    {#if data.trashed}<Notice tone="success"
        ><p>
          {t('admin.content.delete.done')}
          <a href={data.links.trash}>{t('admin.content.trash.title')}</a>
        </p></Notice
      >{/if}
    {#if data.cleared}<Notice tone="success"
        ><p>
          {t('admin.content.examples.done')}
          <a href={data.links.trash}>{t('admin.content.trash.title')}</a>
        </p></Notice
      >{/if}
    {#if data.offline}<Notice tone="success"
        ><p>
          {fill(t('admin.content.publication.done.unpublish'), { locale: data.workLocale })}
        </p></Notice
      >{/if}
  {/snippet}
  {#snippet intro()}
    {#if data.clearable}
      <ActionLine href={data.links.examples} action={t('admin.content.examples.title')}
        >{examplesLeft[0]}<strong
          >{plural(t, 'admin.content.examples.count', data.examples.length)}</strong
        >{examplesLeft[1]}</ActionLine
      >
    {/if}
  {/snippet}
  {#snippet actions()}
    <!-- An empty list offers this once, where the reader is looking. -->
    {#if data.canWrite && (data.total > 0 || data.filtered)}{@render create()}{/if}
    {#if data.canPublish}<Button variant="link" href={data.links.trash}
        >{t('admin.content.trash.title')}</Button
      >{/if}
  {/snippet}
  {#snippet filters()}
    <FilterBar
      label={t('admin.content.list.filter')}
      keep={data.keep}
      more={{ label: t('admin.content.list.more'), open: moreOn, fields: moreFilters }}
      submit={t('admin.content.list.submit')}
      clear={data.filtered
        ? { href: data.links.clear, label: t('admin.content.list.clear') }
        : undefined}
    >
      <Field
        id="content-q"
        name="q"
        type="search"
        size="m"
        value={data.view.q}
        label={t('admin.content.list.search')}
        locale={data.locale}
      />
      <Select
        id="content-status"
        name="status"
        size="m"
        value={data.view.status ?? ''}
        options={[
          { value: '', label: t('admin.content.list.status.all') },
          ...data.statuses.map((s) => ({
            value: s,
            label: t(`admin.content.list.status.${s}` as const),
          })),
        ]}
        label={t('admin.content.state')}
        locale={data.locale}
      />
    </FilterBar>
    {#if data.chips.length}
      <FilterChips
        label={t('admin.content.list.chips')}
        items={data.chips.map((chip) => {
          const label = `${t(`admin.content.list.chip.${chip.name}` as const)}: ${chipValue(chip)}`;
          return {
            label,
            href: chip.href,
            remove: fill(t('admin.content.list.chip.remove'), { filter: label }),
          };
        })}
      />
    {/if}
  {/snippet}

  <form id="content-row-actions" method="POST">
    <input type="hidden" name="locale" value={data.workLocale} />
  </form>
  <Dialog id="content-display" title={t('admin.content.list.display')} locale={data.locale}>
    <form method="POST" action={data.links.display} class="ui-fields">
      <Choices
        id="content-columns"
        name="column"
        type="checkbox"
        legend={t('admin.content.list.display.columns')}
        locale={data.locale}
        selected={data.display.columns}
        options={data.columnChoices.map((column) => ({
          value: column,
          label: columnLabel(column),
        }))}
      />
      <Select
        id="content-per"
        name="per"
        size="xs"
        value={String(data.display.per)}
        options={data.pageSizes.map((size) => ({
          value: String(size),
          label: String(size),
        }))}
        label={t('admin.content.list.display.per')}
        locale={data.locale}
      />
      <Actions>
        <Button>{t('admin.content.list.display.save')}</Button>
      </Actions>
    </form>
  </Dialog>
  <Table
    id="content-table"
    caption={kind}
    hideCaption
    level
    select={canBulk
      ? {
          id: 'bulk-all',
          name: 'all',
          value: 'yes',
          form: 'content-bulk',
          label: t('admin.content.bulk.all'),
        }
      : undefined}
    count={data.tooBroad ? undefined : count}
    columns={[
      { key: 'title', label: t('admin.content.field.title'), sortable: true },
      ...data.display.columns.map((column) => ({
        key: column,
        label: columnLabel(column),
        sortable: column === 'updated' || column === 'created',
        time: column === 'updated' || column === 'created',
      })),
      ...(anyActions
        ? [
            {
              key: 'actions',
              label: t('admin.content.list.column.actions'),
              class: 'ui-row-actions-cell',
            },
          ]
        : []),
    ]}
    sort={{ key: data.view.sort, dir: data.view.dir }}
    sortHref={(key, dir) => data.links.sort[key]?.[dir] ?? data.links.clear}
  >
    {#snippet tools()}
      <Button variant="link" type="button" commandfor="content-display" command="show-modal"
        >{t('admin.content.list.display')}</Button
      >
    {/snippet}
    {#snippet rows()}
      {#each data.items as item (item.id)}
        <tr id="item-{item.id}">
          {#if canBulk}
            <td class="ui-table-select">
              <RowSelect
                id="select-{item.id}"
                name="selected"
                value={item.id}
                form="content-bulk"
                label={fill(t('admin.content.bulk.select'), { title: nameOf(item) })}
              >
                <input type="hidden" form="content-bulk" name="visible" value={item.id} />
                <input
                  type="hidden"
                  form="content-bulk"
                  name="base-{item.id}"
                  value={item.latestRevisionId}
                />
              </RowSelect>
            </td>
          {/if}
          <!-- Named by the title alone: from its content the row header would read the menu along. -->
          <th scope="row" aria-labelledby="title-{item.id}"
            ><a id="title-{item.id}" href="{base}/{item.id}"
              ><span
                lang={item.titleLocale && item.titleLocale !== data.workLocale
                  ? item.titleLocale
                  : undefined}>{item.title || t('admin.content.untitled')}</span
              >{#if data.examples.includes(item.id)}<Badge tone="info"
                  >{t('admin.content.example')}</Badge
                >{/if}</a
            >
            {#if hasActions(item)}
              <RowActions
                menu={t('admin.content.row.menu')}
                name={item.title || t('admin.content.untitled')}
                >{@render rowActions(item)}</RowActions
              >
            {/if}</th
          >
          {#each data.display.columns as column (column)}
            <td class={[(column === 'updated' || column === 'created') && 'time']}>
              {#if column === 'status'}
                <Badge tone={tone(item.status)}>{status(item.status)}</Badge>
                {#if item.others.length}
                  <ul class="ui-locale-codes">
                    {#each item.others as o (o.locale)}
                      <li>
                        <a href="{base}/{item.id}?locale={o.locale}">{o.locale}</a
                        >{#if o.state !== 'ok'}<span
                            class="ui-locale-dot {o.state}"
                            aria-hidden="true"
                          ></span>{t(`admin.content.list.locale.${o.state}` as const)}{/if}
                      </li>
                    {/each}
                  </ul>
                {/if}
              {:else if column === 'author'}
                {item.authors.join(', ')}
              {:else if column === 'section'}
                {item.sections.join(', ')}
              {:else if column === 'tags'}
                {item.tags.join(', ')}
              {:else if column === 'slug'}
                {item.slug}
              {:else}
                {@const moment = when(column === 'created' ? item.created : item.updated)}
                <Moment at={moment} />
              {/if}
            </td>
          {/each}
          {#if anyActions}
            <td class="ui-row-actions-cell"
              >{#if hasActions(item)}<RowActions>{@render rowActions(item)}</RowActions>{/if}</td
            >
          {/if}
        </tr>
      {/each}
    {/snippet}
  </Table>
  {#if data.items.length && canBulk}
    <form
      id="content-bulk"
      data-bulk-form
      method="POST"
      action={data.links.bulk}
      class="ui-bulk-bar"
    >
      <h2>{t('admin.content.bulk.title')}</h2>
      <p class="ui-bulk-scope">{t('admin.content.bulk.scope')}</p>
      <p data-bulk-count data-template={t('admin.content.bulk.count')} aria-live="polite"></p>
      <Select
        id="bulk-operation"
        name="operation"
        label={t('admin.content.bulk.operation')}
        locale={data.locale}
        options={[
          ...(data.canPublish
            ? [
                { value: 'publish', label: t('admin.content.action.publish') },
                { value: 'unpublish', label: t('admin.content.action.unpublish') },
              ]
            : []),
          ...(data.type === 'article' && data.canWrite
            ? [{ value: 'section', label: t('admin.content.bulk.section') }]
            : []),
          ...(data.type === 'article' && data.canWrite && data.canPublish
            ? [
                { value: 'close', label: t('admin.content.bulk.access.closed') },
                { value: 'open', label: t('admin.content.bulk.access.open') },
              ]
            : []),
        ]}
      />
      <Select
        id="bulk-locale"
        name="locale"
        label={t('admin.content.bulk.locale')}
        locale={data.locale}
        value={data.workLocale}
        options={data.tenant.locales.map((l) => ({ value: l, label: l }))}
      />
      {#if data.type === 'article' && data.canWrite}
        <Select
          id="bulk-section"
          name="section"
          label={t('admin.content.bulk.section')}
          locale={data.locale}
          options={[
            { value: '', label: t('admin.content.bulk.noSection') },
            ...data.sections.map((s) => ({ value: s.id, label: s.name })),
          ]}
        />
      {/if}
      <Actions><Button variant="secondary">{t('admin.content.bulk.preview')}</Button></Actions>
    </form>
    <AdminScript src="/_admin/content-bulk.js" />
  {/if}
</OverviewPage>
