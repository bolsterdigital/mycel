<!-- The connections of a site (brief admin-operations-screens § 8, #82 PR 3) on the overview
     pattern: a table that stacks below 36rem with name, provider, stand and last activity, each
     name a link to the connection's own page where every action lives; an empty state that says
     what a connection is, under the plug icon. The screen starts with its list
     (admin-patterns.md, Page order), so what adds a connection stands under it, in a section of
     its own: a native <details> per kind, whose summary looks like a button and whose form opens
     in place without JavaScript. The primary action beside the title leads there; while there is
     no connection the empty state offers the webhook (#116), whose form lands on the new
     connection's page. What a connection is waits behind the ⓘ beside the title. Rejected: the
     three forms above the list, which put the first connection 300 px down, and a dialog each,
     which cannot stay open over the two posts of the Mailchimp setup. Stand and last activity come
     from connection-stand.ts, the same words the detail page uses. e2e/admin.spec.ts checks 320
     CSS px and 200% text. -->
<script lang="ts">
  import {
    Actions,
    Badge,
    Button,
    Field,
    Notice,
    OverviewPage,
    Section,
    Table,
  } from '#lib/admin/ui/index.js';
  import { formatWhen } from '#lib/admin/format.js';
  import { STAND_TONE, lastActivity, standOf } from '#lib/admin/connection-stand.js';
  import { ui, type UiKey, refusalCopy } from '../../../../../i18n/index.js';
  import MailchimpSetup from '#lib/admin/connections/MailchimpSetup.svelte';
  import MollieSetup from '#lib/admin/connections/MollieSetup.svelte';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
  const t = $derived(ui(data.locale));
  const base = $derived(`/admin/${data.tenant.slug}`);
  const allowed = (capability: string) =>
    data.capabilities.includes(capability as (typeof data.capabilities)[number]) ||
    data.capabilities.includes('tenant:admin');
  const failed = $derived(form && 'error' in form ? form : null);

  const now = $derived(new Date(data.now));
  const when = (iso: string) =>
    formatWhen(iso, {
      locale: data.locale,
      zone: data.timeZone,
      now,
      relative: data.dateFormat !== 'absolute',
    });
  const list = $derived(
    data.connections.map((connection) => {
      const intents =
        data.intents.find((group) => group.connectionId === connection.id)?.rows ?? [];
      return { connection, stand: standOf(connection, intents), last: lastActivity(intents) };
    })
  );
  const provider = (name: string) => t(`admin.connections.provider.${name}` as UiKey);
</script>

<svelte:head>
  <title
    >{failed ? `${t('error.prefix')} ` : ''}{t('admin.connections.title')} · {data.tenant
      .name}</title
  >
</svelte:head>

<OverviewPage
  title={t('admin.connections.title')}
  locale={data.locale}
  breadcrumb={[{ label: data.tenant.name, href: base }, { label: t('admin.connections.title') }]}
  listTitle={t('admin.connections.title')}
  listInfo={t('admin.connections.info')}
  empty={list.length === 0
    ? {
        title: t('admin.connections.empty.title'),
        body: t('admin.connections.empty.body'),
        icon: 'plug',
        action: addFirst,
      }
    : undefined}
>
  {#snippet notices()}
    {#if failed}
      <Notice tone="error" title={t('error.summary.title')}>
        <p>{refusalCopy(t, failed)}</p>
      </Notice>
    {/if}
  {/snippet}

  {#snippet actions()}
    {#if list.length && allowed('connections:configure')}
      <Button href="#connections-add">{t('admin.connections.add')}</Button>
    {/if}
  {/snippet}

  {#snippet after()}
    {#if allowed('connections:configure')}
      <Section id="connections-add" title={t('admin.connections.add')} locale={data.locale}>
        <div class="connections-add">
          {#if allowed('connections:credentials')}
            <MailchimpSetup
              locale={data.locale}
              account={form && 'account' in form ? (form.account ?? null) : null}
            />
            {#if !data.connections.some((c) => c.provider === 'mollie' && c.state !== 'disconnected')}
              <MollieSetup locale={data.locale} owner={data.tenant.name} />
            {/if}
          {/if}
          {#if list.length}{@render create('secondary')}{/if}
        </div>
      </Section>
    {/if}
  {/snippet}

  <Table
    id="connections-table"
    caption={t('admin.connections.title')}
    hideCaption
    stack
    columns={[
      { key: 'name', label: t('admin.connections.col.name') },
      { key: 'provider', label: t('admin.connections.provider') },
      { key: 'stand', label: t('admin.connections.col.stand') },
      { key: 'last', label: t('admin.connections.col.last'), time: true },
    ]}
  >
    {#snippet rows()}
      {#each list as row (row.connection.id)}
        <tr>
          <th scope="row" data-label={t('admin.connections.col.name')}
            ><a href="{base}/connections/{row.connection.id}">{row.connection.purpose}</a></th
          >
          <td data-label={t('admin.connections.provider')}>{provider(row.connection.provider)}</td>
          <td data-label={t('admin.connections.col.stand')}
            ><Badge tone={STAND_TONE[row.stand]}
              >{t(`admin.connections.stand.${row.stand}` as const)}</Badge
            ></td
          >
          <td data-label={t('admin.connections.col.last')} class="time">
            {#if row.last}
              {@const at = when(row.last)}
              <time datetime={at.iso} title={at.full}>{at.text}</time>
            {:else}
              {t('admin.connections.never')}
            {/if}
          </td>
        </tr>
      {/each}
    {/snippet}
  </Table>
</OverviewPage>

{#snippet create(variant: 'primary' | 'secondary')}
  <details class="ui-create" open={!!failed}>
    <summary class={['ui-button', variant]}>{t('admin.connections.create.title')}</summary>
    <form method="post" action="?/create" class="ui-fields">
      <Field
        id="create-owner"
        size="m"
        name="externalOwner"
        label={t('admin.connections.owner')}
        locale={data.locale}
        required
        maxlength={160}
      />
      <Field
        id="create-maintainer"
        size="m"
        name="maintainer"
        label={t('admin.connections.maintainer')}
        locale={data.locale}
        required
        maxlength={160}
      />
      <Field
        id="create-purpose"
        name="purpose"
        label={t('admin.connections.purpose')}
        locale={data.locale}
        required
        maxlength={160}
      />
      <Field
        id="create-destination"
        name="destination"
        type="url"
        label={t('admin.connections.destination')}
        locale={data.locale}
        required
        placeholder="https://hooks.example.org/mycel"
      />
      <Field
        id="create-scopes"
        size="m"
        name="consentScopes"
        label={t('admin.connections.scopes')}
        locale={data.locale}
        required
        placeholder="newsletter:main"
      />
      <p class="ui-hint">{t('admin.connections.create.help')}</p>
      <Actions><Button>{t('admin.connections.create.submit')}</Button></Actions>
    </form>
  </details>
{/snippet}

{#snippet addFirst()}
  {#if allowed('connections:configure')}{@render create('primary')}{/if}
{/snippet}

<style>
  /* Each way to add one is a line of its own: an open form stands under its own button. */
  .connections-add {
    display: grid;
    gap: var(--space-1);
    justify-items: start;
  }
</style>
