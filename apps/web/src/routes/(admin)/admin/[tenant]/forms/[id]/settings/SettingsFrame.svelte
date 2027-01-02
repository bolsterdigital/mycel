<!-- The heading, the tabs and the question about a draft around every settings screen of a form.
     Return paths use only the current tenant and definition. Never follow a supplied URL. -->
<script lang="ts">
  import '#lib/admin/forms/navigation.css';
  import type { Snippet } from 'svelte';
  import { formDefinitionName } from '@mycel/core';
  import { Actions, Button, Notice, PageHeader, SubNav } from '#lib/admin/ui/index.js';
  import { settingsDestination } from '#lib/admin/forms/settings-navigation.js';
  import AdminScript from '#lib/admin/trusted/AdminScript.svelte';
  import { ui, refusalCopy } from '../../../../../../../i18n/index.js';
  import type { PageProps } from '../$types';

  let {
    data,
    form,
    base,
    context,
    post,
    heading,
    notifications,
    editing,
    saved = false,
    quiet = '',
    children,
  }: Pick<PageProps, 'data' | 'form'> & {
    /** The address of the form in the admin. */
    base: string;
    context: URLSearchParams;
    /** Where the editor posts, without an anchor. */
    post: string;
    heading: string;
    notifications: boolean;
    /** Whether the screen holds `#settings-editor`, whose input goes first. */
    editing: boolean;
    /** Arrived here after a save that changed the address. */
    saved?: boolean;
    /** An action whose refusal the screen shows itself, where it was asked. */
    quiet?: string;
    children: Snippet;
  } = $props();

  const t = $derived(ui(data.locale));
  const definition = $derived(data.definition.form);
  const title = $derived(formDefinitionName(definition, data.locale, data.tenant.defaultLocale));
  const allowed = (c: string) =>
    data.capabilities.includes(c as (typeof data.capabilities)[number]) ||
    data.capabilities.includes('tenant:admin');
  const field = $derived(context.has('field'));
  const draft = $derived(form && 'settingsDraft' in form ? form.settingsDraft : undefined);
  const destinations = $derived([
    { target: 'confirmations', label: t('admin.forms.confirmations'), current: !notifications },
    ...(data.mail || (data.feeds && allowed('connections:configure'))
      ? [{ target: 'notifications', label: t('admin.forms.alerts'), current: notifications }]
      : []),
    { target: 'general', label: t('admin.forms.general') },
    { target: 'fields', label: t(field ? 'admin.forms.returnField' : 'admin.forms.fields') },
    { target: 'inventory', label: t('admin.forms.title') },
  ]);
</script>

<svelte:head><title>{heading} · {title}</title><AdminScript src="/_admin/unsaved.js" /></svelte:head
>
<main class="page admin form-workspace">
  <PageHeader {title} locale={data.locale} />
  {#if editing}
    <!-- Keep Enter in a text input bound to saving, ahead of the navigation submitters. -->
    <button type="submit" form="settings-editor" hidden>{t('admin.forms.save')}</button>
  {/if}
  <SubNav
    label={t('admin.forms.settings')}
    draftForm={editing ? 'settings-editor' : undefined}
    items={destinations.map((item) => ({
      ...item,
      href: settingsDestination(base, context, item.target)!,
      leave: item.target,
    }))}
  />
  {#if draft?.pending}
    <section id="settings-leave" tabindex="-1" aria-labelledby="leave-title">
      <h2 id="leave-title">{t('admin.forms.unsaved')}</h2>
      <input type="hidden" name="pending" value={draft.pending} form="settings-editor" />
      <Actions stack>
        <Button form="settings-editor" name="decision" value="save"
          >{t('admin.forms.continue')}</Button
        >
        <Button
          form="settings-editor"
          name="decision"
          value="stay"
          variant="secondary"
          formaction={post + '#settings-editor'}
          formnovalidate>{t('admin.forms.stay')}</Button
        >
        <Button
          form="settings-editor"
          name="decision"
          value="discard"
          variant="danger"
          formnovalidate>{t('admin.forms.discardDraft')}</Button
        >
      </Actions>
    </section>
  {/if}
  {#if form && 'error' in form && !['sendTest', quiet].includes(form.action ?? '')}<Notice
      tone="error"
      title={t('error.summary.title')}><p>{refusalCopy(t, form)}</p></Notice
    >
  {:else if saved || (form && 'done' in form)}<Notice tone="success"
      ><p>{t('admin.forms.saved')}</p></Notice
    >{/if}
  {@render children()}
</main>
