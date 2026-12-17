<!-- Lists: each list is a row link to its subscribers, with the chevron and the counts
     in words; under it, in running text, links to its welcome mail and signup forms, which are
     still screens of the site admin. Those links are underlined, the row link is not (skill
     ui-action-layout): the row is recognisable by its place, border and chevron. -->
<script lang="ts">
  import { OverviewPage, RowAction } from '#lib/admin/ui/index.js';
  import { fill, plural, ui } from '../../../../../../i18n/index.js';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
  const t = $derived(ui(data.locale));
  const base = $derived(`/admin/${data.tenant.slug}`);
</script>

<svelte:head><title>{t('admin.newsletter.nav.lists')} · {data.tenant.name}</title></svelte:head>
<OverviewPage
  title={t('admin.newsletter.nav.lists')}
  locale={data.locale}
  description={t('admin.newsletter.lists.intro')}
  listTitle={t('admin.newsletter.nav.lists')}
  empty={data.lists.length ? undefined : { title: t('admin.welcome.empty') }}
>
  <ul class="newsletter-lists">
    {#each data.lists as list (list.id)}
      <li>
        <RowAction
          href="{base}/nieuwsbrief/abonnees?{new URLSearchParams({ list: list.id })}"
          title={list.label}
          >{plural(t, 'admin.newsletter.lists.confirmed', list.confirmed)}{list.pending
            ? ` · ${plural(t, 'admin.newsletter.lists.pending', list.pending)}`
            : ''}</RowAction
        >
        <p class="newsletter-list-links">
          <a href="{base}/welcome-mails/{encodeURIComponent(list.id)}"
            >{t(`admin.newsletter.lists.welcome.${list.welcome}`)}</a
          >{#each list.forms as form (form.id)}{' · '}<a href="{base}/forms/{form.id}"
              >{fill(t('admin.newsletter.lists.form'), { name: form.name })}</a
            >{/each}
        </p>
      </li>
    {/each}
  </ul>
</OverviewPage>

<style>
  .newsletter-lists {
    list-style: none;
    margin: 0;
    padding: 0;
    max-inline-size: 48rem;
  }
  .newsletter-lists > li + li {
    border-block-start: var(--control-border-width) solid var(--color-border);
  }
  .newsletter-list-links {
    margin: 0 0 var(--space-2);
    padding-inline: min(var(--space-2), 2vw);
    color: var(--color-muted-fg);
    overflow-wrap: break-word;
  }
</style>
