<!-- The block chosen but not stored yet (`lib/server/content/edit-form.ts`): its fields at its place,
     its type and place as hidden fields, and the two ways out, adding it with the save or not.
     One that came from dropped or pasted images is marked, so the screen's script puts the
     focus on the alt text and asks before leaving. Its own component since the edit screen shows
     it at three places. Rejected: the snippet in the screen, which held its file at its ceiling. -->
<script lang="ts">
  import { type BlockType } from '@mycel/core';
  import BlockFields from '../block-fields/BlockFields.svelte';
  import { Actions, Button } from '../ui/index.js';
  import type { MediaChoice } from '../media-choice.js';
  import type { Arranged } from '#lib/editor/block-form.js';
  import { fill, ui } from '../../../i18n/index.js';

  let {
    pending,
    values,
    locales,
    media,
    base,
    upload,
    references,
    items = [],
    people = [],
    personGroups = [],
    issues,
    arranged,
    locale,
    wide,
    action,
  }: {
    pending: {
      type: string;
      hidden: Record<string, string>;
      values: Record<string, string>;
      dropped: boolean;
    };
    /** What a restored session typed, on top of the pending block's own values. */
    values: Record<string, unknown>;
    locales: readonly string[];
    media: readonly MediaChoice[];
    base: string;
    upload: boolean;
    items?: readonly { id: string; label: string }[];
    references?: {
      forms?: readonly { id: string; label: string }[] | null;
      items: readonly { id: string; label: string }[];
      people: readonly { id: string; label: string }[];
      personGroups: readonly { id: string; label: string }[];
    };
    people?: readonly { id: string; label: string }[];
    personGroups?: readonly { id: string; label: string }[];
    /** What the last save refused (`BlockFields`). */
    issues: readonly { name: string; copy: string; values?: Record<string, string> }[];
    /** What a button of one of its lists just did (`BlockFields`). */
    arranged?: Arranged | undefined;
    locale: string;
    /** The page is a wide one (`BlockFields`). */
    wide: boolean;
    /** The form action of a named button, in the locale the screen shows. */
    action: (name: string) => string;
  } = $props();
  const t = $derived(ui(locale));
  const type = $derived(pending.type as BlockType);
  const typed = $derived(
    Object.fromEntries(
      Object.entries(values).filter((e): e is [string, string] => typeof e[1] === 'string')
    )
  );
</script>

<section
  id="block-new"
  class="ui-panel pending"
  aria-labelledby="block-new-title"
  data-dropped={pending.dropped ? '' : undefined}
>
  <h3 id="block-new-title">
    {fill(t('admin.block.new'), { type: t(`admin.block.type.${type}` as const) })}
  </h3>
  {#each Object.entries(pending.hidden) as [name, value] (name)}
    <input type="hidden" {name} {value} />
  {/each}
  <BlockFields
    block={{ type, image: null }}
    imageDescription={type === 'image' ? { image: '', alt: null, locales } : undefined}
    values={{ ...pending.values, ...typed }}
    {locales}
    idPrefix="b-new"
    prefix="new."
    {media}
    {base}
    {upload}
    {references}
    {items}
    {people}
    {personGroups}
    {issues}
    {arranged}
    {locale}
    {wide}
  />
  <Actions>
    <Button formaction={action('save')}>{t('admin.block.new.add')}</Button>
    <Button variant="secondary" formaction={action('discard')} formnovalidate
      >{t('admin.block.new.discard')}</Button
    >
  </Actions>
</section>
