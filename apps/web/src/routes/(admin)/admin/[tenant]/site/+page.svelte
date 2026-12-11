<!-- Site settings (#11 E) on the settings pattern (brief #56 § B): one subject per URL
     (`?section=`), so the sub-navigation works without JavaScript, and a form with its own save
     per section. The form actions carry the subject (`?section=theme&/theme`), so the page that
     answers a post shows the section that was saved. The contrast of each colour pair is
     recomputed as you pick; core checks it again on save.
     Brief #81 PR 3: General (what the site is called and in which languages, read-only until
     there is a use case to change it; its time zone, #88, with its own save), the look, AI assistance (moved from its own route) and
     usage, each subject shown only to a member who may open it. With JavaScript, a changed form
     says it is not saved yet and leaving asks first (static/_admin/unsaved.js).
     The subjects sit in the sidebar (#81-rest, #114: src/lib/admin/nav.ts), so this screen draws
     no sub-navigation of its own and only names its subject. The brand subject also picks the
     default image items inherit (#81-rest), and the theme whether articles open with a drop cap.
     API access (#101) is the site's API keys, moved from Members (lib/admin/ApiAccess.svelte).
     General also holds, for `tenant:admin` only, how long form submissions are kept and which
     Plausible site counts its pageviews and signups, and which managed integrations it places
     (lib/admin/integrations/). -->
<script lang="ts">
  import FacetSettings from '#lib/admin/vacancy-fields/FacetSettings.svelte';
  import {
    AI_USES,
    BUTTON_SHAPES,
    CARD_IMAGES,
    CARD_STYLES,
    CAPTION_FONTS,
    HEADING_CASES,
    CHROME_ROLES,
    DROP_CAPS,
    PAGE_TRANSITION_CHOICES,
    type SiteGeneral,
    FONT_KEYS,
    FONTS,
    MAX_READER_ACTIVITY_DAYS,
    MAX_SUBMISSION_RETENTION_MONTHS,
    MIN_SUBMISSION_RETENTION_MONTHS,
    SOCIAL_NETWORKS,
    THEME_MODES,
    THEME_ROLES,
    CAMPAIGN_THEME_ROLES,
  } from '@mycel/core';
  import {
    Actions,
    Button,
    Checkbox,
    Choices,
    ColorField,
    Field,
    Fieldset,
    FileDrop,
    MediaPicker,
    MetaList,
    Notice,
    Select,
    SettingsPage,
    SettingsSection,
    Table,
  } from '#lib/admin/ui/index.js';
  import ApiAccess from '#lib/admin/ApiAccess.svelte';
  import ChartColours from '#lib/admin/chart-colours/ChartColours.svelte';
  import { livePalette } from '#lib/admin/chart-colours/live-palette.js';
  import { SOCIAL_NAMES } from '#lib/components/social-icons.js';
  import IntegrationSettings from '#lib/admin/integrations/IntegrationSettings.svelte';
  import UsageList from '#lib/admin/UsageList.svelte';
  import { fill, plural, ui, type UiKey, refusalCopy } from '../../../../../i18n/index.js';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
  const t = $derived(ui(data.locale));
  const base = $derived(`/admin/${data.tenant.slug}`);
  /** MY-302: say that an uploaded family replaces this choice on the site, and what it still does. */
  const uploadedFont = (key: 'headingFont' | 'bodyFont') => {
    const family = data.uploadedFonts[key === 'headingFont' ? 'heading' : 'body'];
    return family ? fill(t('admin.site.font.uploaded'), { family }) : undefined;
  };
  const extraRoles = ['link', 'focus'] as const;
  const numericFields = [
    'baseSize',
    'scaleRatio',
    'measure',
    'radius',
    'density',
    'headingWeight',
  ] as const;
  /** The unit after a number field (#102); the others are plain ratios or weights. */
  const units: Partial<Record<(typeof numericFields)[number], UiKey>> = {
    baseSize: 'admin.site.unit.px',
    measure: 'admin.site.unit.characters',
    radius: 'admin.site.unit.px',
  };
  const subject = $derived(data.subject);
  const language = $derived(new Intl.DisplayNames([data.locale], { type: 'language' }));
  const named = (locale: string) => `${language.of(locale) ?? locale} (${locale})`;
  const action = (name: string) => `?section=${data.section}&/${name}`;
  const value = (name: string, fallback: string) => String(form?.values?.[name] ?? fallback);
  let changed = $state<Record<string, string>>({});
  const colour = (name: string, fallback: string) => changed[name] ?? value(name, fallback);
  const luminance = (hex: string) => {
    const rgb = hex.match(/[a-f\d]{2}/gi)?.map((part) => parseInt(part, 16) / 255) ?? [];
    const linear = rgb.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return (linear[0] ?? 0) * 0.2126 + (linear[1] ?? 0) * 0.7152 + (linear[2] ?? 0) * 0.0722;
  };
  const HEX = /^#[0-9a-f]{6}$/i;
  /** The contrast of the pair posted as `<prefix>.foreground` and `<prefix>.background`. */
  const ratioOf = (prefix: string, pair: { foreground: string; background: string }) => {
    const a = luminance(colour(`${prefix}.foreground`, pair.foreground));
    const b = luminance(colour(`${prefix}.background`, pair.background));
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  };
  const ratio = (mode: 'light' | 'dark', role: (typeof THEME_ROLES)[number]) =>
    ratioOf(`${mode}.${role}`, data.theme.value.palettes[mode][role]);
  /** An action row's card colours: four optional pairs, an empty one is not used. */
  const CARD_SLOTS = [0, 1, 2, 3] as const;
  const optionalPair = (prefix: string, stored?: { foreground: string; background: string }) => ({
    foreground: value(`${prefix}.foreground`, stored?.foreground ?? ''),
    background: value(`${prefix}.background`, stored?.background ?? ''),
  });
  const pairComplete = (prefix: string, pair: { foreground: string; background: string }) =>
    (['foreground', 'background'] as const).every((side) =>
      HEX.test(colour(`${prefix}.${side}`, pair[side]))
    );
  const saved = (what: string) =>
    form && 'saved' in form && form.saved === what ? t('admin.site.saved') : undefined;
  /** The terms a site may keep submissions for, in whole months (core checks the same range). */
  const RETENTION_MONTHS = Array.from(
    { length: MAX_SUBMISSION_RETENTION_MONTHS - MIN_SUBMISSION_RETENTION_MONTHS + 1 },
    (_, i) => MIN_SUBMISSION_RETENTION_MONTHS + i
  );
  const months = (n: number) => plural(t, 'admin.site.retention.month', n);
  // The terms on offer for sign-in events; a term set through the API stays selectable.
  const READER_DAYS = [0, 7, 30, 90, 180, MAX_READER_ACTIVITY_DAYS];
  const readerDays = (n: number) =>
    n === 0 ? t('admin.site.retention.readers.none') : plural(t, 'admin.site.retention.day', n);
  const readerDayOptions = (current: number) =>
    [...new Set([...READER_DAYS, current])]
      .sort((a, b) => a - b)
      .map((n) => ({ value: String(n), label: readerDays(n) }));
  const brandSaved = (kind: 'logo' | 'font') =>
    form && 'saved' in form && form.saved === 'brand' && 'kind' in form && form.kind === kind
      ? t('admin.site.saved')
      : undefined;
</script>

<svelte:head>
  {#if data.section === 'theme'}<link rel="stylesheet" href="/_admin/font-specimens.css" />{/if}
  <title
    >{form?.problem || form?.error ? `${t('error.prefix')} ` : ''}{subject} · {t(
      'admin.site.title'
    )} · {data.tenant.name}</title
  >
</svelte:head>

<SettingsPage
  title={t('admin.site.title')}
  locale={data.locale}
  breadcrumb={[{ label: data.tenant.name, href: base }, { label: t('admin.site.title') }]}
  description={t('admin.site.lead')}
>
  {#snippet notices()}
    {#if form?.problem}
      <Notice tone="error" title={t('error.summary.title')}>
        <p>
          {t(`admin.assist.error.${form.problem}` as UiKey)}
        </p>
      </Notice>
    {:else if form?.error && data.section !== 'api'}
      <Notice tone="error" title={t('error.summary.title')}>
        <p>
          {refusalCopy(t, form)}
        </p>
      </Notice>
    {/if}
  {/snippet}

  {#if data.section === 'general'}
    <SettingsSection id="site-general" title={t('admin.site.general')}>
      <MetaList
        items={[
          { term: t('admin.site.general.name'), value: data.tenant.name },
          {
            term: t('admin.site.general.locales'),
            value: data.tenant.locales.map(named).join(', '),
          },
          { term: t('admin.site.general.defaultLocale'), value: named(data.tenant.defaultLocale) },
        ]}
      />
      <p class="ui-hint">{t('admin.site.general.fixed')}</p>
    </SettingsSection>
    {#if data.capabilities.includes('tenant:admin')}
      <!-- Export left the main menu (#116); until the settings navigation of #114 it is found
           here and on Status, at its own unchanged address. -->
      <SettingsSection id="site-export" title={t('admin.site.export.title')}>
        <p>{t('admin.site.export.body')}</p>
        <p><a href="{base}/export">{t('admin.site.export.link')}</a></p>
      </SettingsSection>
    {/if}
    <SettingsSection
      id="site-time-zone"
      title={t('admin.site.general.timeZone')}
      action={action('general')}
      submit={t('admin.site.general.save')}
      saved={saved('general')}
      unsaved={t('admin.site.unsaved')}
    >
      <input
        type="hidden"
        name="baseVersion"
        value={form?.action === 'general'
          ? value('baseVersion', String(data.general.version))
          : String(data.general.version)}
      />
      <Select
        id="site-timeZone"
        size="m"
        name="timeZone"
        label={t('admin.site.general.timeZone')}
        locale={data.locale}
        hint={t('admin.site.general.timeZone.hint')}
        value={value('timeZone', data.general.value.timeZone)}
        options={data.zones}
      />
      <Select
        id="site-person-pages"
        name="personPages"
        label={t('admin.people.site')}
        locale={data.locale}
        value={value('personPages', data.general.value.personPages ?? 'auto')}
        options={[
          { value: 'auto', label: t('admin.people.site.auto') },
          { value: 'off', label: t('admin.people.site.off') },
        ]}
      />
      <Select
        id="site-read-more"
        name="readMore"
        label={t('admin.site.general.readMore')}
        locale={data.locale}
        hint={t('admin.site.general.readMore.hint')}
        value={value('readMore', data.general.value.readMore ?? 'auto')}
        options={[
          { value: 'auto', label: t('admin.site.general.readMore.auto') },
          { value: 'off', label: t('admin.site.general.readMore.off') },
        ]}
      />
    </SettingsSection>
    <SettingsSection
      id="site-vacancy-facets"
      title={t('vacancy.facets')}
      action={action('vacancyFacets')}
      submit={t('vacancy.saveFacets')}
      saved={saved('vacancyFacets')}
      unsaved={t('admin.site.unsaved')}
    >
      <input type="hidden" name="baseVersion" value={data.general.version} />
      <FacetSettings
        facets={form && 'vacancyFacets' in form
          ? (form.vacancyFacets as SiteGeneral['vacancyFacets'])
          : data.general.value.vacancyFacets}
        locale={data.locale}
        locales={data.tenant.locales}
      />
    </SettingsSection>
    <SettingsSection
      id="site-ai"
      title={t('admin.site.ai.title')}
      action={action('ai')}
      submit={t('admin.site.ai.save')}
      saved={saved('ai')}
      unsaved={t('admin.site.unsaved')}
    >
      <!-- The time zone travels along unchanged: one general document, one version. -->
      <input
        type="hidden"
        name="baseVersion"
        value={form?.action === 'ai'
          ? value('baseVersion', String(data.general.version))
          : String(data.general.version)}
      />
      <input type="hidden" name="timeZone" value={data.general.value.timeZone} />
      <Select
        id="site-ai-use"
        name="aiUse"
        label={t('admin.site.ai.label')}
        locale={data.locale}
        hint={t('admin.site.ai.hint')}
        value={value('aiUse', data.general.value.aiUse ?? 'open')}
        options={AI_USES.map((use) => ({ value: use, label: t(`admin.site.ai.${use}`) }))}
      />
    </SettingsSection>
    {#if data.retention}
      <!-- Only for `tenant:admin` (the load reads it for no one else); its own version,
           so a save here never posts over the time zone. -->
      {@const retention = data.retention}
      <SettingsSection
        id="site-retention"
        title={t('admin.site.retention.title')}
        description={fill(t('admin.site.retention.current'), {
          months: months(retention.value.submissionMonths),
          days: readerDays(retention.value.readerActivityDays),
        })}
        action={action('retention')}
        submit={t('admin.site.retention.save')}
        saved={saved('retention')}
        unsaved={t('admin.site.unsaved')}
      >
        <input
          type="hidden"
          name="baseVersion"
          value={form?.action === 'retention'
            ? value('baseVersion', String(retention.version))
            : String(retention.version)}
        />
        <Select
          id="site-retention-months"
          name="submissionMonths"
          label={t('admin.site.retention.months')}
          locale={data.locale}
          hint={t('admin.site.retention.hint')}
          value={form?.action === 'retention'
            ? value('submissionMonths', String(retention.value.submissionMonths))
            : String(retention.value.submissionMonths)}
          options={RETENTION_MONTHS.map((n) => ({ value: String(n), label: months(n) }))}
        />
        <Select
          id="site-retention-readers"
          name="readerActivityDays"
          label={t('admin.site.retention.readers')}
          locale={data.locale}
          hint={t('admin.site.retention.readers.hint')}
          value={form?.action === 'retention'
            ? value('readerActivityDays', String(retention.value.readerActivityDays))
            : String(retention.value.readerActivityDays)}
          options={readerDayOptions(retention.value.readerActivityDays)}
        />
      </SettingsSection>
    {/if}
    {#if data.analytics}
      <!-- Only for `tenant:admin`, like the retention terms. An empty field is off; a configured
           site that no longer matches the primary hostname is shown, never rewritten. -->
      {@const analytics = data.analytics}
      <SettingsSection
        id="site-analytics"
        title={t('admin.site.analytics.title')}
        description={analytics.value.plausibleDomain
          ? fill(t('admin.site.analytics.on'), { domain: analytics.value.plausibleDomain })
          : t('admin.site.analytics.off')}
        action={action('analytics')}
        submit={t('admin.site.analytics.save')}
        saved={saved('analytics')}
        unsaved={t('admin.site.unsaved')}
      >
        {#if analytics.hostnameMismatch && analytics.primaryHostname}
          <Notice tone="warning">
            <p>
              {fill(t('admin.site.analytics.mismatch'), {
                domain: analytics.value.plausibleDomain ?? '',
                hostname: analytics.primaryHostname,
              })}
            </p>
          </Notice>
        {/if}
        <input
          type="hidden"
          name="baseVersion"
          value={form?.action === 'analytics'
            ? value('baseVersion', String(analytics.version))
            : String(analytics.version)}
        />
        <Field
          id="site-analytics-domain"
          name="plausibleDomain"
          label={t('admin.site.analytics.domain')}
          locale={data.locale}
          hint={t('admin.site.analytics.hint')}
          value={form?.action === 'analytics'
            ? value('plausibleDomain', analytics.value.plausibleDomain ?? '')
            : (analytics.value.plausibleDomain ?? '')}
          maxlength={253}
          autocomplete="off"
          spellcheck="false"
          inputmode="url"
        />
      </SettingsSection>
    {/if}
    {#if data.integrations}
      <IntegrationSettings
        state={data.integrations}
        locale={data.locale}
        action={action('integrations')}
        saved={saved('integrations')}
        values={form?.action === 'integrations' && 'values' in form
          ? (form.values as Record<string, FormDataEntryValue>)
          : undefined}
      />
    {/if}
  {:else if data.section === 'assist' && data.assist}
    {@const assist = data.assist}
    <SettingsSection
      id="site-assist"
      title={t('admin.assist.title')}
      description={assist.allowed ? t('admin.assist.allowed') : t('admin.assist.unavailable')}
      action={action('assist')}
      submit={t('admin.assist.save')}
      saved={assist.saved ? t('admin.assist.saved') : undefined}
      unsaved={t('admin.site.unsaved')}
    >
      <MetaList
        items={[
          {
            term: t('admin.assist.provider'),
            value: assist.settings.provider ?? t('admin.assist.none'),
          },
        ]}
      />
      <Table
        id="site-assist-disclosure"
        caption={t('admin.assist.disclosure')}
        columns={[
          { key: 'sent', label: t('admin.assist.sent') },
          { key: 'notSent', label: t('admin.assist.notSent') },
        ]}
      >
        {#snippet rows()}
          <tr
            ><td>{t('admin.assist.sent.alt')}</td><td>{t('admin.assist.notSent.supporters')}</td
            ></tr
          >
          <tr
            ><td>{t('admin.assist.sent.translate')}</td><td>{t('admin.assist.notSent.other')}</td
            ></tr
          >
          <tr><td>{t('admin.assist.sent.lead')}</td><td>{t('admin.assist.notSent.lead')}</td></tr>
          <tr
            ><td>{t('admin.assist.sent.headline')}</td><td>{t('admin.assist.notSent.headline')}</td
            ></tr
          >
          <tr
            ><td>{t('admin.assist.sent.section')}</td><td>{t('admin.assist.notSent.section')}</td
            ></tr
          >
        {/snippet}
      </Table>
      <input type="hidden" name="provider" value={assist.settings.provider ?? ''} />
      <Checkbox
        id="site-assist-enabled"
        name="enabled"
        label={t('admin.assist.enable')}
        checked={form?.enabled ?? assist.settings.enabled}
        disabled={!assist.allowed}
      />
      <Checkbox id="site-assist-consent" name="consent" label={t('admin.assist.consent')} />
      <Checkbox
        id="site-assist-restricted"
        name="allowRestricted"
        label={t('admin.assist.restricted')}
        checked={form?.allowRestricted ?? assist.settings.allowRestricted}
        disabled={!assist.allowed}
      />
    </SettingsSection>
  {:else if data.section === 'api' && data.api}
    <ApiAccess
      keys={data.api.keys}
      roles={data.api.roles}
      capabilities={data.api.capabilities}
      locale={data.locale}
      {form}
    />
  {:else if data.section === 'usage' && data.usage}
    <SettingsSection id="site-usage" title={t('admin.dashboard.usage')}>
      {#if data.usage.status === 'suspended'}
        <Notice tone="warning">
          <p>{t('admin.suspended')}</p>
          <p><a href="{base}/export">{t('admin.suspended.export')}</a></p>
        </Notice>
      {/if}
      <UsageList usage={data.usage} locale={data.locale} />
    </SettingsSection>
  {:else if data.section === 'theme'}
    <SettingsSection
      id="site-theme"
      title={t('admin.site.theme')}
      action={action('theme')}
      submit={t('admin.site.saveTheme')}
      saved={saved('theme')}
      unsaved={t('admin.site.unsaved')}
      sticky
    >
      <input
        type="hidden"
        name="baseVersion"
        value={form?.action === 'theme'
          ? value('baseVersion', String(data.theme.version))
          : data.theme.version}
      />
      <!-- One table per mode (#102): a row per role, its text and background colour and their
           contrast, one outline deep; the extra roles have one colour. Below 36rem the rows
           stack (Table `stack`). Rejected: a fieldset per role inside a fieldset per mode. -->
      {#each THEME_MODES as mode (mode)}
        {#snippet optionalRole(
          prefix: string,
          roleLabel: string,
          stored?: { foreground: string; background: string }
        )}
          {@const pair = optionalPair(prefix, stored)}
          <tr>
            <th scope="row">{roleLabel}</th>
            {#each ['foreground', 'background'] as const as side (side)}
              {@const name = `${prefix}.${side}`}
              {@const sideLabel = t(`admin.site.${side}`)}
              <td data-label={sideLabel}>
                <ColorField
                  id="site-{name.replaceAll('.', '-')}"
                  {name}
                  label="{roleLabel}: {sideLabel}"
                  hideLabel
                  locale={data.locale}
                  value={pair[side]}
                  onchange={(next) => {
                    changed[name] = next;
                  }}
                />
              </td>
            {/each}
            <td data-label={t('admin.site.colours.contrast')}>
              <output aria-live="polite"
                >{#if pairComplete(prefix, pair)}{@const r = ratioOf(prefix, pair)}{r.toFixed(1)}:1
                  ({r >= 4.5 ? t('admin.site.pass') : t('admin.site.fail')}){/if}</output
              >
            </td>
          </tr>
        {/snippet}
        <Table
          id="site-colours-{mode}"
          caption={t(`admin.site.mode.${mode}`)}
          stack
          columns={[
            { key: 'role', label: t('admin.site.colours.role') },
            { key: 'foreground', label: t('admin.site.foreground') },
            { key: 'background', label: t('admin.site.background') },
            { key: 'contrast', label: t('admin.site.colours.contrast') },
          ]}
        >
          {#snippet rows()}
            {#each THEME_ROLES as role (role)}
              {@const roleLabel = t(`admin.site.role.${role}`)}
              <tr>
                <th scope="row">{roleLabel}</th>
                {#each ['foreground', 'background'] as const as side (side)}
                  {@const name = `${mode}.${role}.${side}`}
                  {@const sideLabel = t(`admin.site.${side}`)}
                  <td data-label={sideLabel}>
                    <ColorField
                      id="site-{mode}-{role}-{side}"
                      {name}
                      label="{roleLabel}: {sideLabel}"
                      hideLabel
                      required
                      locale={data.locale}
                      value={value(name, data.theme.value.palettes[mode][role][side])}
                      onchange={(next) => {
                        changed[name] = next;
                      }}
                    />
                  </td>
                {/each}
                <td data-label={t('admin.site.colours.contrast')}>
                  <output aria-live="polite"
                    >{ratio(mode, role).toFixed(1)}:1 ({ratio(mode, role) >= 4.5
                      ? t('admin.site.pass')
                      : t('admin.site.fail')})</output
                  >
                </td>
              </tr>
            {/each}
            {#each extraRoles as key (key)}
              {@const roleLabel = t(`admin.site.role.${key}`)}
              <tr>
                <th scope="row">{roleLabel}</th>
                <td data-label={t('admin.site.foreground')}>
                  <ColorField
                    id="site-{mode}-{key}"
                    name="{mode}.{key}"
                    label="{roleLabel}: {t('admin.site.foreground')}"
                    hideLabel
                    required
                    locale={data.locale}
                    value={value(`${mode}.${key}`, data.theme.value.palettes[mode][key])}
                    onchange={(next) => {
                      changed[`${mode}.${key}`] = next;
                    }}
                  />
                </td>
                <td></td>
                <td></td>
              </tr>
            {/each}
            {#each CAMPAIGN_THEME_ROLES as role (role)}
              {@render optionalRole(
                `${mode}.${role}`,
                t(`admin.site.role.${role}`),
                data.theme.value.palettes[mode][role]
              )}
            {/each}
            <tr>
              <th scope="row">{t('admin.site.role.campaignProgressFill')}</th>
              <td data-label={t('admin.site.foreground')}>
                <ColorField
                  id="site-{mode}-campaignProgressFill"
                  name="{mode}.campaignProgressFill"
                  label={t('admin.site.role.campaignProgressFill')}
                  hideLabel
                  locale={data.locale}
                  value={value(
                    `${mode}.campaignProgressFill`,
                    data.theme.value.palettes[mode].campaignProgressFill ?? ''
                  )}
                />
              </td>
              <td></td>
              <td></td>
            </tr>
            {@render optionalRole(
              `${mode}.ctaHighlight`,
              t('admin.site.role.ctaHighlight'),
              data.theme.value.palettes[mode].ctaHighlight
            )}
            {#each CARD_SLOTS as i (i)}
              {@render optionalRole(
                `${mode}.cardAccents.${i}`,
                fill(t('admin.site.role.card'), { n: String(i + 1) }),
                data.theme.value.palettes[mode].cardAccents?.[i]
              )}
            {/each}
          {/snippet}
        </Table>
      {/each}
      <p class="ui-hint">{t('admin.site.cards.hint')}</p>
      <!-- MY-324 PR C: the chart block's colours per mode, derived from the colours above or
           chosen, checked live with the same core function as the save. -->
      <ChartColours
        locale={data.locale}
        stored={data.theme.value.palettes}
        palette={(mode) => livePalette(data.theme.value.palettes[mode], mode, colour)}
        {value}
        onpick={(name, next) => {
          changed[name] = next;
        }}
      />
      <!-- MY-266: header and footer each stand in one of the role pairs above, never a colour of
           their own, so the contrast shown in the tables is theirs too. -->
      <Fieldset legend={t('admin.site.group.chrome')}>
        {#each ['header', 'footer'] as const as part (part)}
          <Select
            id="site-chrome-{part}"
            name="chrome.{part}"
            label={t(`admin.site.chrome.${part}`)}
            locale={data.locale}
            size="m"
            hint={t(`admin.site.chrome.${part}.hint`)}
            options={CHROME_ROLES.map((r) => ({ value: r, label: t(`admin.site.role.${r}`) }))}
            value={value(`chrome.${part}`, data.theme.value.chrome[part])}
          />
        {/each}
      </Fieldset>
      <Fieldset legend={t('admin.site.group.type')}>
        <!-- MY-261 PR 2: each font as a radio with a line in that font, so an editor chooses on
             what they see; the faces come from /_admin/font-specimens.css, linked in the head of
             this section only. The specimen is hidden from the radio's name, which stays the
             family. A heading specimen is bold, as a heading is. -->
        {#each ['headingFont', 'bodyFont'] as const as key (key)}
          {#snippet specimen(option: { value: string; label: string })}
            {option.label}<span
              class={['ui-font-specimen', key === 'headingFont' && 'heading']}
              data-font={option.value}
              aria-hidden="true">{t('admin.site.font.specimen')}</span
            >
          {/snippet}
          <Choices
            id="site-{key}"
            name={key}
            legend={t(`admin.site.${key}`)}
            locale={data.locale}
            size="m"
            hint={uploadedFont(key)}
            options={FONT_KEYS.map((font) => ({ value: font, label: FONTS[font].family }))}
            selected={[value(key, data.theme.value[key])]}
            optionLabel={specimen}
          />
        {/each}
        <Select
          id="site-dropCap"
          name="dropCap"
          label={t('admin.site.dropCap')}
          locale={data.locale}
          size="m"
          hint={t('admin.site.dropCap.hint')}
          options={DROP_CAPS.map((d) => ({ value: d, label: t(`admin.site.dropCap.${d}`) }))}
          value={value('dropCap', data.theme.value.dropCap ?? 'articles')}
        />
        <Select
          id="site-pageTransitions"
          name="pageTransitions"
          label={t('admin.site.pageTransitions')}
          locale={data.locale}
          size="m"
          hint={t('admin.site.pageTransitions.hint')}
          options={PAGE_TRANSITION_CHOICES.map((v) => ({
            value: v,
            label: t(`admin.site.pageTransitions.${v}`),
          }))}
          value={value('pageTransitions', data.theme.value.pageTransitions ?? 'on')}
        />
        <Select
          id="site-captionFont"
          name="captionFont"
          label={t('admin.site.captionFont')}
          locale={data.locale}
          size="m"
          hint={t('admin.site.captionFont.hint')}
          options={CAPTION_FONTS.map((f) => ({
            value: f,
            label: t(`admin.site.captionFont.${f}`),
          }))}
          value={value('captionFont', data.theme.value.captionFont ?? 'body')}
        />
        <Select
          id="site-headingCase"
          name="headingCase"
          label={t('admin.site.headingCase')}
          locale={data.locale}
          size="m"
          hint={t('admin.site.headingCase.hint')}
          options={HEADING_CASES.map((c) => ({
            value: c,
            label: t(`admin.site.headingCase.${c}`),
          }))}
          value={value('headingCase', data.theme.value.headingCase ?? 'normal')}
        />
        <Select
          id="site-buttonShape"
          name="buttonShape"
          label={t('admin.site.buttonShape')}
          locale={data.locale}
          size="m"
          options={BUTTON_SHAPES.map((shape) => ({
            value: shape,
            label: t(`admin.site.buttonShape.${shape}`),
          }))}
          value={value('buttonShape', data.theme.value.buttonShape ?? 'theme')}
        />
        <Select
          id="site-cardStyle"
          name="cardStyle"
          label={t('admin.site.cardStyle')}
          locale={data.locale}
          size="m"
          hint={t('admin.site.cardStyle.hint')}
          options={CARD_STYLES.map((style) => ({
            value: style,
            label: t(`admin.site.cardStyle.${style}`),
          }))}
          value={value('cardStyle', data.theme.value.cardStyle ?? 'surface')}
        />
        <Select
          id="site-cardImage"
          name="cardImage"
          label={t('admin.site.cardImage')}
          locale={data.locale}
          size="m"
          hint={t('admin.site.cardImage.hint')}
          options={CARD_IMAGES.map((shape) => ({
            value: shape,
            label: t(`admin.site.cardImage.${shape}`),
          }))}
          value={value('cardImage', data.theme.value.cardImage ?? '3:2')}
        />
        {#each numericFields as key (key)}
          <Field
            id="site-{key}"
            name={key}
            type="number"
            step="any"
            required
            label={t(`admin.site.field.${key}`)}
            unit={units[key] && t(units[key])}
            locale={data.locale}
            value={value(key, String(data.theme.value[key]))}
          />
        {/each}
      </Fieldset>
    </SettingsSection>
  {:else if data.section === 'brand'}
    {#if data.images}
      {@const images = data.images}
      <SettingsSection
        id="site-images"
        title={t('admin.site.images')}
        action={action('images')}
        submit={t('admin.site.defaultImage.save')}
        saved={saved('images')}
        unsaved={t('admin.site.unsaved')}
      >
        <input
          type="hidden"
          name="baseVersion"
          value={form?.action === 'images'
            ? value('baseVersion', String(images.version))
            : images.version}
        />
        <MediaPicker
          id="site-defaultImageId"
          name="defaultImageId"
          label={t('admin.site.defaultImage')}
          hint={t('admin.site.defaultImage.hint')}
          locale={data.locale}
          value={value('defaultImageId', images.value.defaultImageId ?? '')}
          options={images.media}
          {base}
          upload={images.upload}
          invalid={form?.action === 'images'}
        />
        <Checkbox
          id="site-workCredits"
          name="workCredits"
          label={t('admin.site.workCredits')}
          hint={t('admin.site.workCredits.hint')}
          checked={form?.action === 'images'
            ? value('workCredits', '') === 'on'
            : images.value.workCredits}
        />
      </SettingsSection>
    {/if}
    {#each ['logo', 'font'] as const as kind (kind)}
      {@const state = kind === 'logo' ? data.logo : data.font}
      <SettingsSection
        id="site-{kind}"
        title={t(kind === 'logo' ? 'admin.site.logo' : 'admin.site.wordmarkFont')}
        description={state.active ? t('admin.site.active') : undefined}
        action={action('brand')}
        enctype="multipart/form-data"
        submit={t('admin.site.upload')}
        saved={brandSaved(kind)}
        unsaved={t('admin.site.unsaved')}
      >
        <input type="hidden" name="kind" value={kind} />
        <input type="hidden" name="baseVersion" value={state.version} />
        {#if state.active && kind === 'logo'}
          <img
            class="site-logo"
            src="{base}/preview/_brand/logo/{state.version}.webp"
            width={state.width ?? 1}
            height={state.height ?? 1}
            alt={data.tenant.name}
          />
        {/if}
        <FileDrop
          id="site-{kind}-file"
          name="file"
          label={t('admin.site.file')}
          locale={data.locale}
          accept={kind === 'logo'
            ? 'image/svg+xml,image/png,image/jpeg,image/webp,image/avif,image/gif'
            : '.woff2,font/woff2'}
        />
        {#if kind === 'font'}
          <Field
            id="site-font-licence"
            name="licence"
            label={t('admin.site.licence')}
            locale={data.locale}
            hint={state.active && state.licence
              ? `${t('admin.site.active')}: ${state.licence}`
              : undefined}
            maxlength={500}
            required
          />
        {/if}
        {#snippet actions()}
          <Actions>
            <Button name="intent" value="upload"
              >{t(state.active ? 'admin.site.replace' : 'admin.site.upload')}</Button
            >
            {#if state.active}
              <Button variant="danger" name="intent" value="remove" formnovalidate
                >{t('admin.site.remove')}</Button
              >
            {/if}
          </Actions>
        {/snippet}
      </SettingsSection>
    {/each}
    {#if data.logo.active}
      <!-- MY-275: a logo that carries the name stands alone in the header; the setting lives in
           the chrome document, beside the footer text, and this form leaves that text alone. -->
      <SettingsSection
        id="site-identity"
        title={t('admin.site.identity')}
        action={action('chrome')}
        submit={t('admin.site.saveIdentity')}
        saved={saved('identity')}
        unsaved={t('admin.site.unsaved')}
      >
        <input type="hidden" name="part" value="identity" />
        <input
          type="hidden"
          name="baseVersion"
          value={form?.action === 'identity'
            ? value('baseVersion', String(data.chrome.version))
            : data.chrome.version}
        />
        <Checkbox
          id="site-logoHasName"
          name="logoHasName"
          label={t('admin.site.logoHasName')}
          hint={t('admin.site.logoHasName.hint')}
          checked={form?.action === 'identity'
            ? value('logoHasName', '') === 'on'
            : !!data.chrome.value.logoHasName}
        />
      </SettingsSection>
    {/if}
  {:else if data.section === 'chrome'}
    <SettingsSection
      id="site-chrome"
      title={t('admin.site.chrome')}
      action={action('chrome')}
      submit={t('admin.site.saveChrome')}
      saved={saved('chrome')}
      unsaved={t('admin.site.unsaved')}
    >
      <!-- The menus live in the navigation document (ADR 036 rule 10); 0057 retired the chrome fields. -->
      <p>
        {t('admin.site.chrome.menus')} <a href="{base}/navigation">{t('admin.nav.navigation')}</a>
      </p>
      <input
        type="hidden"
        name="baseVersion"
        value={form?.action === 'chrome'
          ? value('baseVersion', String(data.chrome.version))
          : data.chrome.version}
      />
      <Fieldset legend={t('admin.site.footer')}>
        {#each data.tenant.locales as locale (locale)}
          <Field
            id="site-footer-{locale}"
            name="footer.{locale}"
            label={locale}
            lang={locale}
            locale={data.locale}
            value={value(`footer.${locale}`, data.chrome.value.footer[locale] ?? '')}
          />
        {/each}
      </Fieldset>
    </SettingsSection>
    <!-- MY-273: the site's own profiles, shown as icons under "Follow us" in the footer. Same
         chrome document, its own form (`part=social`) that leaves the footer text alone. E-mail is
         typed as an address; the server stores it as `mailto:`. -->
    <SettingsSection
      id="site-social"
      title={t('admin.site.social')}
      action={action('social')}
      submit={t('admin.site.saveSocial')}
      saved={saved('social')}
      unsaved={t('admin.site.unsaved')}
    >
      <p>{t('admin.site.social.hint')}</p>
      <input type="hidden" name="part" value="social" />
      <input
        type="hidden"
        name="baseVersion"
        value={form?.action === 'social'
          ? value('baseVersion', String(data.chrome.version))
          : data.chrome.version}
      />
      {#each SOCIAL_NETWORKS as network (network)}
        {@const stored = data.chrome.value.social?.[network] ?? ''}
        <Field
          id="site-social-{network}"
          name="social.{network}"
          label={network === 'email'
            ? t('admin.site.social.email')
            : network === 'website'
              ? t('admin.site.social.website')
              : SOCIAL_NAMES[network]}
          locale={data.locale}
          type={network === 'email' ? 'email' : 'url'}
          placeholder={network === 'email' ? undefined : 'https://'}
          value={form?.action === 'social'
            ? value(`social.${network}`, '')
            : stored.replace(/^mailto:/, '')}
        />
      {/each}
    </SettingsSection>
  {/if}
</SettingsPage>

<style>
  /* The active logo as a small sample beside its file field, never at its full intrinsic size. */
  .site-logo {
    inline-size: auto;
    block-size: auto;
    max-inline-size: 12rem;
    max-block-size: 4rem;
  }
</style>
