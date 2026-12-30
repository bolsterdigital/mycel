<!-- The first steps on a site that came filled (docs/reference/starter.md § First steps), above the
     widgets of the dashboard until each is done or this member puts them away. A step is one roomy
     link to the screen it is done on, with its mark before the title and the same in words for a
     screen reader. Nothing here can be ticked: the site itself says what is done. It opens in this
     tab, also the site itself, so that the way back loads the dashboard again and shows the tick.
     The hoster's manual is a link of its own beside the row, underlined and in a new tab, and takes
     a line of its own where the two do not fit.
     Rejected: buttons in the row (six filled buttons ask for attention at once, and a row that
     opens needs none) and a progress bar beside the count (it says the same a second time). -->
<script lang="ts">
  import type { DashboardStep } from '#lib/server/admin/dashboard/first-steps.js';
  import { Button, DashboardWidget, Icon, RowAction } from '#lib/admin/ui/index.js';
  import { fill, ui } from '../../../i18n/index.js';

  let {
    id = 'dash-first-steps',
    steps,
    locale,
    level = 2,
  }: {
    id?: string;
    steps: readonly DashboardStep[];
    locale: string;
    level?: 2 | 3;
  } = $props();

  const t = $derived(ui(locale));
  const count = $derived(
    fill(t('admin.dashboard.steps.progress'), {
      done: steps.filter(({ done }) => done).length,
      total: steps.length,
    })
  );
</script>

<DashboardWidget {id} {level} title={t('admin.dashboard.steps.title')} {count} {locale} wide>
  <p class="intro">{t('admin.dashboard.steps.intro')}</p>
  <ol>
    {#each steps as { step, done, href, manual } (step)}
      {@const title = t(`admin.dashboard.steps.${step}` as const)}
      <li>
        <div class="row">
          <RowAction {href} {title}>
            {#snippet lead()}
              <span class={['mark', done && 'done']}
                ><Icon name={done ? 'circle-check' : 'circle'} /></span
              >
            {/snippet}
            <span class="ui-visually-hidden"
              >{t(done ? 'admin.dashboard.steps.done' : 'admin.dashboard.steps.open')}.</span
            >
            {t(`admin.dashboard.steps.${step}.help` as const)}
          </RowAction>
        </div>
        {#if manual}
          <Button
            variant="link"
            href={manual}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="{t('admin.dashboard.steps.manual')}: {title}"
            aria-describedby="new-tab">{t('admin.dashboard.steps.manual')}</Button
          >
        {/if}
      </li>
    {/each}
  </ol>
  <form method="post" action="?/hideSteps">
    <Button variant="quiet">{t('admin.dashboard.steps.hide')}</Button>
  </form>
</DashboardWidget>

<style>
  .intro {
    margin: 0;
  }
  ol {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 24rem), 1fr));
    gap: 0 var(--space-3);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    column-gap: var(--space-1);
    border-block-end: var(--border-width) solid var(--color-border);
  }
  /* The marks stand in line with the heading; what lights up under a pointer is a little wider. */
  .row {
    --row-block: var(--space-1);
    --row-inline: var(--space-0);
    flex: 1 1 14rem;
    min-inline-size: 0;
    margin-inline-start: calc(-1 * var(--space-0));
  }
  /* Beside the row or under it, always at the end. */
  .row + :global(.ui-button) {
    margin-inline-start: auto;
  }
  /* The open ring says something, so it has the colour that stays above 3:1 (WCAG 1.4.11). */
  .mark {
    display: flex;
    color: var(--color-control-border);
  }
  .mark.done {
    color: var(--status-success-fg);
  }
</style>
