<!-- Facts in a card in the catalogue: the pairs of a MetaList, Rows with a row of each kind, and
     the line that leads to what waits. A file of its own because the page is at its size limit. -->
<script lang="ts">
  import { ActionLine, Fold, MetaList, Row, Rows } from '#lib/admin/ui/index.js';
  import { plural, ui } from '../../../../../i18n/index.js';

  let {
    rows,
    base,
    locale,
    size,
    date,
  }: {
    rows: readonly { name: string; size: number; changed: string }[];
    /** `/admin/<tenant>`. */
    base: string;
    locale: string;
    size: (bytes: number) => string;
    date: (iso: string) => { text: string };
  } = $props();

  const t = $derived(ui(locale));
</script>

<section aria-labelledby="ui-meta">
  <h2 id="ui-meta">{t('admin.ui.catalogue.meta')}</h2>
  <MetaList
    items={[
      { term: t('admin.ui.catalogue.table.name'), value: rows[0]?.name ?? '' },
      { term: t('admin.media.size'), value: size(rows[0]?.size ?? 0) },
      { term: t('admin.media.access'), value: t('admin.media.access.public') },
      {
        term: t('admin.media.usage'),
        value: plural(t, 'admin.media.usage', 1),
        href: `${base}/content`,
      },
    ]}
  />
  <!-- One outline deep: in a fold the card falls away. -->
  <Fold label={t('admin.export.details')}>
    <MetaList items={[{ term: t('admin.media.size'), value: size(rows[0]?.size ?? 0) }]} />
  </Fold>
</section>

<section aria-labelledby="ui-rows">
  <h2 id="ui-rows">{t('admin.ui.catalogue.rows')}</h2>
  <Rows>
    {#each rows as row (row.name)}
      <Row>
        {row.name}
        {#snippet state()}{size(row.size)}{/snippet}
        {#snippet time()}{date(row.changed).text}{/snippet}
      </Row>
    {/each}
    <Row block>
      <h3>{t('admin.ui.catalogue.empty.title')}</h3>
      <MetaList
        items={[
          { term: t('admin.media.size'), value: size(rows[0]?.size ?? 0) },
          { term: t('admin.media.access'), value: t('admin.media.access.public') },
        ]}
      />
    </Row>
  </Rows>
</section>

<section aria-labelledby="ui-action-line">
  <h2 id="ui-action-line">{t('admin.ui.catalogue.actionLine')}</h2>
  <ActionLine href="{base}/content/examples" action={t('admin.content.examples.title')}
    >{t('admin.content.examples.left').replace(
      '{count}',
      plural(t, 'admin.content.examples.count', 4)
    )}</ActionLine
  >
</section>
