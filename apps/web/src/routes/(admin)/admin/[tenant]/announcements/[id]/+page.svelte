<!-- The form of one announcement bar: the preview on top, then where it leads, what it says and
     when it shows, in the order a visitor meets them. Every field but the first may stay empty; the
     line under it says what the bar then gets, with the real words and the real end. Above the
     buttons stands what putting it on the site does: when visitors see it, what becomes of the bar
     they see now, and why it would not show. The sentences are the server's; with
     `announcement-preview.js` they and the preview follow what is filled in, without it they are
     right after each save.
     A bar goes on only by "Put on the site"; Enter in a field saves a draft. After a conflict the
     fields hold what is saved now and the notice repeats what this editor had typed, as in the form
     of a menu item. -->
<script lang="ts">
  import { ANNOUNCEMENT_LIMITS } from '@mycel/core';
  import BarPreview from '#lib/admin/announcements/BarPreview.svelte';
  import { languageIn, LONG_TEXT, type BarFacts } from '#lib/admin/announcements/words.js';
  import TargetPicker from '#lib/admin/block-fields/TargetPicker.svelte';
  import {
    Actions,
    Button,
    ConfirmAction,
    Field,
    Fieldset,
    FormPage,
    Notice,
    Select,
  } from '#lib/admin/ui/index.js';
  import { fill, refusalCopy, ui } from '../../../../../../i18n/index.js';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
  const t = $derived(ui(data.locale));
  const home = $derived(`/admin/${data.tenant.slug}`);
  const base = $derived(`${home}/announcements`);
  const title = $derived(t(data.bar ? 'admin.announcement.edit' : 'admin.announcement.new'));
  const on = $derived(!!data.bar?.on);

  type Name = keyof typeof data.values;
  const posted = $derived(form && 'values' in form ? form.values : undefined);
  const values = $derived({ ...data.values, ...posted });
  const mine = $derived(form && 'mine' in form ? form.mine : undefined);
  const yours = $derived(
    mine ? [mine.url, mine.label, mine.text, mine.action].filter((v) => v.trim()).join(' · ') : null
  );
  const wrong = $derived(form && 'field' in form ? form.field : data.refused?.field);

  const max = (n: number) => ({ n, long: LONG_TEXT });
  // "Saved" alone could be read as "on the site", so a draft says that it is not.
  const done = $derived(data.done === 'saved' && !on ? 'draft' : data.done);
</script>

<svelte:head>
  <title>{title} · {data.tenant.name}</title>
</svelte:head>

{#snippet entry(
  name: Name,
  label: string,
  fallback: { fact?: keyof BarFacts; words: string | null },
  more: { hint?: string; inline?: boolean; size?: 's' | 'm' | 'l'; max?: number; moment?: boolean }
)}
  <Field
    id="bar-{name}"
    {label}
    locale={data.locale}
    hint={more.hint}
    hintInline={more.inline}
    size={more.size}
    invalid={wrong === name}
  >
    {#snippet control(attributes)}
      <input
        type={more.moment ? 'datetime-local' : 'text'}
        {name}
        maxlength={more.max}
        value={values[name]}
        {...attributes}
        aria-describedby={[attributes['aria-describedby'], `bar-${name}-default`]
          .filter(Boolean)
          .join(' ')}
      />
      <p class="ui-inherited" id="bar-{name}-default" data-fact={fallback.fact}>{fallback.words}</p>
    {/snippet}
  </Field>
{/snippet}

<FormPage
  {title}
  locale={data.locale}
  breadcrumb={[
    { label: data.tenant.name, href: home },
    { label: t('admin.campaign.title'), href: `${home}/campaigns` },
    { label: t('admin.announcement.title'), href: base },
    { label: title },
  ]}
  action={on || !data.canPublish ? '?/save' : '?/publish'}
  submit={t(
    on
      ? 'admin.announcement.save'
      : data.canPublish
        ? 'admin.announcement.publish'
        : 'admin.announcement.draft'
  )}
  second={!on && data.canPublish
    ? { label: t('admin.announcement.draft'), formaction: '?/save' }
    : undefined}
  cancel={{ href: base, label: t('admin.ui.cancel') }}
>
  {#snippet notices()}
    {#if form?.error}
      <Notice tone="error"
        >{refusalCopy(t, form)}
        {#if yours}{fill(t('admin.navigation.error.yours'), { text: yours })}{/if}</Notice
      >
    {:else if data.refused}
      <Notice tone="error"
        >{fill(t('admin.announcement.error.notOn'), { reason: t(data.refused.error) })}</Notice
      >
    {:else if done && !form}
      <Notice tone="success">{t(`admin.announcement.done.${done}`)}</Notice>
    {/if}
  {/snippet}
  {#snippet lead()}
    <BarPreview
      tenant={data.tenant.slug}
      bar={data.bar?.id ?? null}
      contentLocale={data.contentLocale}
      {values}
      locale={data.locale}
    />
  {/snippet}

  <input type="hidden" name="contentLocale" value={data.contentLocale} />
  <input type="hidden" name="baseVersion" value={data.bar?.version ?? ''} />
  <TargetPicker
    id="bar-target"
    choices="{home}/content/choices?locale={encodeURIComponent(data.contentLocale)}"
    locale={data.locale}
    refused={wrong === 'target'}
    label={t('admin.announcement.field.target')}
  >
    <Select
      id="bar-target"
      name="target"
      label={t('admin.announcement.field.target')}
      locale={data.locale}
      invalid={wrong === 'target'}
      value={values.target}
      options={[
        { value: '', label: t('admin.block.none') },
        { value: 'url', label: t('admin.block.target.url') },
        ...data.items.map((item) => ({ value: item.id, label: item.label })),
      ]}
    />
    <Field
      id="bar-url"
      name="url"
      label={t('admin.block.field.url')}
      hint={t('admin.navigation.field.url.hint')}
      hintInline
      locale={data.locale}
      invalid={wrong === 'target'}
      maxlength={2000}
      value={values.url}
    />
  </TargetPicker>

  <Fieldset
    legend={data.tenant.locales.length > 1
      ? fill(t('admin.announcement.field.words.in'), {
          language: languageIn(t, data.contentLocale),
        })
      : t('admin.announcement.field.words')}
  >
    {@render entry(
      'label',
      t('admin.announcement.field.label'),
      { fact: 'label', words: data.facts.label },
      {
        hint: fill(t('admin.announcement.field.label.hint'), max(ANNOUNCEMENT_LIMITS.label)),
        size: 'm',
        max: ANNOUNCEMENT_LIMITS.label,
      }
    )}
    {@render entry(
      'text',
      t('admin.announcement.field.text'),
      { fact: 'text', words: data.facts.text },
      {
        hint: fill(t('admin.announcement.field.text.hint'), max(ANNOUNCEMENT_LIMITS.text)),
        inline: true,
        max: ANNOUNCEMENT_LIMITS.text,
      }
    )}
    {@render entry(
      'action',
      t('admin.announcement.field.action'),
      { fact: 'action', words: data.facts.action },
      {
        hint: fill(t('admin.announcement.field.action.hint'), max(ANNOUNCEMENT_LIMITS.action)),
        size: 'm',
        max: ANNOUNCEMENT_LIMITS.action,
      }
    )}
  </Fieldset>

  <Fieldset
    legend={t('admin.announcement.field.period')}
    hint={data.namedZone ? `${t('admin.content.publication.zone')} ${data.namedZone}` : undefined}
  >
    {@render entry(
      'startsAt',
      t('admin.announcement.field.begin'),
      { words: t('admin.announcement.default.begin') },
      { size: 'm', moment: true }
    )}
    {@render entry(
      'endsAt',
      t('admin.announcement.field.end'),
      { fact: 'end', words: data.facts.end },
      { size: 'm', moment: true }
    )}
    <div aria-live="polite">
      {#each ['when', 'others'] as const as fact (fact)}
        <p data-fact={fact} hidden={!data.facts[fact]}>{data.facts[fact]}</p>
      {/each}
      <div data-fact-box hidden={!data.facts.warning}>
        <Notice tone="warning" live={false}><p data-fact="warning">{data.facts.warning}</p></Notice>
      </div>
    </div>
  </Fieldset>

  {#snippet after()}
    {#if data.bar}
      <form method="post">
        <input type="hidden" name="version" value={data.bar.version} />
        <Actions stack>
          {#if on && data.bar.state !== 'over'}
            <Button variant="secondary" formaction="?/unpublish"
              >{t('admin.announcement.unpublish')}</Button
            >
          {/if}
          <ConfirmAction
            label={t('admin.announcement.delete')}
            question={t('admin.announcement.delete.question')}
            confirm={t('admin.announcement.delete.confirm')}
            formaction="?/delete"
          />
        </Actions>
      </form>
    {/if}
  {/snippet}
</FormPage>
