<!-- The component catalogue (brief #56 PR 1): each component once, with the longest real labels of
     the admin, so the UI gate in e2e/ui-gate.spec.ts measures what screens will show. Copy comes
     from the catalogs; the file names are sample data. The rail (#87) is the page's own sidebar,
     collapsed with its button; a field's hint behind its ⓘ is in the form section, a screen's
     sections under its menu item in the navigation section, and relative dates in the table. The
     item bar carries the content locale switch with a locale behind and one missing (#66 PR 4). -->
<script lang="ts">
  import {
    Actions,
    Badge,
    BlockCard,
    BlockImage,
    BlockInserter,
    BlockSummary,
    BlockText,
    Button,
    DocumentOutline,
    ItemBar,
    PublicationActions,
    PublicationButton,
    PublicationDrawer,
    LocaleSwitch,
    StatusCard,
    Card,
    CardGrid,
    DashboardWidget,
    Checkbox,
    Choices,
    ConfirmAction,
    ColorField,
    CopyField,
    Dialog,
    EmptyState,
    Section,
    StatusLine,
    Field,
    FilterBar,
    FilterChips,
    Fieldset,
    FileDrop,
    UploadDropZone,
    Icon,
    KeyReveal,
    MetaList,
    OperatorAvatar,
    NavGroup,
    Notice,
    PageHeader,
    Pagination,
    Panel,
    RowAction,
    RowActions,
    RowSelect,
    Select,
    SiteLink,
    SubNav,
    Table,
    Tabs,
    WritingSheet,
  } from '#lib/admin/ui/index.js';
  import { BLOCK_ICONS } from '#lib/admin/block-presentation.js';
  import SavePattern from '#lib/admin/patterns/SavePattern.svelte';
  import FormatBar from '#lib/editor/FormatBar.svelte';
  import { Formatting } from '#lib/editor/formatting.svelte.js';
  import { INSERTABLE_BLOCK_TYPES } from '@mycel/core';
  import { formatWhen } from '#lib/admin/format.js';
  import { fill, plural, ui } from '../../../../../i18n/index.js';
  import { PATTERNS } from './patterns.js';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
  const t = $derived(ui(data.locale));
  const base = $derived(`/admin/${data.tenant.slug}`);
  const here = $derived(`${base}/_ui`);
  const sample = '/_admin/ui-sample.svg';
  /** The publication button beside the one in the bar: a draft, online, planned, no version yet. */
  const draft = { live: null, changes: false, pin: null };
  const publicationStates = [
    draft,
    { ...draft, live: true },
    { ...draft, pin: { revision: { latest: true } } },
    undefined,
  ];
  /** The formatting bar at rest: no text to act on, so nothing is on and history is empty. */
  const sampleFormatting = new Formatting(
    () => false,
    () => ''
  );
  const size = (n: number) =>
    new Intl.NumberFormat(data.locale, {
      style: 'unit',
      unit: 'megabyte',
      maximumFractionDigits: 1,
    }).format(n / 1024 ** 2);
  const date = (iso: string) =>
    formatWhen(iso, {
      locale: data.locale,
      zone: data.timeZone,
      relative: data.dateFormat !== 'absolute',
    });
</script>

{#snippet sampleRowActions()}
  <a class="ui-button link" href="#ui-row-actions" aria-label="{t('admin.content.row.site')}: Brood"
    >{t('admin.content.row.site')}</a
  >
  <a
    class="ui-button link"
    href="#ui-row-actions"
    aria-label="{t('admin.content.row.preview')}: Brood">{t('admin.content.row.preview')}</a
  >
  <button
    class="ui-button link"
    form="ui-row-actions-form"
    aria-label="{t('admin.content.row.duplicate')}: Brood"
    >{t('admin.content.row.duplicate')}</button
  >
  <ConfirmAction
    variant="link"
    label={t('admin.content.action.unpublish')}
    question={fill(t('admin.content.row.offline.question'), { locale: 'nl' })}
    confirm={t('admin.content.row.offline.confirm')}
    name="Brood"
    form="ui-row-actions-form"
  />
{/snippet}

<svelte:head>
  <title>{t('admin.ui.catalogue.title')} · {data.tenant.name}</title>
</svelte:head>

<main class="page admin ui-catalogue">
  <PageHeader
    title={t('admin.ui.catalogue.title')}
    locale={data.locale}
    breadcrumb={[
      { label: t('admin.back'), href: '/admin' },
      { label: data.tenant.name, href: base },
      { label: t('admin.ui.catalogue.title') },
    ]}
    description={t('admin.ui.catalogue.intro')}
  >
    {#snippet actions()}
      <Button href="{base}/media">{t('admin.media.upload.title')}</Button>
    {/snippet}
  </PageHeader>

  <section aria-labelledby="ui-patterns">
    <h2 id="ui-patterns">{t('admin.ui.catalogue.patterns')}</h2>
    <p>{t('admin.ui.catalogue.patterns.intro')}</p>
    <ul class="ui-meta-links">
      {#each PATTERNS as pattern (pattern)}
        <li><a href="{here}/{pattern}">{t(`admin.ui.pattern.${pattern}`)}</a></li>
      {/each}
    </ul>
  </section>

  <section aria-labelledby="ui-account">
    <h2 id="ui-account">{t('admin.shell.account')}</h2>
    <p><OperatorAvatar name="Sam Dixon" email="sam@example.test" /> Sam Dixon</p>
  </section>

  <section aria-labelledby="ui-buttons">
    <h2 id="ui-buttons">{t('admin.ui.catalogue.buttons')}</h2>
    <Actions>
      <Button>{t('admin.media.save')}</Button>
      <Button variant="secondary" href={sample}>{t('admin.media.download.original')}</Button>
      <Button variant="danger">{t('admin.media.delete')}</Button>
      <Button variant="link" href={base}>{t('admin.connections.cancel')}</Button>
      <Button variant="quiet" href="#ui-buttons"
        ><Icon name="settings" />{t('admin.forms.settings')}</Button
      >
    </Actions>
    <Actions stack>
      <Button>{fill(t('admin.content.publication.unschedule'), { locale: 'nl' })}</Button>
      <Button variant="secondary">{t('admin.status.close.cancel')}</Button>
    </Actions>
  </section>

  <section aria-labelledby="ui-navigation-row">
    <h2 id="ui-navigation-row">{t('admin.forms.fields')}</h2>
    <RowAction href="#ui-navigation-row" title={t('admin.forms.label')}>
      {t('admin.forms.option.text')} · {t('admin.forms.required')}
    </RowAction>
  </section>

  <section aria-labelledby="ui-notices">
    <h2 id="ui-notices">{t('admin.ui.catalogue.notices')}</h2>
    <Notice tone="success"><p>{t('admin.ui.catalogue.notice.success')}</p></Notice>
    <Notice tone="info"><p>{t('admin.ui.catalogue.notice.info')}</p></Notice>
    <Notice tone="warning"><p>{t('admin.ui.catalogue.notice.warning')}</p></Notice>
    <Notice tone="error" title={t('error.summary.title')}>
      <p>{t('admin.ui.catalogue.notice.error')}</p>
    </Notice>
  </section>

  <Section
    id="ui-status-lines"
    title={t('admin.ui.catalogue.statusLines')}
    intro={t('admin.ui.catalogue.statusLines.intro')}
    count="4"
    locale={data.locale}
  >
    <StatusLine text={t('admin.status.jobs.none')} />
    <StatusLine tone="none" text={t('admin.status.waiting.none')} />
    <StatusLine tone="unknown" text={t('admin.status.verdict.unknown')} />
    <StatusLine tone="attention" text={plural(t, 'admin.status.verdict', 1)} />
  </Section>

  <section aria-labelledby="ui-badges">
    <h2 id="ui-badges">{t('admin.ui.catalogue.badges')}</h2>
    <p>
      <Badge>{t('admin.content.status.draft')}</Badge>
      <Badge tone="info">{t('admin.content.status.scheduled')}</Badge>
      <Badge tone="success">{t('admin.content.status.published')}</Badge>
      <Badge tone="warning">{t('admin.media.access.restricted')}</Badge>
    </p>
  </section>

  <section aria-labelledby="ui-form">
    <h2 id="ui-form">{t('admin.ui.catalogue.form')}</h2>
    <form method="get" action={here}>
      <Fieldset legend={t('admin.ui.catalogue.form.group')}>
        <Field
          id="ui-title"
          name="title"
          label={t('admin.ui.catalogue.form.title')}
          locale={data.locale}
          hint={t('admin.ui.catalogue.form.titleHint')}
          error={t('admin.ui.catalogue.form.titleError')}
          required
        />
        <Select
          id="ui-kind"
          name="kind"
          label={t('admin.ui.catalogue.form.kind')}
          locale={data.locale}
          value="article"
          options={[
            { value: 'page', label: t('admin.ui.catalogue.form.page') },
            { value: 'article', label: t('admin.ui.catalogue.form.article') },
          ]}
        />
        <Choices
          id="ui-access"
          name="access"
          legend={t('admin.ui.catalogue.form.access')}
          locale={data.locale}
          selected={['public']}
          hint={t('admin.media.access.hint')}
          options={[
            { value: 'public', label: t('admin.media.access.public') },
            { value: 'restricted', label: t('admin.media.upload.restricted') },
          ]}
        />
        <!-- Sizes and the colour field (#102): a control as wide as what it holds. -->
        <Field
          id="ui-size-number"
          name="baseSize"
          type="number"
          value="18"
          unit={t('admin.site.unit.px')}
          label={t('admin.site.field.baseSize')}
          locale={data.locale}
        />
        <Field
          id="ui-size-host"
          name="hostname"
          size="m"
          placeholder={t('admin.domains.add.placeholder')}
          label={t('admin.domains.add.hostname')}
          hint={t('admin.domains.add.hint')}
          hintInline
          locale={data.locale}
        />
        <ColorField
          id="ui-colour"
          name="colour"
          value="#1d4ed8"
          label={t('admin.site.role.primary')}
          locale={data.locale}
        />
        <ColorField
          id="ui-colour-none"
          name="colour-none"
          value=""
          label={t('admin.site.role.accent')}
          locale={data.locale}
        />
        <UploadDropZone
          url="/admin/{data.tenant.slug}/media/upload"
          locale={data.locale}
          hint={t('admin.media.upload.hint')}
        />
        <FileDrop
          id="ui-file"
          name="file"
          label={t('admin.media.upload.file')}
          locale={data.locale}
        />
      </Fieldset>
      <Fieldset legend={t('admin.ui.catalogue.form.channels')} collapsed>
        <Choices
          id="ui-channels"
          name="channels"
          type="checkbox"
          legend={t('admin.ui.catalogue.form.channels')}
          locale={data.locale}
          options={[
            { value: 'newsletter', label: t('admin.ui.catalogue.form.newsletter') },
            { value: 'feed', label: t('admin.ui.catalogue.form.feed') },
          ]}
        />
        <!-- A narrow question with an ⓘ: its legend wraps in every font, and the ⓘ stays clear of
             the first box. -->
        <Choices
          id="ui-vendors"
          name="vendors"
          type="checkbox"
          size="xs"
          legend={t('admin.site.integrations.gtm.vendors')}
          hint={t('admin.site.integrations.gtm.vendors.hint')}
          locale={data.locale}
          options={[
            { value: 'ga4', label: 'GA4' },
            { value: 'meta', label: 'Meta' },
          ]}
        />
        <Choices
          id="ui-long"
          name="long"
          type="checkbox"
          searchable
          legend={t('admin.content.field.authors')}
          locale={data.locale}
          selected={['12']}
          options={Array.from({ length: 12 }, (_, i) => ({
            value: String(i + 1),
            label: `${t('admin.content.field.authors')} ${i + 1}`,
          }))}
        />
        <Checkbox
          id="ui-noindex"
          name="noindex"
          label={t('admin.content.field.noindex')}
          hint={t('admin.ui.catalogue.form.noindexHint')}
        />
      </Fieldset>
      <Actions>
        <Button>{t('admin.media.save')}</Button>
        <Button variant="link" href={here}>{t('admin.connections.cancel')}</Button>
      </Actions>
    </form>
  </section>

  <section aria-labelledby="ui-panel">
    <h2 id="ui-panel">{t('admin.ui.catalogue.panel')}</h2>
    <Panel id="ui-panel-open" summary={t('admin.ui.catalogue.panel.summary')} open>
      <p>{t('admin.ui.catalogue.panel.body')}</p>
      <Actions stack>
        <Button variant="secondary">{t('admin.block.move.up')}</Button>
        <Button variant="secondary">{t('admin.block.move.down')}</Button>
        <Button variant="secondary" href={here}>{t('admin.block.remove')}</Button>
      </Actions>
    </Panel>
  </section>

  <section aria-labelledby="ui-block-card">
    <h2 id="ui-block-card">{t('admin.ui.catalogue.blockCard')}</h2>
    <BlockCard
      id="ui-block-card-faq"
      number={3}
      type={t('admin.block.type.faq')}
      icon={BLOCK_ICONS['faq']}
      name={t('admin.ui.catalogue.blockCard.text')}
      labels={{
        edit: t('admin.block.card.edit'),
        done: t('admin.block.card.done'),
        more: t('admin.block.card.more'),
        block: t('admin.block.card.block'),
        collapse: t('admin.block.card.collapse'),
        expand: t('admin.block.card.expand'),
      }}
      open
    >
      {#snippet rest()}
        <BlockSummary
          text={t('admin.ui.catalogue.blockCard.text')}
          entries={[t('admin.ui.catalogue.blockCard.q1'), t('admin.ui.catalogue.blockCard.q2')]}
          empty={t('admin.block.emptySummary')}
        />
      {/snippet}
      {#snippet actions()}
        <button class="ui-block-card-action" type="button"
          ><Icon name="arrow-up" />{t('admin.block.move.up')}</button
        >
        <button class="ui-block-card-action" type="button"
          ><Icon name="arrow-down" />{t('admin.block.move.down')}</button
        >
        <button class="ui-block-card-action" type="button"
          ><Icon name="copy" />{t('admin.block.duplicate')}</button
        >
        <button class="ui-block-card-action danger" type="button"
          ><Icon name="trash-2" />{t('admin.block.remove.short')}</button
        >
      {/snippet}
      <p>{t('admin.ui.catalogue.panel.body')}</p>
    </BlockCard>
    <details class="ui-block-insert">
      <summary><Icon name="plus" />{t('admin.block.insert.fold')}</summary>
    </details>
    <BlockCard
      id="ui-block-card-empty"
      number={4}
      type={t('admin.block.type.heading')}
      icon={BLOCK_ICONS['heading']}
      name={t('admin.ui.catalogue.blockCard.text')}
      labels={{
        edit: t('admin.block.card.edit'),
        done: t('admin.block.card.done'),
        more: t('admin.block.card.more'),
        block: t('admin.block.card.block'),
        collapse: t('admin.block.card.collapse'),
        expand: t('admin.block.card.expand'),
      }}
    >
      {#snippet rest()}
        <BlockSummary text="" empty={t('admin.block.emptySummary')} />
      {/snippet}
      <p>{t('admin.ui.catalogue.panel.body')}</p>
    </BlockCard>
    <BlockCard
      id="ui-block-card-quote"
      number={5}
      type={t('admin.block.type.quote')}
      icon={BLOCK_ICONS['quote']}
      name={t('admin.ui.catalogue.blockCard.text')}
      labels={{
        edit: t('admin.block.card.edit'),
        done: t('admin.block.card.done'),
        more: t('admin.block.card.more'),
        block: t('admin.block.card.block'),
        collapse: t('admin.block.card.collapse'),
        expand: t('admin.block.card.expand'),
      }}
    >
      {#snippet rest()}
        <BlockText
          view={{
            kind: 'quote',
            text: t('admin.ui.catalogue.blockCard.text'),
            by: t('admin.ui.catalogue.blockCard.q1'),
            variant: 'blockquote',
          }}
        />
        <BlockText
          kindLabel={t('admin.block.option.warning')}
          view={{
            kind: 'callout',
            variant: 'warning',
            title: t('admin.ui.catalogue.blockCard.text'),
            html: '',
          }}
        />
        <BlockText
          kindLabel={t('admin.block.option.youtube')}
          view={{
            kind: 'video',
            provider: 'youtube',
            title: t('admin.ui.catalogue.blockCard.text'),
            caption: '',
          }}
        />
        <BlockText
          kindLabel={t('admin.ui.catalogue.blockCard.q1')}
          view={{
            kind: 'form',
            variant: 'card',
            form: {
              list: 'news',
              fields: [
                { type: 'email', label: t('admin.ui.catalogue.blockCard.q1') },
                { type: 'consent', label: t('admin.ui.catalogue.blockCard.text') },
              ],
              submit: t('admin.ui.catalogue.blockCard.q1'),
            },
          }}
        />
        <BlockText view={{ kind: 'paywall' }} kindLabel={t('admin.block.paywall.boundary')} />
        <BlockText
          view={{
            kind: 'cta',
            variant: 'band',
            title: t('admin.ui.catalogue.blockCard.text'),
            body: '',
            actions: [{ label: t('admin.ui.catalogue.blockCard.q1') }],
          }}
        />
      {/snippet}
      <p>{t('admin.ui.catalogue.panel.body')}</p>
    </BlockCard>
  </section>

  <section aria-labelledby="ui-table">
    <h2 id="ui-table">{t('admin.ui.catalogue.table')}</h2>
    <Table
      id="ui-files"
      caption={t('admin.ui.catalogue.table.caption')}
      level
      select={{
        id: 'ui-files-all',
        name: 'all',
        value: 'yes',
        form: 'ui-row-actions-form',
        label: t('admin.content.bulk.all'),
      }}
      count={plural(t, 'admin.content.list.found', data.rows.length, { n: data.rows.length })}
      columns={[
        { key: 'name', label: t('admin.ui.catalogue.table.name'), sortable: true },
        { key: 'size', label: t('admin.media.size'), numeric: true },
        {
          key: 'changed',
          label: t('admin.ui.catalogue.table.changed'),
          sortable: true,
          time: true,
        },
      ]}
      sort={data.sort}
      sortHref={(key, dir) => `${here}?sort=${key}&dir=${dir}#ui-table`}
    >
      {#snippet tools()}
        <Button variant="link" type="button">{t('admin.content.list.display')}</Button>
      {/snippet}
      {#snippet rows()}
        {#each data.rows as row, i (row.name)}
          {@const changed = date(row.changed)}
          <tr>
            <td class="ui-table-select"
              ><RowSelect
                id="ui-files-{i}"
                name="selected"
                value={row.name}
                form="ui-row-actions-form"
                label={fill(t('admin.content.bulk.select'), { title: row.name })}
              /></td
            >
            <th scope="row"><a href="#ui-table">{row.name}</a></th>
            <td class="numeric">{size(row.size)}</td>
            <td class="time"
              ><time datetime={changed.iso} title={changed.full}>{changed.text}</time></td
            >
          </tr>
        {/each}
      {/snippet}
    </Table>
    <Pagination
      locale={data.locale}
      previous="{here}?page=1#ui-table"
      next="{here}?page=3#ui-table"
      position={fill(t('admin.usage.of'), { used: 2, max: 5 })}
    />
  </section>

  <section aria-labelledby="ui-filter-chips">
    <h2 id="ui-filter-chips">{t('admin.content.list.chips')}</h2>
    <FilterBar
      label={t('admin.content.list.filter')}
      submit={t('admin.content.list.submit')}
      clear={{ href: '#ui-filter-chips', label: t('admin.content.list.clear') }}
    >
      <Field
        id="ui-filter-q"
        name="q"
        type="search"
        size="m"
        label={t('admin.content.list.search')}
        locale={data.locale}
      />
      <Select
        id="ui-filter-status"
        name="status"
        size="m"
        value="draft"
        options={[
          { value: '', label: t('admin.content.list.status.all') },
          { value: 'draft', label: t('admin.content.list.status.draft') },
        ]}
        label={t('admin.content.state')}
        locale={data.locale}
      />
    </FilterBar>
    <FilterChips
      label={t('admin.content.list.chips')}
      items={[
        {
          label: `${t('admin.content.list.chip.status')}: ${t('admin.content.list.status.draft')}`,
          href: '#ui-filter-chips',
          remove: fill(t('admin.content.list.chip.remove'), {
            filter: `${t('admin.content.list.chip.status')}: ${t('admin.content.list.status.draft')}`,
          }),
        },
      ]}
    />
  </section>

  <section aria-labelledby="ui-row-actions">
    <h2 id="ui-row-actions">{t('admin.ui.catalogue.rowActions')}</h2>
    <!-- A form without action posts nowhere but this page: the catalogue has no actions. -->
    <form id="ui-row-actions-form"></form>
    <Table
      id="ui-row-actions-table"
      caption={t('admin.ui.catalogue.rowActions')}
      hideCaption
      level
      columns={[
        { key: 'name', label: t('admin.ui.catalogue.table.name') },
        {
          key: 'actions',
          label: t('admin.content.list.column.actions'),
          class: 'ui-row-actions-cell',
        },
      ]}
    >
      {#snippet rows()}
        <tr>
          <th scope="row" aria-labelledby="ui-row-actions-name"
            ><span id="ui-row-actions-name">Brood</span>
            <RowActions menu={t('admin.content.row.menu')} name="Brood"
              >{@render sampleRowActions()}</RowActions
            ></th
          >
          <td class="ui-row-actions-cell"><RowActions>{@render sampleRowActions()}</RowActions></td>
        </tr>
      {/snippet}
    </Table>
  </section>

  <section aria-labelledby="ui-cards">
    <h2 id="ui-cards">{t('admin.ui.catalogue.cards')}</h2>
    <CardGrid items={data.rows} key={(row) => row.name}>
      {#snippet card(row)}
        <Card title={row.name} href="#ui-cards">
          {#snippet media()}<img src={sample} alt="" width="1200" height="900" />{/snippet}
          <p class="muted">{size(row.size)} · {date(row.changed)}</p>
          {#snippet footer()}<Badge tone="success">{t('admin.media.access.public')}</Badge
            >{/snippet}
        </Card>
      {/snippet}
    </CardGrid>
    <EmptyState title={t('admin.ui.catalogue.empty.title')} level={3} icon="file-text">
      <p>{t('admin.ui.catalogue.empty.body')}</p>
      {#snippet action()}
        <Button href="{base}/content/new">{t('admin.ui.catalogue.empty.action')}</Button>
      {/snippet}
    </EmptyState>
  </section>

  <section aria-labelledby="ui-meta">
    <h2 id="ui-meta">{t('admin.ui.catalogue.meta')}</h2>
    <MetaList
      items={[
        { term: t('admin.ui.catalogue.table.name'), value: data.rows[0]?.name ?? '' },
        { term: t('admin.media.size'), value: size(data.rows[0]?.size ?? 0) },
        { term: t('admin.media.access'), value: t('admin.media.access.public') },
        {
          term: t('admin.media.usage'),
          value: plural(t, 'admin.media.usage', 1),
          href: `${base}/content`,
        },
      ]}
    />
  </section>

  <section aria-labelledby="ui-subnav">
    <h2 id="ui-subnav">{t('admin.ui.catalogue.subnav')}</h2>
    <SubNav
      label={t('admin.ui.catalogue.subnav')}
      items={[
        { href: `${here}#ui-subnav`, label: t('admin.ui.catalogue.subnav.general'), current: true },
        { href: `${here}?section=theme#ui-subnav`, label: t('admin.ui.catalogue.subnav.theme') },
        {
          href: `${here}?section=domains#ui-subnav`,
          label: t('admin.ui.catalogue.subnav.domains'),
        },
      ]}
    />
  </section>

  <section aria-labelledby="ui-outline">
    <h2 id="ui-outline">{t('admin.ui.catalogue.outline')}</h2>
    <DocumentOutline
      label={t('admin.content.outline.title')}
      count={fill(t('admin.content.outline.count'), { count: '3' })}
      open
      entries={[
        {
          href: `${here}#ui-block-card`,
          kind: t('admin.block.type.signup-form'),
          text: t('admin.ui.catalogue.blockCard.q1'),
        },
        { href: `${here}#ui-panel`, kind: t('admin.block.type.image'), text: '' },
        {
          href: `${here}#ui-table`,
          kind: t('admin.block.type.faq'),
          text: t('admin.ui.catalogue.blockCard.text'),
        },
      ]}
    />
  </section>

  <section aria-labelledby="ui-dialog">
    <h2 id="ui-dialog">{t('admin.ui.catalogue.dialog')}</h2>
    <Dialog
      id="ui-lightbox"
      title={data.rows[0]?.name ?? ''}
      trigger={t('admin.ui.catalogue.dialog.open')}
      locale={data.locale}
      wide
    >
      <img src={sample} alt="" width="1200" height="900" />
      <p>{t('admin.ui.catalogue.dialog.body')}</p>
    </Dialog>
  </section>
  <section aria-labelledby="ui-confirm">
    <h2 id="ui-confirm">{t('admin.ui.catalogue.confirm')}</h2>
    <!-- A form without action posts nowhere but this page: the catalogue has no actions. -->
    <form class="ui-card-form">
      <Card title="newsletter_sync_production">
        <Actions>
          <ConfirmAction
            label={t('admin.keys.revoke')}
            question={t('admin.keys.revokeQuestion')}
            confirm={t('admin.keys.revokeConfirm')}
            name="newsletter_sync_production"
          />
        </Actions>
      </Card>
    </form>
    <KeyReveal
      id="ui-reveal"
      title="{t('admin.keys.token.title')}: newsletter_sync_production"
      value="mycel_3q2Vh8y1Jt0WkXc5ZpQe7RrB9nLmA4sDfG6hJkLzXcV"
      locale={data.locale}
    >
      <p>{t('admin.keys.token.body')}</p>
    </KeyReveal>
    <CopyField
      id="ui-copy-field"
      label="{t('admin.domains.dns.txt')}: {t('admin.domains.dns.value')}"
      value="Xk3vQ9pL2mN7rT1wY5zA8bC4dE6fG0hJ-sU2iO3kP9q"
      locale={data.locale}
    />
  </section>
  <section aria-labelledby="ui-navigation">
    <h2 id="ui-navigation">{t('admin.ui.catalogue.navigation')}</h2>
    <nav aria-label={t('admin.ui.catalogue.navigation')}>
      <NavGroup
        id="ui-nav-content"
        label={t('admin.nav.group.content')}
        items={[
          {
            href: `${here}#ui-navigation`,
            label: t('admin.content.filter.page'),
            icon: 'file-text',
          },
          {
            href: `${base}/content?type=article`,
            label: t('admin.content.filter.article'),
            icon: 'newspaper',
          },
        ]}
      />
      <NavGroup
        id="ui-nav-manage"
        label={t('admin.nav.group.manage')}
        items={[
          {
            href: `${here}#ui-navigation`,
            label: t('admin.nav.settings'),
            icon: 'settings',
            current: true,
            children: [
              {
                href: `${here}#ui-navigation`,
                label: t('admin.ui.pattern.settings.general'),
                current: true,
              },
              { href: `${base}/site`, label: t('admin.ui.pattern.settings.contact') },
            ],
          },
          { href: `${base}/connections`, label: t('admin.nav.connections'), icon: 'plug' },
          { href: `${base}/assist`, label: t('admin.nav.assist'), icon: 'sparkles' },
        ]}
      />
      <NavGroup
        id="ui-nav-closed"
        items={[
          {
            href: `${base}/beheer`,
            label: t('admin.nav.manage'),
            icon: 'shield',
            children: [{ href: `${base}/leden`, label: t('admin.nav.members') }],
          },
        ]}
      />
    </nav>
  </section>

  <section aria-labelledby="ui-tabs">
    <h2 id="ui-tabs">{t('admin.ui.catalogue.tabs')}</h2>
    <p>{t('admin.ui.catalogue.tabs.intro')}</p>
    {#snippet tabContent()}<p>{t('admin.ui.catalogue.form.titleHint')}</p>{/snippet}
    {#snippet tabFindability()}<p>{t('admin.ui.catalogue.form.noindexHint')}</p>{/snippet}
    {#snippet tabSettings()}<p>{t('admin.ui.catalogue.panel.body')}</p>{/snippet}
    <Tabs
      id="ui-tabs-sample"
      label={t('admin.ui.catalogue.tabs')}
      level={3}
      tabs={[
        { id: 'content', label: t('admin.ui.catalogue.tabs.content'), content: tabContent },
        {
          id: 'findability',
          label: t('admin.ui.catalogue.tabs.findability'),
          content: tabFindability,
        },
        { id: 'settings', label: t('admin.ui.catalogue.tabs.settings'), content: tabSettings },
      ]}
    />
  </section>

  <section aria-labelledby="ui-item-bar">
    <h2 id="ui-item-bar">{t('admin.ui.catalogue.itemBar')}</h2>
    <p>{t('admin.ui.catalogue.itemBar.intro')}</p>
    <ItemBar
      compact
      breadcrumbLabel={t('admin.ui.catalogue.itemBar')}
      locale={data.locale}
      back={{ href: '#ui-item-bar', label: t('admin.content.filter.page') }}
      title={fill(t('admin.content.edit.title'), { type: t('admin.content.type.page') })}
      state={t('admin.content.state.changed')}
      tone="warning"
      level={3}
    >
      {#snippet locales()}
        <LocaleSwitch
          label={t('admin.locale.switch')}
          locale={data.locale}
          locales={[
            { locale: 'nl', state: 'ok', current: true },
            { locale: 'en', state: 'behind', current: false },
            { locale: 'de', state: 'missing', current: false },
          ]}
        />
      {/snippet}
      {#snippet actions()}
        <Button variant="secondary" type="button">{t('admin.content.edit.previewShort')}</Button>
        <SiteLink href="/{data.tenant.slug}" locale={data.locale} />
        <Button variant="secondary" type="button">{t('admin.content.edit.save')}</Button>
        <PublicationButton
          panel="catalogue-publication"
          locale={data.locale}
          state={{ live: true, changes: true, pin: null }}
        />
      {/snippet}
    </ItemBar>
    <p id="new-tab" class="ui-visually-hidden">{t('admin.content.edit.newTab')}</p>
    <Actions>
      {#each publicationStates as state, i (i)}
        <PublicationButton panel="catalogue-publication" locale={data.locale} {state} />
      {/each}
    </Actions>
    <PublicationDrawer
      id="catalogue-publication"
      title={t('admin.content.publication.title')}
      locale={data.locale}
    >
      <StatusCard
        id="catalogue-publication-state"
        title="Nederlands"
        variant="panel"
        state={t('admin.content.state.changed')}
        level={3}
      >
        {#snippet actions()}
          <PublicationActions
            locale={data.locale}
            state={{ ...draft, live: true, changes: true, locale: 'nl', review: null }}
            member={{ canWrite: true, canPublish: true }}
            action={(name) => `?/${name}`}
          />
        {/snippet}
      </StatusCard>
    </PublicationDrawer>
  </section>

  <section aria-labelledby="ui-block-picker">
    <h2 id="ui-block-picker">{t('admin.ui.catalogue.blockInserter')}</h2>
    <p>{t('admin.ui.catalogue.blockInserter.intro')}</p>
    <form method="get" action={here}>
      <BlockInserter
        id="catalogue"
        place="end"
        label={t('admin.block.insert.end')}
        locale={data.locale}
        action={here}
        options={INSERTABLE_BLOCK_TYPES.map((type) => ({
          value: type,
          label: t(`admin.block.type.${type}` as const),
          icon: BLOCK_ICONS[type],
        }))}
        patterns={[{ value: 'pattern:example', label: t('admin.ui.catalogue.patternExample') }]}
      />
      <!-- Open with its refusal, so the gate measures the name, both runs and the button. -->
      <SavePattern
        blocks={INSERTABLE_BLOCK_TYPES.slice(0, 3).map((type, i) => ({
          id: `example-${i}`,
          type,
          naming: { name: i === 1 ? t('admin.ui.catalogue.patternExample') : '' },
        }))}
        locale={data.locale}
        action={() => here}
        failed="admin.pattern.save.nameRequired"
      />
    </form>
  </section>

  <section aria-labelledby="ui-writing-sheet">
    <h2 id="ui-writing-sheet">{t('admin.ui.catalogue.writingSheet')}</h2>
    <p>{t('admin.ui.catalogue.writingSheet.intro')}</p>
    <WritingSheet>
      {#snippet toolbar()}
        <FormatBar formatting={sampleFormatting} locale={data.locale} />
      {/snippet}
      <p>{t('admin.ui.catalogue.form.titleHint')}</p>
      <BlockImage
        src={sample}
        width={320}
        height={240}
        caption={t('admin.ui.catalogue.form.titleHint')}
        credit={null}
        missing={t('admin.block.image.altMissing')}
        replace={{ href: '#ui-writing-sheet', label: t('admin.block.image.replace') }}
        previewLabel={t('admin.block.image.preview')}
        alt={{
          text: t('admin.ui.catalogue.form.titleHint'),
          decorative: false,
          from: 'catalogue.alt',
          decorativeFrom: 'catalogue.decorative',
          label: t('admin.block.field.alt'),
          decorativeLabel: t('admin.block.image.decorative'),
          missingLabel: t('admin.block.image.altMissing'),
        }}
      />
    </WritingSheet>
  </section>

  <section aria-labelledby="ui-status-card">
    <h2 id="ui-status-card">{t('admin.ui.catalogue.statusCard')}</h2>
    <p>{t('admin.ui.catalogue.statusCard.intro')}</p>
    <StatusCard
      id="ui-status-card-sample"
      level={3}
      title={t('admin.content.edit.side')}
      state={t('admin.content.state.changed')}
      tone="warning"
    >
      {#snippet actions()}
        <Button type="button">{t('admin.content.action.publishChanges')}</Button>
        <Button variant="secondary" type="button">{t('admin.content.action.unpublish')}</Button>
      {/snippet}
      {#snippet more()}
        <details class="ui-fold">
          <summary>{t('admin.content.action.scheduleFold')}</summary>
          <p>{t('admin.content.publication.zone')} Europe/Amsterdam</p>
        </details>
      {/snippet}
    </StatusCard>
  </section>

  <section aria-labelledby="ui-widgets">
    <h2 id="ui-widgets">{t('admin.ui.catalogue.widgets')}</h2>
    <div class="ui-dashboard">
      <DashboardWidget
        id="ui-widget-waiting"
        level={3}
        title={t('admin.dashboard.waiting')}
        locale={data.locale}
      />
      <DashboardWidget
        id="ui-widget-usage"
        level={3}
        title={t('admin.dashboard.usage')}
        locale={data.locale}
      >
        <MetaList
          items={[
            { term: t('admin.ui.catalogue.table.name'), value: 'campaign-poster.jpg' },
            {
              term: t('admin.ui.catalogue.table.changed'),
              value: date('2026-10-28T09:00:00Z').text,
            },
          ]}
        />
      </DashboardWidget>
    </div>
  </section>
</main>
