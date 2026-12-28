<!-- Team (#81 PR 1, reshaped by #101, renamed by #113): who works on this site, as a table
     with the name on the left and the role next to it, actions in the row. A role is a preset
     over the capability set (core operators/roles.ts); a set that matches none reads "Custom"
     with the set behind an ⓘ. Invitations not yet used are the same table under a group heading;
     you are an ordinary row marked "(you)", without Remove. Your own role per site is on
     "Profile and preferences", API keys on Settings, API access (its own item in the Settings
     menu; the sentence that pointed there from here read as loose text and went in #113).
     Every control is a native form post, with or without JavaScript: inviting and changing a
     role happen in a dialog (an invoker button), removing asks in the row. On a narrow screen the
     table stacks its rows (Table `stack`); the UI gate measures this page at 320 CSS px and 200%
     text (e2e/routes.ts). The actions are the row's own (`RowActions`, docs/architecture/admin-patterns.md),
     as in every other table: links at its end, one menu under the name where it is narrow. They are
     drawn twice, so the role dialogs stand once, after the table, and the posts go through one form
     outside it. Rejected: buttons in the row, a second look for the same thing.
     An invitation mails the person; an open invitation has a third action, "Send again"
     and "Last active" is the operator's
     last login, in the admin's own date format. The screen is a list and starts with it
     (admin-patterns.md, Page order): inviting stands beside the title and what a team member
     is waits behind the ⓘ there. -->
<script lang="ts">
  import type { Role } from '@mycel/core';
  import {
    Actions,
    Badge,
    Button,
    ConfirmAction,
    Dialog,
    Field,
    HintButton,
    Notice,
    OverviewPage,
    RolePicker,
    RowActions,
    Table,
  } from '#lib/admin/ui/index.js';
  import { formatWhen } from '#lib/admin/format.js';
  import { fill, ui, refusalCopy } from '../../../../../i18n/index.js';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
  const t = $derived(ui(data.locale));

  const failed = $derived(form && 'error' in form ? form : null);
  const done = $derived(form && 'done' in form && form.done ? form : null);
  const vars = (f: Record<string, unknown>) => ({
    email: typeof f.email === 'string' ? f.email : '',
  });
  const active = $derived(data.members.filter((m) => !m.pending));
  const pending = $derived(data.members.filter((m) => m.pending));
  const roleName = (role: Role) => t(`admin.role.${role}` as const);
  const columns = $derived([
    { key: 'name', label: t('admin.members.column.name') },
    { key: 'role', label: t('admin.members.column.role') },
    { key: 'lastActive', label: t('admin.members.column.lastActive'), time: true },
    {
      key: 'actions',
      label: t('admin.members.column.actions'),
      class: 'ui-row-actions-cell',
    },
  ]);
  const now = new Date();
  const when = (iso: string) =>
    formatWhen(iso, {
      locale: data.locale,
      zone: data.timeZone,
      now,
      relative: data.dateFormat !== 'absolute',
    });
</script>

<svelte:head>
  <title
    >{failed ? `${t('error.prefix')} ` : ''}{t('admin.members.title')} · {data.tenant.name}</title
  >
</svelte:head>

{#snippet actions(m: (typeof data.members)[number])}
  {#if m.pending && !data.invitationsHeld}
    <Button
      variant="link"
      form="member-actions"
      formaction="?/resend"
      name="operatorId"
      value={m.operatorId}
      aria-label="{t('admin.members.resend')}: {m.email}">{t('admin.members.resend')}</Button
    >
  {/if}
  <Button
    variant="link"
    type="button"
    commandfor="change-{m.operatorId}"
    command="show-modal"
    aria-label="{t('admin.members.changeRole')}: {m.email}">{t('admin.members.changeRole')}</Button
  >
  {#if m.email !== data.email}
    <ConfirmAction
      variant="link"
      label={t('admin.members.remove')}
      question={t('admin.members.removeQuestion')}
      confirm={t('admin.members.removeConfirm')}
      name={m.email}
      form="member-actions"
      formaction="?/remove"
      field={{ name: 'operatorId', value: m.operatorId }}
    />
  {/if}
{/snippet}

{#snippet member(m: (typeof data.members)[number])}
  <tr>
    <th scope="row">
      {m.name ?? m.email}{#if m.email === data.email}{' '}{t('admin.members.you')}{/if}
      {#if m.name}<br /><span class="ui-hint">{m.email}</span>{/if}
      <RowActions menu={t('admin.content.row.menu')} name={m.email}>{@render actions(m)}</RowActions
      >
    </th>
    <td data-label={t('admin.members.column.role')}>
      <span id="role-{m.operatorId}">{roleName(m.role)}</span>
      {#if m.role === 'custom'}
        <HintButton
          target="set-{m.operatorId}"
          labelId="role-{m.operatorId}"
          locale={data.locale}
        />
        <p class="ui-hint" id="set-{m.operatorId}" popover>{m.capabilities.join(', ')}</p>
      {/if}
      {#if m.pending}<Badge tone="warning">{t('admin.members.pending')}</Badge>{/if}
    </td>
    <td data-label={t('admin.members.column.lastActive')} class="time">
      {#if m.lastLoginAt}{@const at = when(m.lastLoginAt)}<time datetime={at.iso} title={at.full}
          >{at.text}</time
        >{:else}{t('admin.members.never')}{/if}
    </td>
    <td class="ui-row-actions-cell">
      <RowActions>{@render actions(m)}</RowActions>
    </td>
  </tr>
{/snippet}

<OverviewPage
  title={t('admin.members.title')}
  locale={data.locale}
  breadcrumb={[
    { label: data.tenant.name, href: `/admin/${data.tenant.slug}` },
    { label: t('admin.members.title') },
  ]}
  listTitle={t('admin.members.title')}
  listInfo={t('admin.members.note')}
>
  {#snippet notices()}
    {#if failed}
      <Notice tone="error" title={t('error.summary.title')}>
        <p>
          {refusalCopy(t, failed)}
        </p>
      </Notice>
    {/if}
    {#if done}
      <Notice tone="success">
        <p>{fill(t(done.done), vars(done))}</p>
        {#if 'revokedKeys' in done && Number(done.revokedKeys) > 0}
          <p>{fill(t('admin.done.revokedKeys'), { n: Number(done.revokedKeys) })}</p>
        {/if}
      </Notice>
    {/if}
  {/snippet}

  {#snippet actions()}
    <Dialog
      id="invite"
      title={t('admin.invite.title')}
      trigger={t('admin.invite.title')}
      variant="primary"
      locale={data.locale}
    >
      <form method="post" action="?/invite" class="ui-fields">
        <Field
          id="invite-email"
          size="m"
          name="email"
          type="email"
          autocomplete="off"
          required
          label={t('admin.invite.email')}
          locale={data.locale}
          value={failed?.action === 'invite' ? (failed.email ?? '') : ''}
        />
        <RolePicker
          id="invite"
          locale={data.locale}
          roles={data.roles}
          capabilities={data.offered}
        />
        <p class="ui-hint">
          {fill(t(data.invitationsHeld ? 'admin.invite.hint.held' : 'admin.invite.hint'), {
            url: data.loginUrl,
          })}
        </p>
        <Actions>
          <Button>{t('admin.invite.submit')}</Button>
        </Actions>
      </form>
    </Dialog>
  {/snippet}

  <form id="member-actions" method="post"></form>
  <Table id="members" caption={t('admin.members.title')} hideCaption stack {columns}>
    {#snippet rows()}
      {#each active as m (m.operatorId)}{@render member(m)}{/each}
      {#if pending.length > 0}
        <tr>
          <th scope="colgroup" colspan="4">{t('admin.members.pendingTitle')}</th>
        </tr>
        {#each pending as m (m.operatorId)}{@render member(m)}{/each}
      {/if}
    {/snippet}
  </Table>

  {#each data.members as m (m.operatorId)}
    <Dialog
      id="change-{m.operatorId}"
      title={fill(t('admin.members.roleOf'), { email: m.email })}
      locale={data.locale}
    >
      <form method="post" action="?/update" class="ui-fields">
        <input type="hidden" name="operatorId" value={m.operatorId} />
        <RolePicker
          id="m-{m.operatorId}"
          locale={data.locale}
          roles={data.roles}
          capabilities={m.offered}
          role={m.role}
          selected={m.capabilities}
        />
        <Actions>
          <Button>{t('admin.members.save')}</Button>
        </Actions>
      </form>
    </Dialog>
  {/each}
</OverviewPage>
