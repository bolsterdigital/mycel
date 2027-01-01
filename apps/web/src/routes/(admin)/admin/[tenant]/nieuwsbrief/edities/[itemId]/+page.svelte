<!-- A compact checklist and independent native forms for an edition. The preview is from the
     existing sandboxed mail frame; a narrow page has the ordinary preview link instead. -->
<script lang="ts">
  import { formatFull } from '#lib/admin/format.js';
  import { editionWorkspacePath } from '#lib/editor/edition/path.js';
  import { enhance } from '$app/forms';
  import { onMount, tick } from 'svelte';
  import NotSending from '#lib/admin/email-preview/NotSending.svelte';
  import AdminScript from '#lib/admin/trusted/AdminScript.svelte';
  import { Actions, Button, Field, Select, Notice, Fold } from '#lib/admin/ui/index.js';
  import { fill, plural, ui } from '../../../../../../../i18n/index.js';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
  const t = $derived(ui(data.locale));
  const base = $derived(`/admin/${data.tenant.slug}/nieuwsbrief/edities`);
  const here = $derived(`${base}/${data.item.id}`);
  const editor = $derived(
    `${editionWorkspacePath(data.tenant.slug, data.item.id)}?locale=${encodeURIComponent(data.work)}`
  );
  const preview = $derived(
    `/admin/${data.tenant.slug}/content/${data.item.id}/email?${new URLSearchParams({ locale: data.work, ...(data.last ? { edition: data.last.id } : {}) })}`
  );
  // Invalidation after a panel save updates page data, but the browser only navigates the
  // existing frame when its URL changes. A sent edition already identifies its frozen mail.
  const frame = $derived(
    data.last ? data.frame : `${data.frame}&v=${encodeURIComponent(data.revisionId)}`
  );
  const steps = $derived([
    {
      id: 'recipients',
      label: 'admin.newsletter.overview.recipients',
      done: !!data.selected && (data.recipients ?? 0) > 0,
    },
    { id: 'subject', label: 'admin.newsletter.overview.subject', done: !!data.subject },
    { id: 'intro', label: 'admin.newsletter.overview.intro', done: !!data.lead },
    { id: 'web', label: 'admin.newsletter.overview.web', done: !!data.title && !!data.item.slug },
    { id: 'sender', label: 'admin.newsletter.overview.sender', done: !!data.sender },
    { id: 'send', label: 'admin.newsletter.overview.send', done: !!data.last },
  ] as const);
  // Where the installation sends no newsletters there is no sender to set up and no send to work
  // towards: the checklist keeps what can be done, and a note above it says why.
  const notOffered = $derived(data.siteRefusal === 'not-offered');
  const panels = $derived(
    steps.filter((p) => !notOffered || (p.id !== 'sender' && p.id !== 'send'))
  );
  const next = $derived(panels.find((p) => !p.done && p.id !== 'intro'));
  const scheduled = $derived(data.schedule && !data.schedule.failure);
  const scheduleTime = $derived(
    data.schedule
      ? formatFull(data.schedule.at, {
          locale: data.locale,
          zone: data.scheduleZone,
          weekday: true,
        })
      : ''
  );
  const saved = $derived(form && 'saved' in form ? form.saved : null);
  const failure = $derived(form && 'panel' in form ? form : null);
  type PanelDraft = { values: Record<string, string>; version: number };
  let drafts = $state<Record<string, PanelDraft>>({});
  let pending = $state<string[]>([]);
  let enhanced = $state(false);
  let saveErrors = $state<string[]>([]);
  const value = (panel: string, name: string, fallback: string) =>
    drafts[panel]?.values[name] ??
    (failure?.panel === panel ? failure.posted[name] : undefined) ??
    fallback;
  const baseRevision = (panel: string) =>
    drafts[panel]?.values.baseRevisionId ??
    (failure?.panel === panel && 'latestRevisionId' in failure
      ? failure.latestRevisionId
      : undefined) ??
    data.revisionId;
  const editable = $derived(data.canWrite && !data.last);
  function mark(event: Event, panel: string) {
    const form = event.currentTarget as HTMLFormElement;
    const values = Object.fromEntries([...new FormData(form)].map(([key, v]) => [key, String(v)]));
    const previous = drafts[panel];
    values.baseRevisionId = baseRevision(panel);
    if (previous?.values.baseSlug) values.baseSlug = previous.values.baseSlug;
    drafts = { ...drafts, [panel]: { values, version: (previous?.version ?? 0) + 1 } };
  }
  function blur(event: FocusEvent, panel: string) {
    const form = event.currentTarget as HTMLFormElement;
    // Clicking the panel's submit button already posts it, so do not post twice.
    if (event.relatedTarget instanceof HTMLButtonElement && form.contains(event.relatedTarget))
      return;
    if (
      drafts[panel] &&
      !pending.includes(panel) &&
      failure?.panel !== panel &&
      !saveErrors.includes(panel) &&
      form.checkValidity()
    )
      form.requestSubmit();
  }
  const save: NonNullable<Parameters<typeof enhance>[1]> = ({ formData, formElement, cancel }) => {
    const panel = String(formData.get('panel'));
    if (pending.includes(panel)) {
      cancel();
      return;
    }
    const submitted = drafts[panel]?.version;
    formData.set('baseRevisionId', baseRevision(panel));
    if (drafts[panel]?.values.baseSlug) formData.set('baseSlug', drafts[panel].values.baseSlug);
    pending = [...pending, panel];
    saveErrors = saveErrors.filter((p) => p !== panel);
    return async ({ result, update }) => {
      if (result.type === 'error') {
        saveErrors = [...saveErrors, panel];
        pending = pending.filter((p) => p !== panel);
        return;
      }
      const focused = document.activeElement;
      const focusedId =
        focused instanceof HTMLElement && formElement.contains(focused) ? focused.id : '';
      await update({ reset: false });
      const current = drafts[panel];
      if (result.type === 'success') {
        if (current?.version === submitted) {
          const { [panel]: _saved, ...remaining } = drafts;
          drafts = remaining;
        } else if (current && typeof result.data?.revisionId === 'string') {
          // New typing while the save was in flight is based on the revision just stored.
          drafts = {
            ...drafts,
            [panel]: {
              ...current,
              values: {
                ...current.values,
                baseRevisionId: result.data.revisionId,
                ...(typeof result.data.slug === 'string' ? { baseSlug: result.data.slug } : {}),
              },
            },
          };
        }
      } else if (
        result.type === 'failure' &&
        current &&
        typeof result.data?.latestRevisionId === 'string'
      ) {
        // Keep typed values and put the current revision beside them. A deliberate save resolves
        // the conflict; blur must never do so on behalf of the operator.
        drafts = {
          ...drafts,
          [panel]: {
            ...current,
            values: { ...current.values, baseRevisionId: result.data.latestRevisionId },
          },
        };
      }
      pending = pending.filter((p) => p !== panel);
      await tick();
      if (focusedId && document.activeElement === document.body)
        document.getElementById(focusedId)?.focus({ preventScroll: true });
      if (
        result.type === 'success' &&
        drafts[panel] &&
        !formElement.contains(document.activeElement) &&
        formElement.checkValidity()
      )
        formElement.requestSubmit();
    };
  };
  onMount(() => {
    enhanced = true;
    const warn = (event: BeforeUnloadEvent) => {
      if (Object.keys(drafts).length || pending.length) event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  });
</script>

<svelte:head
  ><title>{data.title || t('admin.content.untitled')} · {t('admin.newsletter.title')}</title
  ><AdminScript src="/_admin/leave.js" /></svelte:head
>
<main class="page admin edition-overview" data-autosave-ready={enhanced ? 'true' : undefined}>
  <p><a href={base}>{t('admin.newsletter.nav.editions')}</a></p>
  <header class="edition-heading">
    <div>
      <h1>{data.title || t('admin.content.untitled')}</h1>
      <p>
        {t(
          data.last
            ? 'admin.newsletter.editions.view.sent'
            : scheduled
              ? 'admin.newsletter.editions.view.scheduled'
              : 'admin.newsletter.overview.draft'
        )}
      </p>
    </div>
    <Actions stack>
      <Button href={editor}>{t('admin.newsletter.overview.compose')} →</Button>
      {#if data.canWrite && data.last}<form method="post" action="?/duplicate">
          <Button variant="secondary">{t('admin.newsletter.overview.duplicate')}</Button>
        </form>{/if}
    </Actions>
  </header>
  {#if data.locales.length > 1}<nav
      aria-label={t('admin.email.preview.locales')}
      class="edition-locales"
    >
      {#each data.locales as locale (locale)}<a
          href="{here}?locale={encodeURIComponent(locale)}"
          aria-current={locale === data.work ? 'page' : undefined}>{locale}</a
        >{/each}
    </nav>{/if}
  {#if data.last}<Notice tone="success"
      ><p>
        {plural(t, 'admin.newsletter.overview.sentSummary', data.last.recipients)}
      </p>
      {#if !data.last.completedAt}<p>
          {t('admin.email.sent.delivering')}
          {#if data.dailyMax && data.last.recipients > data.dailyMax}
            {fill(t('admin.email.spread'), { n: data.dailyMax.toLocaleString(data.locale) })}
          {/if}
        </p>{/if}
      {#if data.last.skipped}<p>
          {plural(t, 'admin.email.skipped.sent', data.last.skipped)}
        </p>{/if}
      <p>{t('admin.email.edition.hint')}</p></Notice
    >{/if}
  {#if data.schedule?.failure}
    <Notice tone="warning"
      ><p>{t(`admin.newsletter.schedule.failure.${data.schedule.failure}`)}</p></Notice
    >
  {:else if scheduled}
    <Notice tone="success"
      ><p>
        {fill(t('admin.newsletter.schedule.planned'), {
          at: scheduleTime,
          zone: data.scheduleZone,
        })}
      </p>
      <p>{t('admin.newsletter.schedule.latest')}</p>
      {#if !data.canWithdraw}<p>{t('admin.newsletter.schedule.write')}</p>{/if}</Notice
    >
  {/if}
  {#if form && 'withdrawn' in form && form.withdrawn}<Notice tone="success"
      ><p>{t('admin.newsletter.schedule.withdrawn')}</p></Notice
    >{/if}
  {#if notOffered && !data.last}<NotSending
      why="admin.email.refused.notOffered"
      locale={data.locale}
    />{/if}
  <section class="edition-checklist" aria-labelledby="edition-checklist-title">
    <h2 id="edition-checklist-title">{t('admin.newsletter.overview.progress')}</h2>
    <ul>
      {#each panels as panel (panel.id)}<li>
          <a href="#{panel.id}"
            ><span aria-hidden="true">{panel.done ? '✓' : '!'}</span>
            {t(panel.label)}<span class="ui-visually-hidden"
              >{t(
                panel.done
                  ? 'admin.newsletter.overview.complete'
                  : 'admin.newsletter.overview.incomplete'
              )}</span
            ></a
          >
        </li>{/each}
    </ul>
    {#if next && !data.last}<p>
        {t('admin.newsletter.overview.next')} <a href="#{next.id}">{t(next.label)}</a>
      </p>{/if}
  </section>
  <div class="edition-columns">
    <div class="edition-panels">
      <section id="recipients" aria-labelledby="recipients-heading">
        <h2 id="recipients-heading">{t('admin.newsletter.overview.recipients')}</h2>
        {#if editable}
          <form
            method="post"
            action="?/save#recipients"
            use:enhance={save}
            oninput={(e) => mark(e, 'recipients')}
            onfocusout={(e) => blur(e, 'recipients')}
          >
            {@render hidden('recipients')}
            <Select
              id="edition-list"
              name="list"
              label={t('admin.email.field.list')}
              locale={data.locale}
              value={value('recipients', 'list', data.selected)}
              options={[
                { value: '', label: t('admin.newsletter.overview.chooseList') },
                ...data.lists,
              ].map((l) => ({ value: 'value' in l ? l.value : l.id, label: l.label }))}
            />
            {@render feedback('recipients')}<Button type="submit" variant="secondary"
              >{t('admin.content.edit.save')}</Button
            >
          </form>
        {:else}<p>{data.label || t('admin.newsletter.overview.chooseList')}</p>{/if}
        {#if data.recipients !== null}<p>
            {plural(t, 'admin.newsletter.overview.count', data.recipients)}
          </p>{/if}
        {#if data.skipped && !data.last}<p>
            {plural(t, 'admin.newsletter.overview.skipped', data.skipped)}
          </p>{/if}
      </section>
      <section id="subject" aria-labelledby="subject-heading">
        <h2 id="subject-heading">{t('admin.newsletter.overview.subject')}</h2>
        {#if editable}<form
            method="post"
            action="?/save#subject"
            use:enhance={save}
            oninput={(e) => mark(e, 'subject')}
            onfocusout={(e) => blur(e, 'subject')}
          >
            {@render hidden('subject')}
            <Field
              id="edition-subject"
              name="subject"
              label={t('admin.email.field.subject')}
              locale={data.locale}
              maxlength={200}
              value={value('subject', 'subject', data.subject)}
            />
            <Field
              id="edition-preheader"
              name="preheader"
              label={t('admin.newsletter.overview.preheader')}
              locale={data.locale}
              maxlength={150}
              value={value('subject', 'preheader', data.preheader)}
              hint={t('admin.newsletter.overview.preheaderHint')}
              hintInline
            />
            {@render feedback('subject')}<Button type="submit" variant="secondary"
              >{t('admin.content.edit.save')}</Button
            >
          </form>{:else}<p>{data.subject}</p>{/if}
        <div class="edition-inbox">
          <strong>{data.subject || t('admin.newsletter.overview.subject')}</strong><span
            >{data.previewLine}</span
          >
        </div>
      </section>
      <section id="intro" aria-labelledby="intro-heading">
        <h2 id="intro-heading">{t('admin.newsletter.overview.intro')}</h2>
        {#if data.canWrite}<form
            method="post"
            action="?/save#intro"
            use:enhance={save}
            oninput={(e) => mark(e, 'intro')}
            onfocusout={(e) => blur(e, 'intro')}
          >
            {@render hidden('intro')}
            <Field
              id="edition-lead"
              label={t('admin.newsletter.overview.intro')}
              locale={data.locale}
            >
              {#snippet control(attrs)}<textarea
                  {...attrs}
                  name="lead"
                  rows="4"
                  value={value('intro', 'lead', data.lead)}
                ></textarea>{/snippet}
            </Field>
            {@render feedback('intro')}<Button type="submit" variant="secondary"
              >{t('admin.content.edit.save')}</Button
            >
          </form>{:else}<p>{data.lead}</p>{/if}
      </section>
      <section id="web" aria-labelledby="web-heading">
        <h2 id="web-heading">{t('admin.newsletter.overview.web')}</h2>
        {#if data.canWrite}<form
            method="post"
            action="?/save#web"
            use:enhance={save}
            oninput={(e) => mark(e, 'web')}
            onfocusout={(e) => blur(e, 'web')}
          >
            {@render hidden('web')}<input
              type="hidden"
              name="baseSlug"
              value={value('web', 'baseSlug', data.item.slug)}
            />
            <Field
              id="edition-title"
              name="title"
              label={t('admin.newsletter.overview.webTitle')}
              locale={data.locale}
              maxlength={200}
              required
              value={value('web', 'title', data.title)}
            />
            <Field
              id="edition-slug"
              name="slug"
              label={t('admin.newsletter.overview.slug')}
              locale={data.locale}
              value={value('web', 'slug', data.item.slug)}
              required
            />
            {#if !data.last}
              <Select
                id="edition-web"
                name="web"
                label={t('admin.newsletter.overview.web')}
                locale={data.locale}
                value={value('web', 'web', String(data.web))}
                options={[
                  { value: 'true', label: t('admin.newsletter.overview.webAndMail') },
                  { value: 'false', label: t('admin.newsletter.overview.mailOnly') },
                ]}
              />
            {:else}<p>
                {t(
                  data.web
                    ? 'admin.newsletter.overview.webAndMail'
                    : 'admin.newsletter.overview.mailOnly'
                )}
              </p>{/if}
            {@render feedback('web')}<Button type="submit" variant="secondary"
              >{t('admin.content.edit.save')}</Button
            >
          </form>{:else}<p>{data.title}</p>
          <p>{data.item.slug}</p>{/if}
      </section>
      {#if !notOffered}<section id="sender" aria-label={t('admin.newsletter.overview.sender')}>
          <Fold
            label={t('admin.newsletter.overview.sender')}
            current={data.from || undefined}
            open={!data.sender}
          >
            {#if data.sender}
              <p>
                {fill(t('admin.newsletter.overview.replies'), {
                  replyTo: data.replyTo ?? data.sender,
                })}
              </p>
              {#if data.canSetSender}<p>
                  <a href="/admin/{data.tenant.slug}/nieuwsbrief/instellingen"
                    >{t('admin.newsletter.overview.senderChange')}</a
                  >
                </p>{/if}
            {:else}
              <p>{t('admin.newsletter.overview.senderMissing')}</p>
              <p>
                <a href="/admin/{data.tenant.slug}/domeinen#sending-domain"
                  >{t('admin.newsletter.overview.senderSetUp')}</a
                >
              </p>
            {/if}
          </Fold>
        </section>{/if}
      <section id="send" aria-labelledby="send-heading">
        <h2 id="send-heading">{t('admin.newsletter.overview.send')}</h2>
        {#if form && 'tested' in form && form.tested}<Notice tone="success"
            ><p>{t('admin.email.outcome.tested')}</p></Notice
          >{/if}
        {#if form && 'copy' in form && form.copy}<Notice tone="error"><p>{t(form.copy)}</p></Notice
          >{/if}
        {#if !data.ready && !data.last && !notOffered}<p class="ui-hint">
            {t('admin.newsletter.overview.blocked')}
          </p>{/if}
        <Actions stack>
          <Button href={preview} variant="secondary">{t('admin.email.preview')}</Button>
          {#if data.canTest && !data.last && data.selected && data.subject && !data.issues.length}<form
              method="post"
              action="?/test"
            >
              <input type="hidden" name="locale" value={data.work} /><Button variant="secondary"
                >{t('admin.email.test')}</Button
              >
            </form>{/if}
          {#if data.canSend && data.ready && !data.last && !scheduled}<Button
              href="{here}/send?locale={encodeURIComponent(data.work)}"
              >{t('admin.newsletter.schedule.sendOrPlan')}…</Button
            >{/if}
          {#if scheduled && data.canWithdraw && data.schedule && Date.parse(data.schedule.at) > Date.now()}
            <form method="post" action="?/unschedule">
              <Button variant="secondary">{t('admin.newsletter.schedule.withdraw')}</Button>
            </form>
          {/if}
        </Actions>
      </section>
    </div>
    <aside class="edition-preview" aria-labelledby="edition-preview-heading">
      <h2 id="edition-preview-heading">{t('admin.email.preview')}</h2>
      <Actions
        ><Button variant={data.phone ? 'secondary' : 'primary'} href="{here}?locale={data.work}"
          >{t('admin.newsletter.overview.desktop')}</Button
        ><Button
          variant={data.phone ? 'primary' : 'secondary'}
          href="{here}?locale={data.work}&preview=phone"
          >{t('admin.newsletter.overview.phone')}</Button
        ></Actions
      >
      <iframe
        class:phone={data.phone}
        src={frame}
        title={t('admin.email.preview')}
        sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"
      ></iframe>
    </aside>
  </div>
</main>

{#snippet hidden(panel: string)}
  <input type="hidden" name="panel" value={panel} /><input
    type="hidden"
    name="baseRevisionId"
    value={baseRevision(panel)}
  /><input type="hidden" name="locale" value={data.work} />
{/snippet}
{#snippet feedback(panel: string)}
  {#if failure?.panel === panel}<Notice tone="error"
      ><p>{t(failure.error)}</p>
      {#if 'current' in failure && failure.current}<p>
          {t('admin.newsletter.overview.current')}: {failure.current}
        </p>{/if}</Notice
    >{/if}
  {#if saved === panel}<p class="ui-hint" role="status">
      {t('admin.newsletter.overview.saved')}
    </p>{/if}
  {#if saveErrors.includes(panel)}<Notice tone="error"
      ><p>{t('admin.newsletter.overview.saveError')}</p></Notice
    >{/if}{#if drafts[panel]}<p class="ui-hint">{t('admin.content.save.unsaved')}</p>{/if}
{/snippet}

<style>
  .edition-overview {
    max-inline-size: 88rem;
  }
  .edition-heading {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: start;
    gap: 1rem;
    margin-block: 1rem;
  }
  .edition-heading :global(.ui-actions-host) {
    flex: 0 1 22rem;
    min-inline-size: 0;
    max-inline-size: 100%;
  }
  h1 {
    line-height: 1.15;
    overflow-wrap: anywhere;
  }
  .edition-heading > div {
    min-inline-size: 0;
  }
  .edition-locales {
    display: flex;
    gap: 1rem;
    flex-wrap: wrap;
  }
  .edition-checklist {
    padding-block: 1rem;
    border-block-end: var(--border-width) solid var(--color-border);
  }
  .edition-checklist ul {
    display: flex;
    flex-wrap: wrap;
    list-style: none;
    padding: 0;
    gap: 0.6rem 1rem;
  }
  .edition-checklist a,
  .edition-locales a {
    text-decoration: underline;
  }
  .edition-columns {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 0.9fr);
    gap: 2rem;
    margin-block-start: 1rem;
    align-items: start;
  }
  .edition-panels {
    min-inline-size: 0;
  }
  .edition-panels section {
    border-block-end: var(--border-width) solid var(--color-border);
    padding-block: 1rem;
  }
  .edition-panels form {
    display: grid;
    gap: 0.75rem;
    min-inline-size: 0;
    justify-items: start;
  }
  .edition-panels form :global(.ui-field) {
    inline-size: 100%;
  }
  .edition-inbox {
    display: grid;
    gap: 0.25rem;
    background: var(--color-surface);
    border: var(--border-width) solid var(--color-border);
    border-radius: var(--radius);
    padding: 0.75rem;
    margin-block: 0.75rem;
    overflow-wrap: anywhere;
  }
  .edition-preview {
    position: sticky;
    inset-block-start: calc(var(--bar-covers, 0px) + 1rem);
    min-inline-size: 0;
  }
  iframe {
    display: block;
    inline-size: 100%;
    block-size: min(75dvh, 60rem);
    border: var(--border-width) solid var(--color-border);
    border-radius: var(--radius);
    margin-block-start: 0.75rem;
  }
  iframe.phone {
    max-inline-size: 22.5rem;
    margin-inline: auto;
  }
  @media (max-width: 60rem) {
    .edition-columns {
      grid-template-columns: minmax(0, 1fr);
    }
    .edition-preview {
      display: none;
    }
  }
</style>
