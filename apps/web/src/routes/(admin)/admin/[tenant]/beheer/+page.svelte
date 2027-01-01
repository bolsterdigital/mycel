<!-- Manage (#114): the screens about who and what runs the site, each with one sentence on what
     you do there, so the page works without the menu. The screens and the groups they stand in come
     from the same data file as the menu (src/lib/admin/nav.ts), and the page shows only what the
     member may open. -->
<script lang="ts">
  import { page } from '$app/state';
  import { Card, CardGrid, PageHeader, Section } from '#lib/admin/ui/index.js';
  import { navEntries } from '#lib/admin/nav.js';
  import { ui } from '../../../../../i18n/index.js';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
  const t = $derived(ui(data.locale));
  const base = $derived(`/admin/${data.tenant.slug}`);
  const groups = $derived(
    navEntries({
      base,
      pathname: page.url.pathname,
      search: '',
      capabilities: data.capabilities,
      t,
    }).find((e) => e.id === 'manage')?.groups ?? []
  );
</script>

<svelte:head>
  <title>{t('admin.manage.title')} · {data.tenant.name}</title>
</svelte:head>

<main class="page admin">
  <PageHeader
    title={t('admin.manage.title')}
    locale={data.locale}
    description={t('admin.manage.lead')}
  />
  {#each groups as { label, links }, at (label)}
    <Section id="manage-{at}" title={label ?? t('admin.manage.title')} locale={data.locale}>
      <CardGrid items={links} key={(s) => s.href}>
        {#snippet card(screen)}
          <Card title={screen.label} href={screen.href}><p>{screen.hint}</p></Card>
        {/snippet}
      </CardGrid>
    </Section>
  {/each}
</main>
