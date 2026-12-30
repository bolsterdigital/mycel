<!-- What the site puts on every page, switched off for this page or article: the announcement bar
     above it and the pre-footer under it. The hidden `…Shown` tells the save that the form showed
     the box, so a form without it keeps the stored choice (content-admin.ts).
     The landing page of a campaign has no box for the bar: no bar ever shows there (ADR 045 rule
     7), and a box that changes nothing would say otherwise. -->
<script lang="ts">
  import { Checkbox, Fieldset } from '#lib/admin/ui/index.js';
  import { ui } from '../../../i18n/index.js';

  let {
    locale,
    v,
    landing,
    collapsed,
  }: {
    /** The admin's language. */
    locale: string;
    /** The value of a field of the edit form, by its name. */
    v: (name: string) => string;
    /** The page is the landing page of a campaign. */
    landing: boolean;
    collapsed: boolean;
  } = $props();
  const t = $derived(ui(locale));
  const shown = $derived(
    landing ? (['prefooter'] as const) : (['announcement', 'prefooter'] as const)
  );
  const NAMES = {
    announcement: { name: 'noAnnouncement', copy: 'admin.content.field.noAnnouncement' },
    prefooter: { name: 'noPrefooter', copy: 'admin.content.field.noPrefooter' },
  } as const;
  const off = $derived(shown.map((part) => NAMES[part]).filter(({ name }) => v(name) === 'on'));
</script>

<Fieldset
  legend={t(landing ? 'admin.content.edit.prefooter' : 'admin.content.edit.siteParts')}
  current={off.map(({ copy }) => t(copy)).join(' · ') || undefined}
  {collapsed}
>
  {#each shown as part (part)}
    {@const { name, copy } = NAMES[part]}
    <input type="hidden" name="{part}Shown" value="1" />
    <Checkbox id={name} {name} label={t(copy)} hint={t(`${copy}Hint`)} checked={v(name) === 'on'} />
  {/each}
</Fieldset>
