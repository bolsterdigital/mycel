<!-- Content first, optional contact and page settings folded. Other content locales survive a save.
     An organisation shows only its own fields: name, logo, short text, website and other links.
     A person whose public page the site serves links to it beside the title, in a new tab, as a
     content item does (MY-265); an organisation has no page and so no link. -->
<script lang="ts">
  import ImagePlacementFields from '#lib/admin/header-fields/ImagePlacementFields.svelte';
  import { placementValues } from '#lib/admin/header-fields/placement-fields.js';
  import AdminScript from '#lib/admin/trusted/AdminScript.svelte';
  import { page } from '$app/state';
  import {
    FormPage,
    Field,
    Fieldset,
    Select,
    MediaPicker,
    Notice,
    SiteLink,
    Fold,
  } from '#lib/admin/ui/index.js';
  import { fill, ui } from '../../../../../../i18n/index.js';
  import type { PageProps } from './$types';
  let { data, form }: PageProps = $props();
  const t = $derived(ui(data.locale));
  const base = $derived(`/admin/${data.tenant.slug}`);
  const value = (key: string, initial = '') => form?.values?.[key] ?? initial;
  const person = $derived(data.person);
  const organisation = $derived(data.kind === 'organisation');
  const portrait = $derived(data.media?.find((m) => m.id === value('imageId', person?.imageId)));
  const savedPlacement = $derived(placementValues('imagePlacement', person?.imagePlacement));
  const frameValue = (key: string) =>
    form?.values ? (form.values[key] ?? '') : (savedPlacement[key] ?? '');
  const contactFields = $derived(
    organisation
      ? (['publicEmail', 'email'] as const)
      : (['publicEmail', 'phone', 'email'] as const)
  );
  const heading = $derived(
    person?.name ?? t(organisation ? 'admin.people.newOrganisation' : 'admin.people.new')
  );
  const kinds = [
    'website',
    'linkedin',
    'bluesky',
    'mastodon',
    'instagram',
    'x',
    'facebook',
    'tiktok',
    'youtube',
    'other',
  ] as const;
  const links = $derived.by(() => {
    const rest = [...(person?.links ?? [])];
    const fixed = (kind: 'website' | 'linkedin') => {
      const i = rest.findIndex((l) => l.kind === kind);
      return i < 0
        ? { kind, label: t(`admin.people.kind.${kind}`), url: '' }
        : rest.splice(i, 1)[0]!;
    };
    // An organisation has no fixed LinkedIn field: slot 1 stays empty (and is not posted), so
    // a stored LinkedIn link remains among the other links instead of vanishing on save.
    const website = fixed('website');
    return organisation
      ? [website, { kind: 'linkedin' as const, label: '', url: '' }, ...rest]
      : [website, fixed('linkedin'), ...rest];
  });
  /** The links beside the fixed two: what is filled in stands in sight, also when half of it was
   *  refused, and the empty places in a fold. */
  const others = Array.from({ length: 10 }, (_, i) => i + 2);
  const filled = (i: number) =>
    !!value(`link.${i}.url`, links[i]?.url) || !!value(`link.${i}.label`, links[i]?.label);
  const own = $derived(others.filter(filled));
  const spare = $derived(others.filter((i) => !filled(i)));
</script>

<svelte:head
  ><title
    >{t(
      person
        ? organisation
          ? 'admin.people.editOrganisation'
          : 'admin.people.edit'
        : organisation
          ? 'admin.people.newOrganisation'
          : 'admin.people.new'
    )} · {data.tenant.name}</title
  ></svelte:head
>
<FormPage
  title={heading}
  locale={data.locale}
  submit={t('admin.people.save')}
  cancel={{ href: `${base}/people`, label: t('admin.people.cancel') }}
>
  {#snippet actions()}
    <SiteLink href={data.siteHref} locale={data.locale} />
    <p id="new-tab" class="ui-visually-hidden">{t('admin.content.edit.newTab')}</p>
  {/snippet}
  {#snippet notices()}
    {#if form?.error}<Notice tone="error">{t(form.error)}</Notice
      >{:else if page.url.searchParams.has('saved')}<Notice tone="success"
        >{t('admin.people.saved')}</Notice
      >{/if}
  {/snippet}
  {#if !person}<input type="hidden" name="kind" value={data.kind} />{/if}
  <input type="hidden" name="contentLocale" value={value('contentLocale', data.contentLocale)} />
  <input
    type="hidden"
    name="baseUpdatedAt"
    value={value('baseUpdatedAt', person?.updatedAt ?? '')}
  />
  <Field
    id="person-name"
    name="name"
    required
    maxlength={200}
    label={t('admin.people.name')}
    locale={data.locale}
    value={value('name', person?.name)}
  />
  {#if data.media}<MediaPicker
      id="person-image"
      name="imageId"
      label={t(organisation ? 'admin.people.logo' : 'admin.people.image')}
      locale={data.locale}
      {base}
      options={data.media}
      upload={data.upload}
      value={value('imageId', person?.imageId)}
    />
    {#if !organisation && portrait}
      <ImagePlacementFields
        name="imagePlacement"
        picker="imageId"
        media={portrait}
        {base}
        locale={data.locale}
        layout="person"
        read={frameValue}
        suggest={data.cropLink}
      />
      <AdminScript src="/_admin/image-placement.js" />
    {/if}
  {:else}<input type="hidden" name="imageId" value={value('imageId', person?.imageId)} />{/if}
  {#if !organisation}<Field
      id="person-role"
      name="role"
      maxlength={200}
      label={t('admin.people.role')}
      locale={data.locale}
      value={value('role', person?.role?.[data.contentLocale])}
    />
    <Field
      id="person-organisation"
      name="organisation"
      maxlength={200}
      label={t('admin.people.organisation')}
      locale={data.locale}
      value={value('organisation', person?.organisation)}
    />{/if}
  <Field
    id="person-bio"
    label={t(organisation ? 'admin.people.summary' : 'admin.people.bio')}
    locale={data.locale}
  >
    {#snippet control(attributes)}<textarea {...attributes} name="bio" rows="6" maxlength="5000"
        >{value('bio', person?.bio?.[data.contentLocale])}</textarea
      >{/snippet}
  </Field>
  <Fieldset legend={t('admin.people.contact')} collapsed={!form?.error}>
    {#each contactFields as key}
      <Field
        id="person-{key}"
        name={key}
        type={key === 'phone' ? 'tel' : 'email'}
        label={t(`admin.people.${key}`)}
        locale={data.locale}
        hint={key === 'email' ? t('admin.people.emailHint') : undefined}
        value={value(key, person?.[key as 'email' | 'phone' | 'publicEmail'])}
      />
    {/each}
  </Fieldset>
  <Fieldset legend={t('admin.people.links')}>
    {#each organisation ? [0] : [0, 1] as i}
      <input type="hidden" name="link.{i}.kind" value={value(`link.${i}.kind`, links[i]?.kind)} />
      <input
        type="hidden"
        name="link.{i}.label"
        value={value(`link.${i}.label`, links[i]?.label)}
      />
      <Field
        id="link-{i}"
        name="link.{i}.url"
        type="url"
        label={t(i === 0 ? 'admin.people.kind.website' : 'admin.people.kind.linkedin')}
        locale={data.locale}
        value={value(`link.${i}.url`, links[i]?.url)}
      />
    {/each}
    {#each own as i (i)}
      <Fieldset legend={value(`link.${i}.label`, links[i]?.label) || t('admin.people.linkLabel')}>
        {@render linkFields(i)}
      </Fieldset>
    {/each}
    {#if spare.length}
      <Fold label={t('admin.people.moreLinks')}>
        {#each spare as i (i)}
          <Fieldset legend={fill(t('admin.sections.link'), { n: i + 1 })}>
            {@render linkFields(i)}
          </Fieldset>
        {/each}
      </Fold>
    {/if}
  </Fieldset>
  <Fieldset legend={t('admin.people.settings')} collapsed={!form?.error}>
    {#if !organisation}<Select
        id="person-policy"
        name="pagePolicy"
        label={t('admin.people.pagePolicy')}
        locale={data.locale}
        hint={t('admin.people.pageHint')}
        value={value('pagePolicy', person?.pagePolicy ?? 'auto')}
        options={(['auto', 'always', 'never'] as const).map((p) => ({
          value: p,
          label: t(`admin.people.policy.${p}`),
        }))}
      />{/if}
    {#if !person}<Field
        id="person-slug"
        name="slug"
        label={t('admin.people.slug')}
        locale={data.locale}
        hint={t('admin.people.slugHint')}
        value={value('slug')}
        maxlength={63}
      />{:else}<p>{person.slug}</p>{/if}
  </Fieldset>
</FormPage>

{#snippet linkFields(i: number)}
  <Select
    id="link-kind-{i}"
    name="link.{i}.kind"
    label={t('admin.people.linkKind')}
    locale={data.locale}
    value={value(`link.${i}.kind`, links[i]?.kind ?? 'other')}
    options={kinds.map((kind) => ({ value: kind, label: t(`admin.people.kind.${kind}`) }))}
  />
  <Field
    id="link-label-{i}"
    name="link.{i}.label"
    label={t('admin.people.linkLabel')}
    locale={data.locale}
    value={value(`link.${i}.label`, links[i]?.label)}
    maxlength={100}
  />
  <Field
    id="link-url-{i}"
    name="link.{i}.url"
    type="url"
    label={t('admin.people.linkUrl')}
    locale={data.locale}
    value={value(`link.${i}.url`, links[i]?.url)}
  />
{/snippet}
