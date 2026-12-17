<!-- Editions, the newsletter's start screen (ADR 042 rule 4): one row link per
     edition with a chevron, its title and what happened to it, newest first. The views are links
     (Alle / Concepten / Gepubliceerd), so the page works without JavaScript; paging too. A row
     opens the article editor until the edition overview exists. "New edition" is the
     one action in the header: a form posting to the content list's create action. -->
<script lang="ts">
  import { Button, OverviewPage, RowAction } from '#lib/admin/ui/index.js';
  import { formatWhen } from '#lib/admin/format.js';
  import { fill, plural, ui } from '../../../../../../i18n/index.js';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
  const t = $derived(ui(data.locale));
  const base = $derived(`/admin/${data.tenant.slug}`);
  const now = new Date();
  const when = (iso: string) =>
    formatWhen(iso, {
      locale: data.locale,
      zone: data.timeZone,
      now,
      relative: data.dateFormat !== 'absolute',
    }).text;
  const views = $derived(
    (['all', 'draft', 'published'] as const).map((view) => ({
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
          { when: when(e.sent.at) }
        )
      : e.status === 'published'
        ? t('admin.newsletter.editions.publishedNotSent')
        : fill(t('admin.newsletter.editions.draft'), { when: when(e.updatedAt) });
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
  {#snippet actions()}{#if data.canWrite}<form method="POST" action="{base}/content?/create">
        <input type="hidden" name="type" value="article" /><input
          type="hidden"
          name="profile"
          value="edition"
        /><Button>{t('admin.newsletter.editions.new')}</Button>
      </form>{/if}{/snippet}
  <ul class="newsletter-editions">
    {#each data.editions as edition (edition.id)}
      <li>
        <RowAction href="{base}/content/{edition.id}" title={edition.title}
          >{facts(edition)}</RowAction
        >
      </li>
    {/each}
  </ul>
</OverviewPage>

<style>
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
