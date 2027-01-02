<!-- One notification to the organisation on a page of its own: who gets it, what it says, when it
     goes out, and under that the mail itself with answers to try. All of it is one form, so trying
     or testing keeps what was typed, and the preview shows the words as typed.
     Rejected: the panel beside a list that a field has (one notification is edited at a time, and
     it is two texts in every language), and a preview of what is saved, which shows other words
     than the ones just typed above it. -->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import {
    pickAny,
    translate,
    type FormDefinition,
    type FormMailAction,
    type FormMailState,
  } from '@mycel/core';
  import {
    Actions,
    Button,
    Checkbox,
    ConfirmAction,
    Field,
    Fieldset,
    Fold,
  } from '../../ui/index.js';
  import { ui } from '../../../../i18n/index.js';
  import AdminScript from '../../trusted/AdminScript.svelte';
  import Condition from '../Condition.svelte';
  import CopyFields from '../CopyFields.svelte';
  import SampleFields from './SampleFields.svelte';
  import TextLanguage from '../panel/TextLanguage.svelte';
  import type { SettingsDraft } from '../settings-navigation.js';

  let {
    form,
    state,
    action,
    draft,
    post,
    query,
    locale,
    locales,
    fallback,
    shown,
    sample,
    requestId,
    editable,
    result,
  }: {
    form: FormDefinition;
    state: FormMailState;
    /** The stored notification; none while one is added. */
    action?: FormMailAction | undefined;
    draft?: SettingsDraft | undefined;
    post: string;
    /** The context of the address, for the other actions of the page. */
    query: string;
    locale: string;
    locales: readonly string[];
    fallback: string;
    /** The language whose texts show first. */
    shown: string;
    sample?: Record<string, string | boolean | string[] | undefined> | undefined;
    /** Makes a test mail go out once; none when this operator may not send one. */
    requestId?: string | null;
    editable: boolean;
    /** What trying or testing gave, above its fields. */
    result?: Snippet | undefined;
  } = $props();

  const t = $derived(ui(locale));
  const posted = $derived(draft?.fields);
  const id = 'notification';
  const name = $derived(action?.recipients.join(', '));
  const recipients = $derived(draft?.recipients ?? action?.recipients ?? []);
  /** The addresses there are and an empty place, at least two and at most the eight it takes. */
  const places = $derived(Math.min(Math.max(2, (action?.recipients.length ?? 0) + 1), 8));
  const tokens = $derived(
    form.fields.map((field) => ({
      label: pickAny(field.label, locale, fallback) ?? field.name,
      code: `{{field:${field.id ?? field.name}}}`,
    }))
  );
  const answers = $derived({ label: t('admin.forms.allAnswers'), code: '{{answers}}' });
  const chosen = $derived(posted ? posted.templateId : action?.template.templateId);
  const template = $derived(state.value.templates.find((item) => item.id === chosen));
  const copy = (key: 'subject' | 'text') =>
    posted
      ? Object.fromEntries(locales.map((lang) => [lang, posted[`${key}.${lang}`] ?? '']))
      : (action?.template.override?.[key] ?? {});
  /** The words a mail gets where the box stays empty. */
  const standard = (key: 'subject' | 'text') =>
    Object.fromEntries(
      locales.map((lang) => [
        lang,
        template?.[key][lang] ?? translate(lang, `mail.form.notification.${key}`),
      ])
    );
  const trying = (name: 'preview' | 'sendTest') => `?/${name}${query}#form-mail-preview`;
</script>

{#if editable}<AdminScript src="/_admin/mail-fields.js" />{/if}

<form
  id="settings-editor"
  tabindex="-1"
  method="post"
  action="{post}#settings-leave"
  class="ui-fields"
  novalidate
  data-unsaved
  data-dirty={draft ? 'true' : undefined}
>
  <input type="hidden" name="version" value={posted?.version ?? state.version} />
  <input type="hidden" name="command" value="action" />
  <input type="hidden" name="id" value={posted?.id ?? action?.id ?? ''} />
  <Checkbox
    id="{id}-enabled"
    name="enabled"
    label={t('admin.forms.sendNotification')}
    checked={posted ? posted.enabled === 'on' : (action?.enabled ?? true)}
    disabled={!editable}
  />
  <Fieldset legend={t('admin.forms.recipients')}>
    {#each Array.from({ length: places }, (_, index) => index) as index (index)}
      {@render recipient(index)}
    {/each}
    {#if places < 8 && editable}
      <Fold label={t('admin.forms.moreRecipients')} open={recipients.slice(places).some(Boolean)}>
        {#each Array.from({ length: 8 - places }, (_, offset) => places + offset) as index (index)}
          {@render recipient(index)}
        {/each}
      </Fold>
    {/if}
  </Fieldset>
  <TextLanguage {locale} {locales} {shown} missing={[]} />
  <CopyFields
    id="{id}-subject"
    prefix="subject"
    label={t('admin.forms.subject')}
    {locale}
    {locales}
    value={copy('subject')}
    standard={standard('subject')}
    switched={fallback}
    insert={tokens}
    {editable}
  />
  <CopyFields
    id="{id}-text"
    prefix="text"
    label={t('admin.forms.text')}
    {locale}
    {locales}
    value={copy('text')}
    standard={standard('text')}
    switched={fallback}
    insert={[answers, ...tokens]}
    {editable}
    multiline
  />
  <p class="ui-hint">{t('admin.forms.notificationHint')}</p>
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
          {#if chosen && !template}<option value={chosen} selected>{chosen}</option>{/if}
          {#each state.value.templates as item (item.id)}
            <option value={item.id} selected={item.id === chosen}>{item.id}</option>
          {/each}
        </select>
      {/snippet}
    </Field>
  {/if}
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
  {#if editable}<Actions><Button>{t('admin.forms.save')}</Button></Actions>{/if}

  <section id="form-mail-preview" class="ui-fields" aria-labelledby="form-mail-preview-title">
    <h3 id="form-mail-preview-title">{t('admin.forms.previewNotification')}</h3>
    {@render result?.()}
    <p>{t('admin.forms.tryNotification')}</p>
    <SampleFields {form} {locale} {fallback} values={sample} />
    {#if action && requestId}
      <input type="hidden" name="mailAction" value={action.id} />
      <input type="hidden" name="requestId" value={requestId} />
      <p>{t('admin.forms.testMailHint')}</p>
    {/if}
    <Actions stack>
      <Button variant="secondary" formaction={trying('preview')}>{t('admin.forms.preview')}</Button>
      {#if action && requestId}
        <Button variant="secondary" formaction={trying('sendTest')}
          >{t('admin.forms.sendTestMail')}</Button
        >
      {/if}
    </Actions>
  </section>
</form>
{#if action && editable}
  <ConfirmAction
    label={t('admin.forms.removeNotification')}
    question={t('admin.forms.removeNotification.question')}
    confirm={t('admin.forms.removeField.confirm')}
    {name}
    form="settings-editor"
    field={{ name: 'remove', value: 'removeAction' }}
  />
{/if}

{#snippet recipient(index: number)}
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
