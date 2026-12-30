<!-- Following a section or a podcast by mail, under its own form: with `mailing:send` the signup form,
     the switch and a test to yourself; without it the state to read and who can change it. Both
     screens say the same thing about another kind of item, so only the words differ. Rejected: a
     panel per screen, two places for one send decision. -->
<script lang="ts">
  import { page } from '$app/state';
  import NotSending from '#lib/admin/email-preview/NotSending.svelte';
  import { formatWhen } from '#lib/admin/format.js';
  import { Actions, Button, Checkbox, Notice, Section, Select } from '#lib/admin/ui/index.js';
  import type { FollowPanel } from '#lib/server/mail/follow.js';
  import { fill, plural, refusalCopy, ui } from '../../../i18n/index.js';
  import type { FollowPosted } from './posted.js';

  let {
    kind,
    panel,
    posted,
    off = false,
    locale,
    timeZone,
  }: {
    kind: 'section' | 'podcast';
    panel: FollowPanel;
    posted: FollowPosted | null;
    /** The podcast is off, so nobody is mailed and the form shows nowhere. */
    off?: boolean;
    locale: string;
    timeZone: string;
  } = $props();
  const t = $derived(ui(locale));
  const COPY = {
    section: {
      intro: 'admin.follow.intro',
      notSending: 'admin.follow.notSending',
      enabled: 'admin.follow.enabled',
      'enabled.hint': 'admin.follow.enabled.hint',
      confirm: 'admin.follow.confirm',
      'test.intro': 'admin.follow.test.intro',
      'test.item': 'admin.follow.test.item',
      notMailable: 'admin.follow.refused.notMailable',
    },
    podcast: {
      intro: 'admin.follow.podcast.intro',
      notSending: 'admin.follow.podcast.notSending',
      enabled: 'admin.follow.podcast.enabled',
      'enabled.hint': 'admin.follow.podcast.enabled.hint',
      confirm: 'admin.follow.podcast.confirm',
      'test.intro': 'admin.follow.podcast.test.intro',
      'test.item': 'admin.follow.podcast.test.item',
      notMailable: 'admin.follow.podcast.notMailable',
    },
  } as const;
  const copy = $derived(COPY[kind]);
  const value = (key: string, initial = '') => posted?.values?.[key] ?? initial;
  const followOn = $derived(
    posted?.values ? posted.values['enabled'] === 'on' : !!panel.follow?.enabled
  );
  const followList = $derived(
    panel.forms.find((f) => f.value === value('formId', panel.follow?.formId))?.label ?? ''
  );
  const at = (iso: string) => formatWhen(iso, { locale, zone: timeZone, relative: false });
</script>

<Section id="follow-by-mail" title={t('admin.follow.title')} intro={t(copy['intro'])} {locale}>
  {#if posted?.confirm}
    <Notice tone="warning">{fill(t(copy['confirm']), { list: followList })}</Notice>
  {:else if posted?.error}
    <Notice tone="error"
      >{posted.error === 'admin.follow.refused.notMailable'
        ? t(copy.notMailable)
        : refusalCopy(t, posted)}</Notice
    >
  {:else if page.url.searchParams.has('followSaved')}
    <Notice tone="success">{t('admin.follow.saved')}</Notice>
  {:else if page.url.searchParams.has('followTested')}
    <Notice tone="success">{t('admin.follow.tested')}</Notice>
  {/if}
  <NotSending why={panel.blocked} means={copy.notSending} {locale} />
  {#if off}<Notice tone="info" live={false}>{t('admin.follow.podcast.off')}</Notice>{/if}
  {#if panel.follow}
    {@const f = panel.follow}
    <p>
      {#if f.enabled && f.enabledSince}
        {@const since = at(f.enabledSince)}
        {t('admin.follow.state.on')} <time datetime={since.iso}>{since.text}</time>.
      {:else}
        {t('admin.follow.state.off')}
      {/if}
      {f.form}: {plural(t, 'admin.follow.followers', f.followers)}.
    </p>
    {#if f.latest}
      {@const latestAt = at(f.latest.at)}
      <p>
        {t('admin.follow.latest')}: {f.latest.title},
        <time datetime={latestAt.iso}>{latestAt.text}</time>{#if f.latest.skipped}, {t(
            `admin.follow.skipped.${f.latest.skipped}`
          )}{/if}.
        {#if f.latest.href}<a href={f.latest.href}>{t('admin.follow.latest.view')}</a>{/if}
      </p>
    {/if}
  {:else}
    <p>{t('admin.follow.state.none')}</p>
  {/if}
  {#if !panel.canSend}
    <p>{t('admin.follow.readOnly')}</p>
  {:else if !panel.forms.length}
    <Notice tone="info">{t('admin.follow.noForms')}</Notice>
  {:else}
    <form method="post" action="?/follow" class="ui-fields">
      {#if posted?.confirm}<input type="hidden" name="confirmed" value="1" />{/if}
      <Select
        id="follow-form"
        name="formId"
        label={t('admin.follow.form')}
        hint={t('admin.follow.form.hint')}
        {locale}
        options={[{ value: '', label: t('admin.follow.form.none') }, ...panel.forms]}
        value={value('formId', panel.follow?.formId ?? '')}
      />
      <Checkbox
        id="follow-enabled"
        name="enabled"
        label={t(copy['enabled'])}
        hint={t(copy['enabled.hint'])}
        checked={followOn}
      />
      <Actions stack
        ><Button>{t(posted?.confirm ? 'admin.follow.turnOn' : 'admin.follow.save')}</Button
        ></Actions
      >
    </form>
    {#if panel.follow && panel.articles.length}
      <h3>{t('admin.follow.test')}</h3>
      <p>{t(copy['test.intro'])}</p>
      <form method="post" action="?/followTest" class="ui-fields">
        <Select
          id="follow-test-item"
          name="itemId"
          label={t(copy['test.item'])}
          {locale}
          options={panel.articles}
          value={panel.articles[0]?.value ?? ''}
        />
        <Actions stack><Button variant="secondary">{t('admin.follow.test.send')}</Button></Actions>
      </form>
    {/if}
  {/if}
</Section>
