<!-- The visits of a site (ADR 044 rules 9 and 10): per day, per page and, where the site keeps
     how a visitor arrived, per class. The numbers are an estimate by an outside counter and the
     screen says so under its title. Without an answer it says "not available" with the reason
     and shows no table: not knowing is never zero. There is no total: somebody who came on two
     days counts on both, so the days do not add up to a number of people.
     `data-visits-brief` holds today and yesterday in one sentence, or why there is no answer; the
     dashboard's widget reads it from this page (`static/_admin/visits-brief.js`).
     Rejected: a chart (the table answers "how many on which day" for a keyboard, a screen reader
     and a phone alike, and a chart beside it would be a second thing to keep right). -->
<script lang="ts">
  import {
    FilterBar,
    PageHeader,
    Section,
    Select,
    StatusLine,
    Table,
  } from '#lib/admin/ui/index.js';
  import { fill, plural, ui } from '../../../../../i18n/index.js';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
  const t = $derived(ui(data.locale));
  const base = $derived(`/admin/${data.tenant.slug}`);
  const visits = $derived(data.visits);

  const number = $derived(new Intl.NumberFormat(data.locale));
  const people = (n: number) => plural(t, 'admin.visits.count', n, { n: number.format(n) });
  /** A day as a person says it; the year only when the period has two. */
  const dayLabel = $derived.by(() => {
    const format = new Intl.DateTimeFormat(data.locale, {
      weekday: 'short',
      day: 'numeric',
      month: 'long',
      ...(visits.from.slice(0, 4) === visits.to.slice(0, 4) ? {} : { year: 'numeric' as const }),
      timeZone: 'UTC',
    });
    return (day: string) => format.format(new Date(`${day}T12:00:00Z`));
  });
  /** Newest first: the question is mostly about today and yesterday. */
  const days = $derived(visits.available ? [...visits.days].reverse() : []);
  const unavailable = $derived(
    visits.available ? null : t(`admin.visits.unavailable.${visits.reason}` as const)
  );
  const brief = $derived(
    unavailable ??
      fill(t('admin.visits.brief'), {
        today: people(days[0]?.visitors ?? 0),
        yesterday: people(days[1]?.visitors ?? 0),
      })
  );
  const CLASS = {
    edition: 'admin.campaign.arrival.edition',
    search: 'admin.campaign.arrival.search',
    social: 'admin.campaign.arrival.social',
    website: 'admin.campaign.arrival.website',
    tagged: 'admin.campaign.arrival.tagged',
    direct: 'admin.visits.classes.direct',
    none: 'admin.visits.classes.none',
  } as const;
</script>

<svelte:head>
  <title>{t('admin.dashboard.visits')} · {data.tenant.name}</title>
</svelte:head>

<main class="page admin">
  <PageHeader
    title={t('admin.dashboard.visits')}
    locale={data.locale}
    breadcrumb={[{ label: data.tenant.name, href: base }, { label: t('admin.dashboard.visits') }]}
    description={t('admin.visits.estimate')}
  />

  <FilterBar label={t('admin.visits.period.label')} submit={t('admin.visits.period.show')}>
    <Select
      id="visits-days"
      name="days"
      size="m"
      value={String(data.days)}
      options={data.periods.map((n) => ({
        value: String(n),
        label: fill(t('admin.visits.period.days'), { n }),
      }))}
      label={t('admin.visits.period')}
      locale={data.locale}
    />
  </FilterBar>

  <div class="visits" data-visits-brief={brief}>
    {#if !visits.available}
      <StatusLine tone="unknown" text={unavailable ?? ''} />
    {:else}
      <Section
        id="visits-days-section"
        title={t('admin.visits.days.title')}
        intro={t('admin.visits.days.intro')}
        locale={data.locale}
      >
        <Table
          id="visits-days-table"
          caption={t('admin.visits.days.title')}
          hideCaption
          columns={[
            { key: 'day', label: t('admin.visits.col.day') },
            { key: 'visitors', label: t('admin.visits.col.visitors'), numeric: true },
          ]}
        >
          {#snippet rows()}
            {#each days as d (d.day)}
              <tr>
                <td><time datetime={d.day}>{dayLabel(d.day)}</time></td>
                <td class="numeric">{number.format(d.visitors)}</td>
              </tr>
            {/each}
          {/snippet}
        </Table>
      </Section>

      <Section
        id="visits-pages-section"
        title={t('admin.visits.pages.title')}
        intro={t('admin.visits.pages.intro')}
        locale={data.locale}
      >
        {#if visits.pages.length === 0}
          <StatusLine tone="none" text={t('admin.visits.pages.none')} />
        {:else}
          <Table
            id="visits-pages-table"
            caption={t('admin.visits.pages.title')}
            hideCaption
            columns={[
              { key: 'page', label: t('admin.visits.col.page') },
              { key: 'visitors', label: t('admin.visits.col.visitors'), numeric: true },
            ]}
          >
            {#snippet rows()}
              {#each visits.pages as p (p.path)}
                <tr>
                  <td class="path">{p.path}</td>
                  <td class="numeric">{number.format(p.visitors)}</td>
                </tr>
              {/each}
            {/snippet}
          </Table>
        {/if}
      </Section>

      {#if data.arrivals}
        <Section
          id="visits-classes-section"
          title={t('admin.visits.classes.title')}
          intro={t('admin.visits.classes.intro')}
          locale={data.locale}
        >
          <Table
            id="visits-classes-table"
            caption={t('admin.visits.classes.title')}
            hideCaption
            columns={[
              { key: 'class', label: t('admin.visits.classes.title') },
              { key: 'visitors', label: t('admin.visits.col.visitors'), numeric: true },
            ]}
          >
            {#snippet rows()}
              {#each visits.classes as c (c.class)}
                <tr>
                  <td>{t(CLASS[c.class])}</td>
                  <td class="numeric">{number.format(c.visitors)}</td>
                </tr>
              {/each}
            {/snippet}
          </Table>
        </Section>
      {/if}
    {/if}
  </div>
</main>

<style>
  .visits {
    display: grid;
    gap: var(--space-4);
    margin-top: var(--space-3);
  }
  /* An address is one long word: it breaks anywhere before it widens the page. */
  .path {
    font-family: var(--font-mono);
    overflow-wrap: anywhere;
  }
</style>
