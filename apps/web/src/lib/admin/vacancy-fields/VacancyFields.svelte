<!-- Profile metadata shares the page form so a normal save or scheduled revision carries every field. -->
<script lang="ts">
  import { Field, Fieldset } from '#lib/admin/ui/index.js';
  import { ui } from '../../../i18n/index.js';
  import type { SiteGeneral } from '@mycel/core';
  let {
    locale,
    work,
    v,
    organisations,
    vacancyFacets,
  }: {
    locale: string;
    work: string;
    v: (key: string) => string;
    vacancyFacets: SiteGeneral['vacancyFacets'];
    organisations: { id: string; name: string }[];
  } = $props();
  const t = $derived(ui(locale));
</script>

<Fieldset legend={t('vacancy.title')}>
  <Field
    id="vacancy.closesOn"
    label={t('vacancy.closesOn')}
    {locale}
    name="vacancy.closesOn"
    type="date"
    value={v(`vacancy.closesOn`)}
  />
  <Field id="vacancy.contract" label={t('vacancy.contract')} {locale}
    >{#snippet control(attrs)}<select {...attrs} name="vacancy.contract"
        ><option value=""> {t('vacancy.unspecified')}</option>
        <option value="permanent" selected={v('vacancy.contract') === 'permanent'}
          >{t('vacancy.permanent')}</option
        >
        <option value="fixed-term" selected={v('vacancy.contract') === 'fixed-term'}
          >{t('vacancy.fixed-term')}</option
        >
        <option value="freelance" selected={v('vacancy.contract') === 'freelance'}
          >{t('vacancy.freelance')}</option
        >
        <option value="internship" selected={v('vacancy.contract') === 'internship'}
          >{t('vacancy.internship')}</option
        >
        <option value="volunteer" selected={v('vacancy.contract') === 'volunteer'}
          >{t('vacancy.volunteer')}</option
        >
      </select>{/snippet}</Field
  >
  <Field
    id="vacancy.hoursMin"
    label={t('vacancy.hoursMin')}
    {locale}
    name="vacancy.hoursMin"
    type="number"
    min="1"
    max="60"
    step="1"
    value={v(`vacancy.hoursMin`)}
  />
  <Field
    id="vacancy.hoursMax"
    label={t('vacancy.hoursMax')}
    {locale}
    name="vacancy.hoursMax"
    type="number"
    min="1"
    max="60"
    step="1"
    value={v(`vacancy.hoursMax`)}
  />
  <Field
    id="vacancy.location.{work}"
    label={t('vacancy.location')}
    {locale}
    name="vacancy.location.{work}"
    type="text"
    value={v(`vacancy.location.${work}`)}
  />
  <Field id="vacancy.workplace" label={t('vacancy.workplace')} {locale}
    >{#snippet control(attrs)}<select {...attrs} name="vacancy.workplace"
        ><option value=""> {t('vacancy.unspecified')}</option>
        <option value="onsite" selected={v('vacancy.workplace') === 'onsite'}
          >{t('vacancy.onsite')}</option
        >
        <option value="hybrid" selected={v('vacancy.workplace') === 'hybrid'}
          >{t('vacancy.hybrid')}</option
        >
        <option value="remote" selected={v('vacancy.workplace') === 'remote'}
          >{t('vacancy.remote')}</option
        >
      </select>{/snippet}</Field
  >
  <Field
    id="vacancy.salaryMin"
    label={t('vacancy.salaryMin')}
    {locale}
    name="vacancy.salaryMin"
    type="number"
    min="0"
    step="0.01"
    value={v(`vacancy.salaryMin`)}
  />
  <Field
    id="vacancy.salaryMax"
    label={t('vacancy.salaryMax')}
    {locale}
    name="vacancy.salaryMax"
    type="number"
    min="0"
    step="0.01"
    value={v(`vacancy.salaryMax`)}
  />
  <Field id="vacancy.period" label={t('vacancy.period')} {locale}
    >{#snippet control(attrs)}<select {...attrs} name="vacancy.period"
        ><option value=""> {t('vacancy.unspecified')}</option>
        <option value="month" selected={v('vacancy.period') === 'month'}
          >{t('vacancy.month')}</option
        >
        <option value="year" selected={v('vacancy.period') === 'year'}>{t('vacancy.year')}</option>
        <option value="hour" selected={v('vacancy.period') === 'hour'}>{t('vacancy.hour')}</option>
      </select>{/snippet}</Field
  >
  <Field
    id="vacancy.salaryNote.{work}"
    label={t('vacancy.salaryNote')}
    {locale}
    name="vacancy.salaryNote.{work}"
    type="text"
    value={v(`vacancy.salaryNote.${work}`)}
  />
  <Field
    id="vacancy.applyUrl"
    label={t('vacancy.applyUrl')}
    {locale}
    name="vacancy.applyUrl"
    type="url"
    value={v(`vacancy.applyUrl`)}
  />
  <Field
    id="vacancy.applyEmail"
    label={t('vacancy.applyEmail')}
    {locale}
    name="vacancy.applyEmail"
    type="email"
    value={v(`vacancy.applyEmail`)}
  />
  <Field id="vacancy.organisationId" label={t('vacancy.organisationId')} {locale}
    >{#snippet control(attrs)}<select {...attrs} name="vacancy.organisationId"
        ><option value="">{t('vacancy.site')}</option>
        {#each organisations as org (org.id)}<option
            value={org.id}
            selected={v('vacancy.organisationId') === org.id}>{org.name}</option
          >{/each}
      </select>{/snippet}</Field
  >
  <Field
    id="vacancy.country"
    name="vacancy.country"
    label={t('vacancy.country')}
    {locale}
    maxlength={2}
    value={v('vacancy.country')}
  />
  {#each [0, 1, 2] as i}
    <Field id={'vacancy.sector' + i} label={t('vacancy.sector') + ' ' + (i + 1)} {locale}>
      {#snippet control(attrs)}<select {...attrs} name={'vacancy.sector' + i}
          ><option value="">{t('vacancy.unspecified')}</option>
          {#each vacancyFacets?.sectors ?? [] as row}<option
              value={row.key}
              selected={v('vacancy.sector' + i) === row.key}
              >{row.label[work] ?? row.label[locale] ?? row.key}</option
            >{/each}</select
        >{/snippet}
    </Field>
  {/each}
  <Field id="vacancy.region" label={t('vacancy.region')} {locale}
    >{#snippet control(attrs)}<select {...attrs} name="vacancy.region"
        ><option value="">{t('vacancy.unspecified')}</option>
        {#each vacancyFacets?.regions ?? [] as row}<option
            value={row.key}
            selected={v('vacancy.region') === row.key}
            >{row.label[work] ?? row.label[locale] ?? row.key}</option
          >{/each}</select
      >{/snippet}</Field
  >
  <Field id="vacancy.education" label={t('vacancy.education')} {locale}
    >{#snippet control(attrs)}<select {...attrs} name="vacancy.education"
        ><option value="">{t('vacancy.unspecified')}</option>
        {#each ['none', 'mbo', 'hbo', 'wo'] as const as key}<option
            value={key}
            selected={v('vacancy.education') === key}>{t(`vacancy.${key}`)}</option
          >{/each}</select
      >{/snippet}</Field
  >
</Fieldset>
