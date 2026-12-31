<!-- A missing connection remains a visible, disabled configuration; core owns consent checks. Each
     feed is a fold that says whether it can deliver, and a new one opens behind a button. A
     refusal names its feed (`refused`), so that one stands open again. -->
<script lang="ts">
  import { Actions, Button, Checkbox, Field, Fold, Section } from '../ui/index.js';
  import { ui } from '../../../i18n/index.js';
  import type { FormDefinition, FormFeedState, ConnectionRecord } from '@mycel/core';
  import Condition from './Condition.svelte';
  let {
    form,
    state,
    connections,
    availability,
    locale,
    editable,
    refused,
  }: {
    form: FormDefinition;
    state: FormFeedState;
    connections: Pick<ConnectionRecord, 'id' | 'purpose' | 'version'>[];
    availability: { id: string; failure: string | null }[];
    locale: string;
    editable: boolean;
    /** The id in a refused post; one that no feed has belongs to the new feed. */
    refused?: string | undefined;
  } = $props();
  const t = $derived(ui(locale));
  const feeds = $derived(state.value.feeds.filter((feed) => feed.formId === form.id));
</script>

<Section id="feeds" title={t('admin.forms.feeds')} {locale}>
  {#each [...feeds, undefined] as feed, index}
    {@const id = `feed-${index}`}
    <Fold
      label={feed?.id ?? t('admin.forms.newFeed')}
      current={feed &&
        `${t('admin.forms.availability')}: ${
          availability.find((a) => a.id === feed.id)?.failure ?? t('admin.forms.enabled')
        }`}
      button={feed ? undefined : 'secondary'}
      open={refused !== undefined &&
        (feed ? feed.id === refused : !feeds.some(({ id }) => id === refused))}
    >
      <form method="post" action="?/feed" class="ui-fields">
        <input type="hidden" name="version" value={state.version} />
        <Field
          id="{id}-id"
          name="id"
          label={t('admin.forms.id')}
          {locale}
          value={feed?.id ?? ''}
          readonly={!!feed}
          required
        />
        <Checkbox
          id="{id}-enabled"
          name="enabled"
          label={t('admin.forms.enabled')}
          checked={feed?.enabled}
        />
        <Field id="{id}-connection" label={t('admin.forms.connection')} {locale}
          >{#snippet control(a)}<select {...a} name="connectionId"
              ><option value="">{t('admin.forms.unconnected')}</option
              >{#each connections as c}<option value={c.id} selected={c.id === feed?.connectionId}
                  >{c.purpose} ({c.version})</option
                >{/each}</select
            >{/snippet}</Field
        >
        <Field
          id="{id}-version"
          name="connectionVersion"
          type="number"
          min="1"
          label={t('admin.forms.connectionVersion')}
          {locale}
          value={feed?.connectionVersion ?? ''}
        />
        <Field
          id="{id}-scope"
          name="scope"
          label={t('admin.forms.scope')}
          {locale}
          value={feed?.scope ?? form.list}
          required
        />
        <Field id="{id}-owner" label={t('admin.mailchimp.confirmationOwner')} {locale}>
          {#snippet control(a)}<select {...a} name="confirmationOwner">
              <option value="mycel" selected={feed?.confirmationOwner !== 'external'}
                >{t('admin.shell.brand')}</option
              >
              <option value="external" selected={feed?.confirmationOwner === 'external'}
                >Mailchimp</option
              >
            </select>{/snippet}
        </Field>
        <Field id="{id}-operation" label={t('admin.mailchimp.operation')} {locale}>
          {#snippet control(a)}<select {...a} name="operation">
              <option
                value="subscribe"
                selected={!feed?.operation || feed.operation === 'subscribe'}
                >{t('admin.mailchimp.subscribe')}</option
              >
              <option value="profile" selected={feed?.operation === 'profile'}
                >{t('admin.mailchimp.profile')}</option
              >
              <option value="resubscribe" selected={feed?.operation === 'resubscribe'}
                >{t('admin.mailchimp.resubscribe')}</option
              >
            </select>{/snippet}
        </Field>
        <p class="ui-hint">{t('admin.mailchimp.mappingHelp')}</p>
        <Field id="{id}-mapping" label={t('admin.forms.mapping')} {locale}
          >{#snippet control(a)}<textarea {...a} name="mapping" rows="4"
              >{feed?.mapping.map((m) => `${m.fieldId}=${m.target}`).join('\n') ??
                'email=email'}</textarea
            >{/snippet}</Field
        >
        <Condition
          scope={id}
          prefix="when"
          label={t('admin.forms.condition')}
          {locale}
          fields={form.fields}
          value={feed?.when}
        />
        <Actions
          ><Button name="command" value="feed" disabled={!editable}>{t('admin.forms.save')}</Button
          >{#if feed}<Button name="command" value="removeFeed" disabled={!editable} formnovalidate
              >{t('admin.forms.remove')}</Button
            >{/if}</Actions
        >
      </form>
    </Fold>
  {/each}
</Section>
