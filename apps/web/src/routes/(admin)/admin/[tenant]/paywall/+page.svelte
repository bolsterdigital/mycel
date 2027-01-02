<!-- The paywall: one question with four answers, and under it only what the chosen answer needs.
     Beside each answer stands who can read the text, since a message that looks like a wall is not
     one (ADR 050 rule 11); only the last says "closed". Native radios and :has() switch the
     groups, so that works without JavaScript. Below the form: what is open and closed now, with the
     way to change it, and what a visitor's browser keeps, for the site's privacy statement.
     Rejected: a select for the four forms, which shows who can read only after the choice. -->
<script lang="ts">
  import { languageIn } from '#lib/admin/announcements/words.js';
  import {
    Choices,
    Field,
    Fieldset,
    MetaList,
    Notice,
    RowAction,
    SettingsPage,
    SettingsSection,
    Select,
  } from '#lib/admin/ui/index.js';
  import { PAYWALL_FORMS, type PaywallForm } from '@mycel/core';
  import { fill, plural, refusalCopy, ui } from '../../../../../i18n/index.js';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
  const t = $derived(ui(data.locale));
  const base = $derived(`/admin/${data.tenant.slug}`);
  const failed = $derived(form && 'error' in form ? form : null);
  const typed = $derived(failed as unknown as Record<string, string> | null);
  const value = (name: string, stored: string) => typed?.[name] ?? stored;
  const wrong = (field: string) =>
    failed && typed?.['field'] === field
      ? field === 'freeArticles'
        ? t('admin.paywall.free.invalid')
        : refusalCopy(t, failed)
      : undefined;
  const title = $derived(t('admin.nav.paywall'));
  // After a refusal the words belong to the language they were typed in.
  const language = $derived(value('contentLocale', data.contentLocale));
  const site = $derived(ui(language));
  const teaser = $derived(data.value.newArticles?.teaser ?? 'lead');
  const { subscription } = $derived(data.available);
  const words = (part: 'message' | 'wall') => ({
    title: value(`${part}-title`, data.value[part].title?.[language] ?? ''),
    body: value(`${part}-body`, data.value[part].body?.[language] ?? ''),
  });
  const legend = (part: 'message' | 'wall') =>
    data.tenant.locales.length > 1
      ? fill(t('admin.paywall.words.in'), {
          text: t(`admin.paywall.${part}`),
          language: languageIn(t, language),
        })
      : t(`admin.paywall.${part}`);
  const EXAMPLES = {
    message: { title: 'paywall.read.title', body: 'paywall.read.newsletter' },
    wall: { title: 'reader.gate.join.title', body: 'reader.gate.join.body' },
  } as const;
  const KEPT = ['month', 'closed', 'joined', 'paid'] as const;
</script>

{#snippet about(label: string, more: string)}
  <span class="ui-choice-about">
    <span>{label}</span>
    <span class="ui-hint">{more}</span>
  </span>
{/snippet}
{#snippet formLabel(o: { value: string; label: string })}
  {@render about(o.label, t(`admin.paywall.form.${o.value as PaywallForm}.about` as const))}
{/snippet}
{#snippet opensLabel(o: { value: string; label: string })}
  {@render about(
    o.label,
    t(`admin.paywall.opens.${o.value as 'newsletter' | 'subscription'}.about` as const)
  )}
{/snippet}
{#snippet levelLabel(o: { value: string; label: string })}
  {@render about(o.label, t(`admin.paywall.level.${o.value as 'members' | 'tier'}.about` as const))}
{/snippet}

{#snippet ownWords(part: 'message' | 'wall')}
  {@const own = words(part)}
  <Fieldset
    legend={legend(part)}
    collapsed={!(typed?.['field'] === 'title' || typed?.['field'] === 'body')}
    current={t(own.title || own.body ? 'admin.paywall.words.own' : 'admin.paywall.words.proposed')}
  >
    <Field
      id="paywall-{part}-title"
      name="{part}-title"
      maxlength={120}
      label={t('admin.paywall.words.title')}
      hint={fill(t('admin.paywall.words.title.hint'), { example: site(EXAMPLES[part].title) })}
      locale={data.locale}
      value={own.title}
    />
    <Field
      id="paywall-{part}-body"
      label={t('admin.paywall.words.body')}
      hint={fill(t('admin.paywall.words.body.hint'), { example: site(EXAMPLES[part].body) })}
      locale={data.locale}
    >
      {#snippet control(attributes)}<textarea
          {...attributes}
          name="{part}-body"
          rows="3"
          maxlength="500">{own.body}</textarea
        >{/snippet}
    </Field>
  </Fieldset>
{/snippet}

<svelte:head
  ><title>{failed ? `${t('error.prefix')} ` : ''}{title} · {data.tenant.name}</title></svelte:head
>
<SettingsPage {title} locale={data.locale} description={t('admin.paywall.intro')}>
  {#snippet notices()}
    {#if failed}
      <Notice tone="error" title={t('error.summary.title')}>
        <p>{wrong('freeArticles') ?? refusalCopy(t, failed)}</p>
      </Notice>
    {/if}
  {/snippet}

  <SettingsSection
    id="paywall"
    title={t('admin.paywall.section')}
    action="?/save"
    submit={t('admin.paywall.save')}
    saved={form && 'saved' in form ? t('admin.paywall.saved') : undefined}
    unsaved={t('admin.site.unsaved')}
  >
    <!-- After a conflict the form goes on from the version stored now, which the summary names. -->
    <input type="hidden" name="baseVersion" value={data.version} />
    <input type="hidden" name="contentLocale" value={language} />
    <div class="paywall">
      <Choices
        id="paywall-form"
        name="form"
        legend={t('admin.paywall.form')}
        locale={data.locale}
        required
        options={PAYWALL_FORMS.map((f) => ({ value: f, label: t(`admin.paywall.form.${f}`) }))}
        selected={[value('form', data.value.form)]}
        optionLabel={formLabel}
        error={wrong('form')}
      />

      <div class="only metered">
        <Field
          id="paywall-free"
          name="freeArticles"
          inputmode="numeric"
          autocomplete="off"
          maxlength={2}
          size="s"
          label={t('admin.paywall.free')}
          hint={t('admin.paywall.free.hint')}
          hintInline
          locale={data.locale}
          value={value('freeArticles', String(data.value.freeArticles))}
          error={wrong('freeArticles')}
        />
        <Choices
          id="paywall-opens"
          name="opensWith"
          legend={t('admin.paywall.opens')}
          locale={data.locale}
          options={(['newsletter', 'subscription'] as const).map((o) => ({
            value: o,
            label: t(`admin.paywall.opens.${o}`),
          }))}
          selected={[value('opensWith', data.value.opensWith)]}
          optionLabel={opensLabel}
          error={wrong('opensWith')}
        />
        {#if !subscription}
          <Notice live={false}>
            <p>{t('admin.paywall.noSubscription')}</p>
            <p><a href="{base}/access">{t('admin.paywall.toTiers')}</a></p>
          </Notice>
        {:else if !subscription.payable}
          <Notice tone="warning" live={false}><p>{t('admin.paywall.notPayable')}</p></Notice>
        {/if}
      </div>

      <div class="only hard">
        <Choices
          id="paywall-level"
          name="level"
          legend={t('admin.paywall.level')}
          locale={data.locale}
          options={(['members', 'tier'] as const)
            .filter((l) => l === 'members' || data.tiers.length)
            .map((l) => ({ value: l, label: t(`admin.paywall.level.${l}`) }))}
          selected={[value('level', data.value.newArticles?.level ?? 'members')]}
          optionLabel={levelLabel}
        />
        {#if data.tiers.length}
          <div class="tiers">
            <Choices
              id="paywall-tiers"
              name="tierIds"
              type="checkbox"
              legend={t('admin.paywall.tiers')}
              locale={data.locale}
              options={data.tiers.map((tier) => ({ value: tier.id, label: tier.name }))}
              selected={value('tierIds', (data.value.newArticles?.tierIds ?? []).join(',')).split(
                ','
              )}
              error={wrong('tierIds')}
            />
          </div>
        {/if}
        <p>
          {teaser === 'lead'
            ? t('admin.paywall.starts.lead')
            : fill(t('admin.paywall.starts.blocks'), { n: teaser.blocks })}
        </p>
      </div>

      {#if data.forms?.length}
        <Select
          id="paywall-newsletter"
          name="newsletterFormId"
          label={t('admin.paywall.newsletter')}
          hint={t('admin.paywall.newsletter.hint')}
          locale={data.locale}
          value={value('newsletterFormId', data.value.newsletterFormId ?? '')}
          options={[
            { value: '', label: t('admin.paywall.newsletter.none') },
            ...data.forms.map((f) => ({ value: f.id, label: f.name })),
          ]}
          error={wrong('newsletterFormId')}
        />
        {#if !data.available.newsletter}
          <Notice live={false}><p>{t('admin.paywall.newsletter.off')}</p></Notice>
        {/if}
      {:else if data.forms}
        <Notice live={false}>
          <p>{t('admin.paywall.newsletter.make')}</p>
          <p><a href="{base}/forms">{t('admin.paywall.toForms')}</a></p>
        </Notice>
      {/if}

      <div class="only soft">{@render ownWords('message')}</div>
      {@render ownWords('wall')}
    </div>
  </SettingsSection>

  <SettingsSection
    id="paywall-articles"
    title={t('admin.paywall.articles')}
    description={t('admin.paywall.articles.intro')}
  >
    <div class="articles">
      {#each ['open', 'closed'] as const as access (access)}
        <RowAction
          href="{base}/content?type=article&access={access}"
          title={plural(t, `admin.paywall.articles.${access}`, data.articles[access])}
          >{t(`admin.paywall.articles.${access}.about`)}</RowAction
        >
      {/each}
    </div>
    <p>
      {t('admin.paywall.articles.how')}
      {t(
        data.value.newArticles?.level === 'tier'
          ? 'admin.paywall.articles.how.tier'
          : 'admin.paywall.articles.how.members'
      )}
    </p>
  </SettingsSection>

  <SettingsSection
    id="paywall-privacy"
    title={t('admin.paywall.privacy')}
    description={t('admin.paywall.privacy.intro')}
  >
    <MetaList
      items={KEPT.map((kept) => ({
        term: t(`admin.paywall.privacy.${kept}`),
        value: t(`admin.paywall.privacy.${kept}.for`),
      }))}
    />
    <p class="key">{fill(t('admin.paywall.privacy.where'), { key: 'mycel-paywall:' })}</p>
  </SettingsSection>
</SettingsPage>

<style>
  .paywall,
  .only {
    display: grid;
    gap: var(--space-2);
    min-inline-size: 0;
  }
  .only,
  .tiers {
    display: none;
  }
  .paywall:has(:global(input[name='form'][value='metered']:checked)) > :is(.metered, .soft),
  .paywall:has(:global(input[name='form'][value='closable']:checked)) > .soft,
  .paywall:has(:global(input[name='form'][value='hard']:checked)) > .hard {
    display: grid;
  }
  .hard:has(:global(input[name='level'][value='tier']:checked)) > .tiers {
    display: block;
  }
  .paywall {
    container-type: inline-size;
  }
  /* Half a word at the end of a line reads badly. With the largest text on a phone a long word
     has no line to itself, so there it may break. */
  @container (min-width: 14rem) {
    .paywall :global(:is(.ui-choice-about, p)) {
      hyphens: none;
    }
  }
  /* The section is the card around these rows. */
  .articles {
    --row-inline: 0;
    margin-block: var(--space-1);
  }
  .key {
    overflow-wrap: anywhere;
  }
</style>
