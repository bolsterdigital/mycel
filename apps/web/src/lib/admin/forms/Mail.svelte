<!-- Private mail settings stay versioned. A contact receipt and subscription opt-in copy
     have separate roles, so turning off a receipt cannot turn off double opt-in. -->
<script lang="ts">
  import { Actions, Button, Checkbox, Field, Fieldset } from '../ui/index.js';
  import { ui } from '../../../i18n/index.js';
  import {
    JOINING_KINDS,
    pickAny,
    type FormDefinition,
    type FormMailState,
    type FormMailAction,
  } from '@mycel/core';
  import AdminScript from '../trusted/AdminScript.svelte';
  import { settingsDestination, type SettingsDraft } from './settings-navigation.js';
  import Condition from './Condition.svelte';
  import CopyFields from './CopyFields.svelte';

  let {
    form,
    state,
    locale,
    locales,
    fallback,
    post,
    base: basePath,
    edit,
    draft,
    context,
    editable,
  }: {
    form: FormDefinition;
    state: FormMailState;
    locale: string;
    locales: readonly string[];
    fallback: string;
    post: string;
    base: string;
    edit: string;
    draft?: SettingsDraft | undefined;
    context: URLSearchParams;
    editable: boolean;
  } = $props();

  const t = $derived(ui(locale));
  const config = $derived(state.value.forms.find((entry) => entry.formId === form.id));
  const receipt = $derived(config?.actions.find((action) => action.kind === 'receipt'));
  const notifications = $derived(
    config?.actions.filter((action) => action.kind === 'notification') ?? []
  );
  const joins = $derived(
    draft && ['confirmation', 'receipt'].includes(draft.fields.command ?? '')
      ? draft.fields.command === 'confirmation'
      : JOINING_KINDS.includes(form.kind)
  );
  const tokens = $derived(
    form.fields.map((field) => ({
      label: pickAny(field.label, locale, fallback) ?? field.name,
      code: `{{field:${field.id ?? field.name}}}`,
    }))
  );
  const visible = (section: string) => !editable || edit === section;
  const posted = $derived(draft?.fields);
  const missingAction = $derived(
    edit.startsWith('action:') && !notifications.some((action) => 'action:' + action.id === edit)
  );
  const missingTemplate = $derived(
    edit.startsWith('template:') &&
      edit !== 'template:' &&
      !state.value.templates.some((template) => 'template:' + template.id === edit)
  );
  const templates = $derived([...state.value.templates, ...(editable ? [undefined] : [])]);
  const editor = $derived({
    id: editable ? 'settings-editor' : undefined,
    tabindex: editable ? -1 : undefined,
    method: 'post' as const,
    action: post + '#settings-leave',
    class: 'ui-fields',
    'data-unsaved': '',
    'data-dirty': draft ? 'true' : undefined,
  });
  const copy = (prefix: string, saved?: Record<string, string>) =>
    posted
      ? Object.fromEntries(locales.map((lang) => [lang, posted?.[prefix + '.' + lang] ?? '']))
      : saved;
</script>

{#if editable && tokens.length}<AdminScript src="/_admin/mail-fields.js" />{/if}

<div class="ui-fields">
  {#if visible('delivery')}
    <form {...editor}>
      {@render base('mailSettings')}
      <Checkbox
        id="mail-enabled"
        name="enabled"
        label={t('admin.forms.mailEnabled')}
        hint={t('admin.forms.mailEnabledHint')}
        checked={posted ? posted.enabled === 'on' : config?.enabled}
        disabled={!editable}
      />
      <Actions><Button disabled={!editable}>{t('admin.forms.save')}</Button></Actions>
    </form>
  {:else}
    {@render destination('edit:delivery', t('admin.forms.mailEnabled'))}
  {/if}

  <h3>{t('admin.forms.visitorConfirmation')}</h3>
  {#if joins && visible('confirmation')}
    <form {...editor}>
      {@render base('confirmation')}
      <Checkbox
        id="opt-in-copy"
        name="enabled"
        label={t('admin.forms.customConfirmation')}
        hint={t('admin.forms.customConfirmationHint')}
        checked={posted ? posted.enabled === 'on' : !!config?.confirmation}
        disabled={!editable}
      />
      {@render reference('confirmation', config?.confirmation)}
      <Actions><Button disabled={!editable}>{t('admin.forms.save')}</Button></Actions>
    </form>
  {:else if !joins && visible('receipt')}
    {@render editReceipt(receipt)}
  {:else}
    {@render destination(
      joins ? 'edit:confirmation' : 'edit:receipt',
      t('admin.forms.visitorConfirmation')
    )}
  {/if}

  <h3>{t('admin.forms.notifications')}</h3>
  {#each notifications as action (action.id)}
    {@const section = 'action:' + action.id}
    <details id="mail-{action.id}" open={edit === section}>
      <summary>
        {action.recipients.join(', ')}
        {' · '}
        {t(action.enabled ? 'admin.forms.mailOn' : 'admin.forms.mailOff')}
      </summary>
      {#if visible(section)}
        {@render editNotification(action)}
      {:else}
        <Actions stack>
          {@render destination('edit:' + section, t('admin.forms.editMail'))}
          {@render destination('preview:' + action.id, t('admin.forms.previewNotification'))}
        </Actions>
      {/if}
    </details>
  {/each}
  {#if missingAction}
    {@render editNotification(undefined)}
  {/if}
  {#if editable && ((config?.actions.length ?? 0) < 8 || edit === 'new')}
    <div id="mail-new">
      {#if edit === 'new'}
        <h4>{t('admin.forms.newAction')}</h4>
        {@render editNotification(undefined)}
      {:else}
        {@render destination('edit:new', t('admin.forms.newAction'))}
      {/if}
    </div>
  {/if}

  {#if editable || state.value.templates.length || (joins && receipt)}
    <details
      id="form-mail-advanced"
      open={edit.startsWith('template:') || (joins && edit === 'receipt')}
    >
      <summary>{t('admin.forms.advanced')}</summary>
      {#if joins && (receipt || edit === 'receipt')}
        <h4>{t('admin.forms.receipt')}</h4>
        {#if visible('receipt')}{@render editReceipt(receipt)}
        {:else}{@render destination('edit:receipt', t('admin.forms.editMail'))}{/if}
      {/if}
      <h4>{t('admin.forms.templates')}</h4>
      {#each templates as template, index}
        {@const section = 'template:' + (template?.id ?? '')}
        <details open={edit === section}>
          <summary>{template?.id ?? t('admin.forms.newTemplate')}</summary>
          {#if visible(section)}
            {@render editTemplate(index, template)}
          {:else}
            {@render destination('edit:' + section, t('admin.forms.editMail'))}
          {/if}
        </details>
      {/each}
      {#if missingTemplate}
        {@render editTemplate(templates.length)}
      {/if}
    </details>
  {/if}
</div>

{#snippet editTemplate(index: number, template?: (typeof templates)[number])}
  <form {...editor}>
    {@render base('template')}
    <Field
      id="template-{index}-id"
      name="id"
      label={t('admin.forms.id')}
      {locale}
      value={posted?.id ?? template?.id ?? ''}
      readonly={!!template || missingTemplate || !editable}
      required
    />
    {@render copyFields(`template-${index}`, template, false)}
    <Actions stack>
      <Button disabled={!editable}>{t('admin.forms.save')}</Button>
      {#if template}
        <Button
          name="remove"
          value="removeTemplate"
          disabled={!editable}
          formnovalidate
          variant="secondary"
        >
          {t('admin.forms.remove')}
        </Button>
      {/if}
    </Actions>
  </form>
{/snippet}

{#snippet destination(target: string, label: string)}
  {#if edit && editable}
    <Button form="settings-editor" name="leave" value={target} formnovalidate variant="secondary"
      >{label}</Button
    >
  {:else}
    <Button href={settingsDestination(basePath, context, target)!} variant="secondary"
      >{label}</Button
    >
  {/if}
{/snippet}

{#snippet base(command?: string)}
  <input type="hidden" name="version" value={posted?.version ?? state.version} />
  {#if command}<input type="hidden" name="command" value={command} />{/if}
{/snippet}

{#snippet copyFields(id: string, value: FormMailAction['template']['override'], allowTokens = true)}
  <CopyFields
    id="{id}-subject"
    prefix="subject"
    label={t('admin.forms.subject')}
    {locale}
    {locales}
    value={copy('subject', value?.subject)}
    insert={allowTokens ? tokens : []}
    {editable}
  />
  <CopyFields
    id="{id}-text"
    prefix="text"
    label={t('admin.forms.text')}
    {locale}
    {locales}
    value={copy('text', value?.text)}
    insert={allowTokens ? tokens : []}
    {editable}
    multiline
  />
{/snippet}

{#snippet reference(id: string, ref?: FormMailAction['template'])}
  {@render copyFields(id, ref?.override)}
  <details open={!!draft && !!posted?.templateId}>
    <summary>{t('admin.forms.advanced')}</summary>
    <Field id="{id}-template" label={t('admin.forms.templateId')} {locale}>
      {#snippet control(attrs)}
        <select {...attrs} name="templateId" disabled={!editable}>
          <option value=""></option>
          {#if posted?.templateId && !state.value.templates.some((template) => template.id === posted?.templateId)}
            <option value={posted.templateId} selected>{posted.templateId}</option>
          {/if}
          {#each state.value.templates as template (template.id)}
            <option
              value={template.id}
              selected={template.id === (posted?.templateId ?? ref?.templateId)}
            >
              {template.id}
            </option>
          {/each}
        </select>
      {/snippet}
    </Field>
    <p>{t('admin.forms.override')}</p>
  </details>
{/snippet}

{#snippet editReceipt(action?: FormMailAction)}
  <form {...editor}>
    {@render base('receipt')}
    <Checkbox
      id="mail-receipt-enabled"
      name="enabled"
      label={t('admin.forms.sendReceipt')}
      checked={posted ? posted.enabled === 'on' : action?.enabled}
      disabled={!editable}
    />
    {@render reference('receipt', action?.template)}
    {#if action?.when || posted?.['when.mode']}
      <details open={!!posted?.['when.mode']}>
        <summary>{t('admin.forms.condition')}</summary>
        <Condition
          scope="receipt"
          prefix="when"
          label={t('admin.forms.condition')}
          {locale}
          {fallback}
          fields={form.fields}
          value={action?.when}
          {posted}
        />
      </details>
    {/if}
    <Actions><Button disabled={!editable}>{t('admin.forms.save')}</Button></Actions>
  </form>
{/snippet}

{#snippet editNotification(action?: FormMailAction)}
  {@const id = action ? `mail-${action.id}` : 'mail-new'}
  {@const recipients = draft?.recipients ?? action?.recipients ?? []}
  {@const visible = Math.min(Math.max(2, (action?.recipients.length ?? 0) + 1), 8)}
  <form {...editor}>
    {@render base('action')}
    <input type="hidden" name="id" value={posted?.id ?? action?.id ?? ''} />
    <Checkbox
      id="{id}-enabled"
      name="enabled"
      label={t('admin.forms.sendNotification')}
      checked={posted ? posted.enabled === 'on' : (action?.enabled ?? true)}
      disabled={!editable}
    />
    <Fieldset legend={t('admin.forms.recipients')}>
      {#each Array.from({ length: visible }, (_, index) => index) as index}
        {@render recipient(id, recipients, index)}
      {/each}
      {#if visible < 8 && editable}
        <details open={recipients.slice(visible).some(Boolean)}>
          <summary>{t('admin.forms.moreRecipients')}</summary>
          {#each Array.from({ length: 8 - visible }, (_, offset) => visible + offset) as index}
            {@render recipient(id, recipients, index)}
          {/each}
        </details>
      {/if}
    </Fieldset>
    <Condition
      scope={id}
      prefix="when"
      label={t('admin.forms.whenSend')}
      {locale}
      {fallback}
      fields={form.fields}
      value={action?.when}
      {posted}
    />
    {@render reference(id, action?.template)}
    <Actions stack>
      <Button disabled={!editable}>{t('admin.forms.save')}</Button>
      {#if action}
        {@render destination('preview:' + action.id, t('admin.forms.previewNotification'))}
        <Button
          name="remove"
          value="removeAction"
          formnovalidate
          disabled={!editable}
          variant="secondary"
        >
          {t('admin.forms.remove')}
        </Button>
      {/if}
    </Actions>
  </form>
{/snippet}

{#snippet recipient(id: string, recipients: string[], index: number)}
  <Field
    id="{id}-recipient-{index}"
    name="recipient"
    type="email"
    label={`${t('admin.forms.recipientAddress')} ${index + 1}`}
    {locale}
    value={recipients[index] ?? ''}
    readonly={!editable}
  />
{/snippet}

<style>
  summary {
    overflow-wrap: anywhere;
  }
</style>
