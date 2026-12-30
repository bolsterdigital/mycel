<!-- The dashboard in the catalogue: a widget that is empty, one with facts, and the first steps, the
     one that takes a row to itself, with a step that is done and the hoster's page about each. A
     file of its own because the page is at its size limit. -->
<script lang="ts">
  import { FirstStep } from '@mycel/core';
  import FirstSteps from '#lib/admin/dashboard/FirstSteps.svelte';
  import { DashboardWidget, MetaList } from '#lib/admin/ui/index.js';
  import { ui } from '../../../../../i18n/index.js';

  let { changed, locale }: { changed: string; locale: string } = $props();

  const t = $derived(ui(locale));
  const steps = FirstStep.options.map((step) => ({
    step,
    done: step === 'view',
    href: '#ui-widgets',
    manual: '#ui-widgets',
  }));
</script>

<section aria-labelledby="ui-widgets">
  <h2 id="ui-widgets">{t('admin.ui.catalogue.widgets')}</h2>
  <div class="ui-dashboard">
    <FirstSteps id="ui-widget-steps" level={3} {steps} {locale} />
    <DashboardWidget
      id="ui-widget-waiting"
      level={3}
      title={t('admin.dashboard.waiting')}
      {locale}
    />
    <DashboardWidget id="ui-widget-usage" level={3} title={t('admin.dashboard.usage')} {locale}>
      <MetaList
        items={[
          { term: t('admin.ui.catalogue.table.name'), value: 'campaign-poster.jpg' },
          { term: t('admin.ui.catalogue.table.changed'), value: changed },
        ]}
      />
    </DashboardWidget>
  </div>
</section>
