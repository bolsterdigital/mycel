<!-- Lists: each list is a row link to its subscribers, with the chevron and the counts
     in words; the welcome-mail and signup-form links use shared text actions so their targets
     remain whole and separate when a list label or form name wraps. The row is recognisable
     by its place, border and chevron. -->
<script lang="ts">
  import {
    Actions,
    Button,
    Field,
    Notice,
    OverviewPage,
    RowAction,
    Fold,
  } from '#lib/admin/ui/index.js';
  import { fill, plural, refusalCopy, ui } from '../../../../../../i18n/index.js';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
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
  {#snippet intro()}
    {#if form && 'error' in form}<Notice tone="error" title={t('error.summary.title')}
        ><p>{refusalCopy(t, form)}</p></Notice
      >{/if}
    {#if data.canCreate}
      <Fold
        class="new-list"
        button="primary"
        label={t('admin.newsletter.lists.create')}
        open={!!form}
      >
        <form method="POST" action="?/create" class="form-stack">
          <Field
            id="new-list-name"
            locale={data.locale}
            label={t('admin.forms.definitionName')}
            name="name"
            required
            maxlength={200}
          />
          <Field
            id="new-list-scope"
            locale={data.locale}
            label={t('admin.newsletter.lists.scope')}
            name="list"
            required
            maxlength={63}
            pattern="[a-z0-9][a-z0-9-]*"
          />
          {#each data.locales as locale (locale)}
            <Field
              id="new-list-archive-{locale}"
              locale={data.locale}
              label={fill(t('admin.newsletter.lists.address'), { locale })}
              name="archive-{locale}"
              maxlength={63}
              pattern="[a-z0-9][a-z0-9-]*"
            />
          {/each}
          <Button type="submit">{t('admin.newsletter.lists.create')}</Button>
        </form>
      </Fold>
    {/if}
  {/snippet}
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
        {#if list.archive && Object.keys(list.archive.addresses).length}
          <p class="archive-addresses">
            {Object.entries(list.archive.addresses)
              .map(
                ([locale, address]) =>
                  `${locale}: ${locale === data.tenant.defaultLocale ? '' : `/${locale}`}/${address}`
              )
              .join(' · ')}
          </p>
        {/if}
        <Actions>
          {#if list.archive?.pageId}<Button
              variant="link"
              href="{base}/content/{list.archive.pageId}"
              >{t('admin.newsletter.lists.archive')}</Button
            >{/if}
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
  :global(.new-list) {
    max-inline-size: 32rem;
    margin-block-end: 1.5rem;
  }
  .archive-addresses {
    overflow-wrap: anywhere;
  }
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
