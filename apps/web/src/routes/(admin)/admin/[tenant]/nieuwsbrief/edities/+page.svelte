<!-- Each edition is one row link to its overview; views and new editions work without JS. -->
<script lang="ts">
  import { Button, OverviewPage, RowAction, Select, Notice } from '#lib/admin/ui/index.js';
  import { formatMoment, formatWhen } from '#lib/admin/format.js';
  import { fill, plural, ui } from '../../../../../../i18n/index.js';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
  const t = $derived(ui(data.locale));
  const base = $derived(`/admin/${data.tenant.slug}`);
  const now = new Date();
  const dates = $derived({
    locale: data.locale,
    zone: data.timeZone,
    now,
    relative: data.dateFormat !== 'absolute',
  });
  const views = $derived(
    (['all', 'draft', 'scheduled', 'sent'] as const).map((view) => ({
      href: view === 'all' ? '?' : `?view=${view}`,
      label: t(`admin.newsletter.editions.view.${view}`),
      current: data.view === view,
    }))
  );
  const facts = (e: (typeof data.editions)[number]) =>
    e.sent
      ? plural(
          t,
          e.sent.delivering
            ? 'admin.newsletter.editions.delivering'
            : 'admin.newsletter.editions.sent',
          e.sent.recipients,
          // "Since" wants a moment: "since 20 minutes ago" is no sentence.
          { when: (e.sent.delivering ? formatMoment : formatWhen)(e.sent.at, dates).text }
        )
      : e.schedule && !e.schedule.failure
        ? fill(t('admin.newsletter.schedule.planned'), {
            at: formatMoment(e.schedule.at, { ...dates, zone: data.scheduleZone }).text,
            zone: data.scheduleZone,
          })
        : e.schedule?.failure
          ? t(`admin.newsletter.schedule.failure.${e.schedule.failure}`)
          : e.status === 'published'
            ? t('admin.newsletter.editions.publishedNotSent')
            : fill(t('admin.newsletter.editions.draft'), {
                when: formatWhen(e.updatedAt, dates).text,
              });
</script>

<svelte:head><title>{t('admin.newsletter.nav.editions')} · {data.tenant.name}</title></svelte:head>
<OverviewPage
  title={t('admin.newsletter.nav.editions')}
  locale={data.locale}
  description={t('admin.newsletter.editions.intro')}
  views={{ label: t('admin.newsletter.editions.views'), items: views }}
  listTitle={t('admin.newsletter.nav.editions')}
  empty={data.editions.length
    ? undefined
    : {
        title: t(
          data.view === 'all'
            ? 'admin.newsletter.editions.empty'
            : 'admin.newsletter.editions.emptyView'
        ),
        body: data.view === 'all' ? t('admin.newsletter.editions.emptyBody') : undefined,
      }}
  paging={data.paging}
>
  {#snippet actions()}{#if data.canWrite}<form method="POST" action="?/create" class="new-edition">
        {#if data.previous}<Select
            id="edition-source"
            name="source"
            label={t('admin.newsletter.overview.source')}
            locale={data.locale}
            options={[
              {
                value: data.previous.id,
                label: fill(t('admin.newsletter.overview.previous'), {
                  title: data.previous.title,
                }),
              },
              { value: '', label: t('admin.newsletter.overview.empty') },
            ]}
            value={data.previous.id}
          />{/if}
        {#if data.lists.length > 1}<Select
            id="new-edition-list"
            name="list"
            label={t('admin.email.field.list')}
            locale={data.locale}
            value=""
            options={[
              { value: '', label: t('admin.newsletter.overview.chooseList') },
              ...data.lists.map((l) => ({ value: l.id, label: l.label })),
            ]}
          />{/if}
        <Button>{t('admin.newsletter.editions.new')}</Button>
      </form>{/if}{/snippet}
  {#if form?.error}<Notice tone="error"><p>{t(form.error)}</p></Notice>{/if}
  <ul class="newsletter-editions">
    {#each data.editions as edition (edition.id)}
      <li>
        <RowAction href="{base}/nieuwsbrief/edities/{edition.id}" title={edition.title}
          >{facts(edition)}</RowAction
        >
      </li>
    {/each}
  </ul>
</OverviewPage>

<style>
  .new-edition {
    display: grid;
    gap: 0.5rem;
    min-inline-size: 0;
  }
  .newsletter-editions {
    list-style: none;
    margin: 0;
    padding: 0;
    max-inline-size: 48rem;
  }
  .newsletter-editions > li + li {
    border-block-start: var(--control-border-width) solid var(--color-border);
  }
</style>
