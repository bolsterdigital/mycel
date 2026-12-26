<!-- The result of one campaign: the count now against its goal, then how it came about in
     a period chosen by links. Total and period are two sections because they are two questions
     (ADR 044 rule 1): people without a date are in the first and never in the second, and the page
     says so. The one group of controls is the period switch, which wraps whole links. Works
     without JavaScript. -->
<script lang="ts">
  import { MetaList, PageHeader, Section, ViewSwitch } from '#lib/admin/ui/index.js';
  import CampaignArrivals from '#lib/admin/campaigns/CampaignArrivals.svelte';
  import CampaignCourse from '#lib/admin/campaigns/CampaignCourse.svelte';
  import { RESULT_PERIODS } from '#lib/admin/campaigns/result-periods.js';
  import { countFigures } from '#lib/campaign-count.js';
  import { fill, ui } from '../../../../../../../i18n/index.js';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
  const t = $derived(ui(data.locale));
  const base = $derived(`/admin/${data.tenant.slug}`);
  const title = $derived(t('admin.campaign.result.title'));
  const result = $derived(data.result);
  const campaign = $derived(data.landing ?? t(`admin.campaign.kind.${result.kind}`));
  const target = $derived(result.goal?.target ?? null);
  const figures = $derived(countFigures(result, target, data.locale));
  const share = $derived(
    result.goalPercent === null
      ? null
      : new Intl.NumberFormat(data.locale, { style: 'percent' }).format(result.goalPercent / 100)
  );
  const shown = $derived(
    result.goal?.milestones.length
      ? countFigures(result, result.shownTarget, data.locale).target
      : null
  );
  const facts = $derived([
    { term: t('admin.campaign.column.state'), value: t(`admin.campaign.phase.${result.phase}`) },
    ...(result.raised
      ? [
          {
            term: t('admin.campaign.result.gifts'),
            value: result.participants.toLocaleString(data.locale),
          },
        ]
      : []),
    ...(shown ? [{ term: t('admin.campaign.column.shownTarget'), value: shown }] : []),
  ]);
  const periods = $derived([
    { href: '?', label: t('admin.campaign.result.period.all'), current: data.period === null },
    ...RESULT_PERIODS.map((days) => ({
      href: `?period=${days}`,
      label: t(`admin.campaign.result.period.${days}`),
      current: data.period === days,
    })),
  ]);
</script>

<svelte:head><title>{title} · {campaign} · {data.tenant.name}</title></svelte:head>

<main class="page admin ui-overview">
  <PageHeader
    {title}
    locale={data.locale}
    breadcrumb={[
      { label: t('admin.campaign.title'), href: `${base}/campaigns` },
      { label: campaign, href: `${base}/content/${result.landingItemId}#campaign` },
      { label: title },
    ]}
    description={campaign}
  />

  <Section id="result-total" title={t('admin.campaign.result.total')} locale={data.locale}>
    <div class="card total">
      <p class="figure" id="result-count">
        <strong>{figures.count}</strong>
        <span>{t(`block.campaign.unit.${result.kind}`)}</span>
      </p>
      {#if target !== null}
        <progress
          max={target}
          value={Math.min(figures.value, target)}
          aria-labelledby="result-count result-goal">{share}</progress
        >
        <p id="result-goal">
          {fill(t('admin.campaign.result.ofGoal'), {
            share: share ?? '',
            target: figures.target ?? '',
          })}
        </p>
      {:else}
        <p class="muted">{t('admin.campaign.result.noGoal')}</p>
      {/if}
      <MetaList items={facts} />
      {#if data.showParticipants}
        <p>
          <a href="{base}/campaigns/{result.campaignId}/participants"
            >{t('admin.campaign.participants.link')}</a
          >
        </p>
      {/if}
    </div>
  </Section>

  <Section
    id="result-course"
    title={t('admin.campaign.result.course')}
    intro={result.course && result.raised ? t('admin.campaign.result.course.money') : undefined}
    locale={data.locale}
  >
    {#if result.course}
      <ViewSwitch label={t('admin.campaign.result.period')} items={periods} />
      <CampaignCourse course={result.course} locale={data.locale} />
    {:else}
      <p>
        {t(
          result.kind === 'fundraiser'
            ? 'admin.campaign.result.course.needsDonations'
            : 'admin.campaign.result.course.needsSupporters'
        )}
      </p>
    {/if}
  </Section>

  {#if data.arrivals}
    <Section
      id="result-arrivals"
      title={t('admin.campaign.arrival.title')}
      intro={t('admin.campaign.arrival.intro')}
      locale={data.locale}
    >
      <CampaignArrivals
        arrivals={data.arrivals}
        gifts={result.kind === 'fundraiser'}
        locale={data.locale}
      />
    </Section>
  {/if}
</main>

<style>
  .total {
    display: grid;
    gap: var(--space-1);
    padding: var(--space-2);
  }
  .total > p {
    margin: 0;
  }
  .figure {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0 var(--space-1);
  }
  .figure strong {
    font-size: var(--step-3);
    line-height: 1.1;
  }
  .muted,
  .figure span {
    color: var(--color-muted-fg);
  }
  progress {
    appearance: none;
    width: 100%;
    height: 0.75rem;
    overflow: hidden;
    background: var(--color-body-bg);
    border: var(--border-width) solid var(--color-control-border);
    border-radius: var(--radius-lg);
  }
  progress::-webkit-progress-bar {
    background: var(--color-body-bg);
  }
  progress::-webkit-progress-value {
    background: var(--color-primary-bg);
  }
  progress::-moz-progress-bar {
    background: var(--color-primary-bg);
  }
  @media (forced-colors: active) {
    progress {
      appearance: auto;
    }
  }
</style>
