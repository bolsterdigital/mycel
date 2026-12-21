<!-- Lists: each list is a row link to its subscribers, with the chevron and the counts
     in words; the welcome-mail and signup-form links use shared text actions so their targets
     remain whole and separate when a list label or form name wraps. The row is recognisable
     by its place, border and chevron. -->
<script lang="ts">
  import { Actions, Button, OverviewPage, RowAction } from '#lib/admin/ui/index.js';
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
        <Actions>
          <Button variant="link" href="{base}/welcome-mails/{encodeURIComponent(list.id)}"
            >{t(`admin.newsletter.lists.welcome.${list.welcome}`)}</Button
          >
          {#each list.forms as form (form.id)}
            <Button variant="link" href="{base}/forms/{form.id}"
              >{fill(t('admin.newsletter.lists.form'), { name: form.name })}</Button
            >
          {/each}
        </Actions>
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
</style>
