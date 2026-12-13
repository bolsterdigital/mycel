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
  import Condition from './Condition.svelte';
  import CopyFields from './CopyFields.svelte';

  let {
    form,
    state,
    locale,
    locales,
    fallback,
    suffix,
    editable,
  }: {
    form: FormDefinition;
    state: FormMailState;
    locale: string;
    locales: readonly string[];
    fallback: string;
    suffix: string;
    editable: boolean;
  } = $props();

  const t = $derived(ui(locale));
  const config = $derived(state.value.forms.find((entry) => entry.formId === form.id));
  const receipt = $derived(config?.actions.find((action) => action.kind === 'receipt'));
  const notifications = $derived(
    config?.actions.filter((action) => action.kind === 'notification') ?? []
  );
  const joins = $derived(JOINING_KINDS.includes(form.kind));
  const tokens = $derived(
    form.fields.map((field) => ({
      label: pickAny(field.label, locale, fallback) ?? field.name,
      code: `{{field:${field.id ?? field.name}}}`,
    }))
  );
</script>

{#if editable && tokens.length}<AdminScript src="/_admin/mail-fields.js" />{/if}

<div class="ui-fields">
  <form data-unsaved method="post" action="?/mail{suffix}#form-notifications" class="ui-fields">
    {@render base('mailSettings')}
    <Checkbox
      id="mail-enabled"
      name="enabled"
      label={t('admin.forms.mailEnabled')}
      hint={t('admin.forms.mailEnabledHint')}
      checked={config?.enabled}
      disabled={!editable}
    />
    <Actions><Button disabled={!editable}>{t('admin.forms.save')}</Button></Actions>
  </form>

  <h3>{t('admin.forms.visitorConfirmation')}</h3>
  {#if joins}
    <form data-unsaved method="post" action="?/mail{suffix}#form-notifications" class="ui-fields">
      {@render base('confirmation')}
      <Checkbox
        id="opt-in-copy"
        name="enabled"
        label={t('admin.forms.customConfirmation')}
        hint={t('admin.forms.customConfirmationHint')}
        checked={!!config?.confirmation}
        disabled={!editable}
      />
      {@render reference('confirmation', config?.confirmation)}
      <Actions><Button disabled={!editable}>{t('admin.forms.save')}</Button></Actions>
    </form>
  {:else}
    {@render editReceipt(receipt)}
  {/if}

  <h3>{t('admin.forms.notifications')}</h3>
  {#each notifications as action (action.id)}
    <details id="mail-{action.id}">
      <summary>
        {action.recipients.join(', ')}
        {' · '}
        {t(action.enabled ? 'admin.forms.mailOn' : 'admin.forms.mailOff')}
      </summary>
      {@render editNotification(action)}
    </details>
  {/each}
  {#if editable && (config?.actions.length ?? 0) < 8}
    <details id="mail-new">
      <summary>{t('admin.forms.newAction')}</summary>
      {@render editNotification(undefined)}
    </details>
  {/if}

  {#if editable || state.value.templates.length || (joins && receipt)}
    <details id="form-mail-advanced">
      <summary>{t('admin.forms.advanced')}</summary>
      {#if joins && receipt}
        <h4>{t('admin.forms.receipt')}</h4>
        {@render editReceipt(receipt)}
      {/if}
      <h4>{t('admin.forms.templates')}</h4>
      {#each [...state.value.templates, ...(editable ? [undefined] : [])] as template, index}
        <details>
          <summary>{template?.id ?? t('admin.forms.newTemplate')}</summary>
          <form
            data-unsaved
            method="post"
            action="?/mail{suffix}#form-notifications"
            class="ui-fields"
          >
            {@render base()}
            <Field
              id="template-{index}-id"
              name="id"
              label={t('admin.forms.id')}
              {locale}
              value={template?.id ?? ''}
              readonly={!!template}
              required
            />
            {@render copyFields(`template-${index}`, template, false)}
            <Actions stack>
              <Button name="command" value="template" disabled={!editable}>
                {t('admin.forms.save')}
              </Button>
              {#if template}
                <Button
                  name="command"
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
        </details>
      {/each}
    </details>
  {/if}
</div>

{#snippet base(command?: string)}
  <input type="hidden" name="version" value={state.version} />
  {#if command}<input type="hidden" name="command" value={command} />{/if}
{/snippet}

{#snippet copyFields(id: string, value: FormMailAction['template']['override'], allowTokens = true)}
  <CopyFields
    id="{id}-subject"
    prefix="subject"
    label={t('admin.forms.subject')}
    {locale}
    {locales}
    value={value?.subject}
    insert={allowTokens ? tokens : []}
    {editable}
  />
  <CopyFields
    id="{id}-text"
    prefix="text"
    label={t('admin.forms.text')}
    {locale}
    {locales}
    value={value?.text}
    insert={allowTokens ? tokens : []}
    {editable}
    multiline
  />
{/snippet}

{#snippet reference(id: string, ref?: FormMailAction['template'])}
  {@render copyFields(id, ref?.override)}
  <details>
    <summary>{t('admin.forms.advanced')}</summary>
    <Field id="{id}-template" label={t('admin.forms.templateId')} {locale}>
      {#snippet control(attrs)}
        <select {...attrs} name="templateId" disabled={!editable}>
          <option value=""></option>
          {#each state.value.templates as template (template.id)}
            <option value={template.id} selected={template.id === ref?.templateId}>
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
  <form data-unsaved method="post" action="?/mail{suffix}#form-notifications" class="ui-fields">
    {@render base('receipt')}
    <Checkbox
      id="mail-receipt-enabled"
      name="enabled"
      label={t('admin.forms.sendReceipt')}
      checked={action?.enabled}
      disabled={!editable}
    />
    {@render reference('receipt', action?.template)}
    {#if action?.when}
      <details>
        <summary>{t('admin.forms.condition')}</summary>
        <Condition
          scope="receipt"
          prefix="when"
          label={t('admin.forms.condition')}
          {locale}
          {fallback}
          fields={form.fields}
          value={action.when}
        />
      </details>
    {/if}
    <Actions><Button disabled={!editable}>{t('admin.forms.save')}</Button></Actions>
  </form>
{/snippet}

{#snippet editNotification(action?: FormMailAction)}
  {@const id = action ? `mail-${action.id}` : 'mail-new'}
  {@const recipients = action?.recipients ?? []}
  {@const visible = Math.min(Math.max(2, recipients.length + 1), 8)}
  <form data-unsaved method="post" action="?/mail{suffix}#{id}" class="ui-fields">
    {@render base()}
    <input type="hidden" name="id" value={action?.id ?? ''} />
    <Checkbox
      id="{id}-enabled"
      name="enabled"
      label={t('admin.forms.sendNotification')}
      checked={action?.enabled ?? true}
      disabled={!editable}
    />
    <Fieldset legend={t('admin.forms.recipients')}>
      {#each Array.from({ length: visible }, (_, index) => index) as index}
        {@render recipient(id, recipients, index)}
      {/each}
      {#if visible < 8 && editable}
        <details>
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
    />
    {@render reference(id, action?.template)}
    <Actions stack>
      <Button name="command" value="action" disabled={!editable}>{t('admin.forms.save')}</Button>
      {#if action}
        <Button href="?mailAction={action.id}{suffix}#form-mail-preview" variant="secondary">
          {t('admin.forms.previewNotification')}
        </Button>
        <Button
          name="command"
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
