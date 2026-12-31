<!-- An event's when and where, between the lead and the hero image, where the public page
     shows them, and how to register (ADR 022 rule 3): one choice of nothing, a form or a link.
     The address shows beside a link only and the closing time beside either; a browser without
     `:has()` shows both, and the save reads only what the choice uses. The times are the site's
     wall clock: the hint names its zone, also for an operator with a zone of their own. -->
<script lang="ts">
  import { Field, Fieldset } from '#lib/admin/ui/index.js';
  import { page } from '$app/state';
  import type { RegistrationChoices } from '#lib/server/events/registration.js';
  import { fill, ui } from '../../../i18n/index.js';

  let {
    locale,
    work,
    zone,
    v,
    registration,
  }: {
    /** The admin's language. */
    locale: string;
    /** The content locale the form shows; the place is per locale. */
    work: string;
    /** The site's time zone, which the times are in. */
    zone: string;
    /** The form's value of a field, as the edit page reads it. */
    v: (name: string) => string;
    /** The forms to choose from and how many registered; null off an event page. */
    registration: RegistrationChoices | null;
  } = $props();
  const t = $derived(ui(locale));
  const chosen = $derived(v('eventRegistration'));
  // A saved form that is no longer offered (or not to this operator) stays the choice until
  // someone picks another; the save says when it cannot be used.
  const forms = $derived([
    ...(registration?.forms ?? []),
    ...(chosen && chosen !== 'link' && !registration?.forms.some((f) => f.id === chosen)
      ? [{ id: chosen, label: chosen }]
      : []),
  ]);
  const participants = $derived(registration?.participants);
</script>

<Fieldset legend={t('admin.content.event.title')}>
  <Field
    id="eventStartsAt"
    name="eventStartsAt"
    type="datetime-local"
    label={t('admin.content.event.startsAt')}
    hint={`${t('admin.content.event.zone')} ${zone}`}
    {locale}
    value={v('eventStartsAt')}
  />
  <Field
    id="eventEndsAt"
    name="eventEndsAt"
    type="datetime-local"
    label={t('admin.content.event.endsAt')}
    {locale}
    value={v('eventEndsAt')}
  />
  <Field
    id="eventLocation.{work}"
    name="eventLocation.{work}"
    label="{t('admin.content.event.location')} ({work})"
    hint={t('admin.content.event.locationHint')}
    {locale}
    maxlength={500}
    lang={work}
    value={v(`eventLocation.${work}`)}
  />
  <Field
    id="eventOnlineUrl"
    name="eventOnlineUrl"
    type="url"
    label={t('admin.content.event.onlineUrl')}
    hint={t('admin.content.event.onlineUrlHint')}
    {locale}
    maxlength={2048}
    value={v('eventOnlineUrl')}
  />
  <div class="registration ui-fields">
    <Field
      id="eventRegistration"
      label={t('admin.content.event.registration')}
      hint={t('admin.content.event.registrationHint')}
      {locale}
    >
      {#snippet control(attrs)}
        <select {...attrs} name="eventRegistration">
          <option value="" selected={!chosen}>{t('admin.content.event.registrationNone')}</option>
          {#each forms as form (form.id)}
            <option value={form.id} selected={chosen === form.id}
              >{fill(t('admin.content.event.registrationForm'), { name: form.label })}</option
            >
          {/each}
          <option value="link" selected={chosen === 'link'}
            >{t('admin.content.event.registrationLink')}</option
          >
        </select>
      {/snippet}
    </Field>
    {#if participants && participants.formId === chosen}
      <p>
        <a href="/admin/{page.params.tenant}/forms/{participants.formId}/submissions"
          >{participants.total === 1
            ? t('admin.content.event.participantsOne')
            : fill(t('admin.content.event.participants'), {
                count: String(participants.total),
              })}</a
        >
      </p>
    {/if}
    <div class="for-link">
      <Field
        id="eventRegistrationUrl"
        name="eventRegistrationUrl"
        type="url"
        label={t('admin.content.event.registrationUrl')}
        {locale}
        maxlength={2048}
        value={v('eventRegistrationUrl')}
      />
    </div>
    <div class="for-any">
      <Field
        id="eventRegistrationClosesAt"
        name="eventRegistrationClosesAt"
        type="datetime-local"
        label={t('admin.content.event.registrationCloses')}
        hint={t('admin.content.event.registrationClosesHint')}
        {locale}
        value={v('eventRegistrationClosesAt')}
      />
    </div>
  </div>
</Fieldset>

<style>
  .registration:has(option[value='link']:not(:checked)) .for-link,
  .registration:has(option[value='']:checked) .for-any {
    display: none;
  }
</style>
