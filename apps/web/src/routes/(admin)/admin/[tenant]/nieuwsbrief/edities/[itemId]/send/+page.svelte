<!-- A native confirmation page says exactly what will happen before the single send action. -->
<script lang="ts">
  import { Button, Actions, Notice, Choices } from '#lib/admin/ui/index.js';
  import { fill, ui } from '../../../../../../../../i18n/index.js';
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
  {#if data.ready && !data.last}
    <p>
      {fill(
        t(
          data.web
            ? 'admin.newsletter.overview.confirmWeb'
            : 'admin.newsletter.overview.confirmMail'
        ),
        { n: String(data.recipients), list: data.label, subject: data.subject }
      )}
    </p>
    <form method="post" action="?/send&locale={encodeURIComponent(data.work)}">
      <input type="hidden" name="locale" value={data.work} />
      <input type="hidden" name="revisionId" value={data.revisionId} />
      <Choices
        id="send-locales"
        name="locales"
        type="checkbox"
        legend={t('admin.email.send.locales')}
        locale={data.locale}
        options={data.choices.map((c) => ({ value: c.locale, label: `${c.locale}: ${c.subject}` }))}
        selected={data.choices.map((c) => c.locale)}
      />
      <Actions stack>
        <Button type="submit"
          >{t(
            data.web ? 'admin.newsletter.overview.sendWeb' : 'admin.newsletter.overview.sendMail'
          )}</Button
        >
        <Button variant="secondary" href={back}>{t('admin.email.send.cancel')}</Button>
      </Actions>
    </form>
  {:else}
    <Notice tone="warning"><p>{t('admin.newsletter.overview.blocked')}</p></Notice>
  {/if}
</main>
