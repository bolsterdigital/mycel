<!-- Private mail settings stay versioned. A contact receipt and subscription opt-in copy
     have separate roles, so turning off a receipt cannot turn off double opt-in. One part is
     edited at a time and stands in sight; a notification at rest is a navigation row, as a field
     of the form is. Folded are the templates, which most forms have none of, the condition and
     the spare places for recipients. Rejected: a fold per notification, a press to find the
     button that opens it, and folds in there for its condition and its template. -->
<script lang="ts">
  import '../navigation/menu-list.css';
  import {
    Actions,
    Button,
    Checkbox,
    Field,
    Fieldset,
    Fold,
    Notice,
    RowAction,
  } from '../ui/index.js';
  import { fill, ui } from '../../../i18n/index.js';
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
  import { conditionText } from './field-list.js';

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
  const answers = $derived({ label: t('admin.forms.allAnswers'), code: '{{answers}}' });
  /** Whether mail really leaves: an action can be on while the form's mail is off. */
  const leaves = (action: FormMailAction) =>
    t(
      !action.enabled
        ? 'admin.forms.mailOff'
        : config?.enabled
          ? 'admin.forms.mailOn'
          : 'admin.forms.mailOffForm'
    );
  const facts = (action: FormMailAction) =>
    [
      leaves(action),
      ...(action.when
        ? [conditionText(action.when, { fields: form.fields, t, locale, fallback })]
        : []),
    ].join(' · ');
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
  /** Where a button leads: while something is edited the draft comes first, so it posts. */
  const go = (target: string) =>
    edit && editable
      ? { form: 'settings-editor', name: 'leave', value: target, formnovalidate: true }
      : { href: settingsDestination(basePath, context, target)! };
  const copy = (prefix: string, saved?: Record<string, string>) =>
    posted
      ? Object.fromEntries(locales.map((lang) => [lang, posted?.[prefix + '.' + lang] ?? '']))
      : saved;
</script>

{#if editable && tokens.length}<AdminScript src="/_admin/mail-fields.js" />{/if}

<div class="ui-fields">
  {#if config?.enabled}
    <p>{t('admin.forms.mailLeaves')}</p>
  {:else}
    <Notice tone="warning" live={false}><p>{t('admin.forms.mailStays')}</p></Notice>
  {/if}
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
    {@render destination('edit:delivery', t('admin.forms.mailSwitch'))}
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
    {#if !joins}<p>{receipt ? facts(receipt) : t('admin.forms.mailOff')}</p>{/if}
    {@render destination(
      joins ? 'edit:confirmation' : 'edit:receipt',
      t('admin.forms.visitorConfirmation')
    )}
  {/if}
  {#if joins && (receipt || edit === 'receipt')}
    <h4>{t('admin.forms.receipt')}</h4>
    {#if visible('receipt')}{@render editReceipt(receipt)}
    {:else}{@render destination('edit:receipt', t('admin.forms.editMail'))}{/if}
  {/if}

  <h3>{t('admin.forms.notifications')}</h3>
  {#if notifications.length}
    <ul class="ui-menu-list" role="list">
      {#each notifications as action (action.id)}
        {@const section = 'action:' + action.id}
        {@const title = action.recipients.join(', ')}
        <li id="mail-{action.id}">
          {#if visible(section)}
            <div class="ui-menu-item">
              <h4>
                {#each title.split(/(?<=@)/) as part, i}{#if i}<wbr />{/if}{part}{/each}
              </h4>
              {@render editNotification(action)}
            </div>
          {:else}
            <div class="ui-menu-item navigation">
              <RowAction {title} {...go('edit:' + section)}>
                {facts(action)}
                {#snippet actions()}
                  <Button
                    variant="link"
                    {...go('preview:' + action.id)}
                    aria-label="{t('admin.forms.previewNotification')}, {title}"
                    >{t('admin.forms.previewNotification')}</Button
                  >
                {/snippet}
              </RowAction>
            </div>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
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

  {#if templates.length}
    <Fold
      id="form-mail-templates"
      label={t('admin.forms.templates')}
      current={state.value.templates.map(({ id }) => id).join(', ') || undefined}
      open={edit.startsWith('template:')}
    >
      {@const others = templates.filter((item) => !visible('template:' + (item?.id ?? '')))}
      {#if others.length}
        <Actions stack>
          {#each others as template (template?.id)}
            {@render destination(
              'edit:template:' + (template?.id ?? ''),
              template
                ? fill(t('admin.forms.editTemplate'), { id: template.id })
                : t('admin.forms.newTemplate')
            )}
          {/each}
        </Actions>
      {/if}
      {#each templates as template, index (template?.id)}
        {#if visible('template:' + (template?.id ?? ''))}
          <h4>{template?.id ?? t('admin.forms.newTemplate')}</h4>
          {@render editTemplate(index, template)}
        {/if}
      {/each}
      {#if missingTemplate}
        {@render editTemplate(templates.length)}
      {/if}
    </Fold>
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
  <Button variant="secondary" {...go(target)}>{label}</Button>
{/snippet}

{#snippet base(command?: string)}
  <input type="hidden" name="version" value={posted?.version ?? state.version} />
  {#if command}<input type="hidden" name="command" value={command} />{/if}
{/snippet}

{#snippet copyFields(
  id: string,
  value: FormMailAction['template']['override'],
  allowTokens = true,
  allAnswers = false
)}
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
    insert={allowTokens ? [...(allAnswers ? [answers] : []), ...tokens] : []}
    {editable}
    multiline
  />
{/snippet}

{#snippet reference(id: string, ref?: FormMailAction['template'], allAnswers = false)}
  {@render copyFields(id, ref?.override, true, allAnswers)}
  {@const chosen = posted ? posted.templateId : ref?.templateId}
  {#if state.value.templates.length || chosen}
    <Field
      id="{id}-template"
      label={t('admin.forms.templateId')}
      hint={t('admin.forms.templateHint')}
      {locale}
    >
      {#snippet control(attrs)}
        <select {...attrs} name="templateId" disabled={!editable}>
          <option value=""></option>
          {#if chosen && !state.value.templates.some((template) => template.id === chosen)}
            <option value={chosen} selected>{chosen}</option>
          {/if}
          {#each state.value.templates as template (template.id)}
            <option value={template.id} selected={template.id === chosen}>{template.id}</option>
          {/each}
        </select>
      {/snippet}
    </Field>
  {/if}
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
    <Condition
      fold
      scope="receipt"
      prefix="when"
      label={t('admin.forms.whenReceipt')}
      {locale}
      {fallback}
      fields={form.fields}
      value={action?.when}
      {posted}
    />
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
        <Fold
          label={t('admin.forms.moreRecipients')}
          open={recipients.slice(visible).some(Boolean)}
        >
          {#each Array.from({ length: 8 - visible }, (_, offset) => visible + offset) as index}
            {@render recipient(id, recipients, index)}
          {/each}
        </Fold>
      {/if}
    </Fieldset>
    <Condition
      fold
      scope={id}
      prefix="when"
      label={t('admin.forms.whenSend')}
      {locale}
      {fallback}
      fields={form.fields}
      value={action?.when}
      {posted}
    />
    <p class="ui-hint">{t('admin.forms.notificationHint')}</p>
    {@render reference(id, action?.template, true)}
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
  /* Addresses and keys: a hyphen at the end of a line would read as part of them. An address
     breaks after its @ first, as in its row at rest (RowAction). */
  h4 {
    hyphens: none;
    overflow-wrap: anywhere;
  }
  /* The link and its action fill the card, as on a field of the form. */
  .navigation {
    padding: 0;
  }
</style>
