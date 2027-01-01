<!-- A native confirmation page says exactly what will happen before anything is mailed. Scheduling
     is the form's own action and its first submit button, so Enter in any field plans and can
     never send; sending now is a button of its own. Rejected: a script that catches Enter, which
     leaves the page without JavaScript mailing the list. -->
<script lang="ts">
  import { Button, Actions, Notice, Choices, Field } from '#lib/admin/ui/index.js';
  import { fill, plural, ui } from '../../../../../../../../i18n/index.js';
  import type { PageProps } from './$types';
  let { data, form }: PageProps = $props();
  const t = $derived(ui(data.locale));
  const back = $derived(
    `/admin/${data.tenant.slug}/nieuwsbrief/edities/${data.item.id}?locale=${encodeURIComponent(data.work)}`
  );
</script>

<svelte:head><title>{t('admin.newsletter.overview.confirm')} · {data.title}</title></svelte:head>
<main class="page admin">
  <h1>{t('admin.newsletter.overview.confirm')}</h1>
  <p><a href={back}>{t('admin.newsletter.overview.back')}</a></p>
  {#if form?.copy}<Notice tone="error"><p>{t(form.copy)}</p></Notice>{/if}
  {#if data.ready && !data.last && (!data.schedule || data.schedule.failure)}
    <p>
      {plural(
        t,
        data.web ? 'admin.newsletter.overview.confirmWeb' : 'admin.newsletter.overview.confirmMail',
        data.recipients ?? 0,
        { list: data.label, subject: data.subject }
      )}
    </p>
    {#if data.from && data.sender}
      <p>
        {fill(t('admin.newsletter.settings.now'), {
          from: data.from,
          replyTo: data.replyTo ?? data.sender,
        })}
      </p>
    {/if}
    {#if data.skipped}<p>{plural(t, 'admin.newsletter.overview.skipped', data.skipped)}</p>{/if}
    {#if data.dailyMax && (data.recipients ?? 0) > data.dailyMax}
      <p>{fill(t('admin.email.spread'), { n: data.dailyMax.toLocaleString(data.locale) })}</p>
    {/if}
    <form method="post" action="?/schedule&locale={encodeURIComponent(data.work)}">
      <input type="hidden" name="locale" value={data.work} />
      <input type="hidden" name="revisionId" value={data.revisionId} />
      <Choices
        id="send-locales"
        name="locales"
        type="checkbox"
        legend={t('admin.email.send.locales')}
        locale={data.locale}
        options={data.choices.map((c) => ({ value: c.locale, label: `${c.locale}: ${c.subject}` }))}
        selected={form?.locales ?? data.choices.map((c) => c.locale)}
      />
      <Field
        id="schedule-date"
        name="date"
        type="date"
        locale={data.locale}
        label={t('admin.newsletter.schedule.date')}
        value={form?.date ?? ''}
      />
      <Field
        id="schedule-time"
        name="time"
        type="time"
        locale={data.locale}
        label={t('admin.newsletter.schedule.time')}
        value={form?.time ?? ''}
        hint={data.scheduleZone}
        hintInline
      />
      <p class="ui-hint">{t('admin.newsletter.schedule.latest')}</p>
      <Actions stack>
        <Button type="submit">{t('admin.newsletter.schedule.plan')}</Button>
        <Button
          variant="secondary"
          type="submit"
          formaction="?/send&locale={encodeURIComponent(data.work)}"
          >{t(
            data.web ? 'admin.newsletter.overview.sendWeb' : 'admin.newsletter.overview.sendMail'
          )}</Button
        >
        <Button variant="secondary" href={back}>{t('admin.email.send.cancel')}</Button>
      </Actions>
    </form>
  {:else}
    <Notice tone="warning"><p>{t(data.blocked ?? 'admin.newsletter.overview.blocked')}</p></Notice>
  {/if}
</main>
