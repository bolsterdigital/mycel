<!-- The fields of one block form (brief content-editor § B), rendered from the registry's field
     descriptions with the names `lib/editor/block-form.ts` reads back. Native controls only, so
     the form works without JavaScript: a localised field is one input per locale asked for (the
     edit screen asks for one, #66 PR 4, and then names no locale in its labels), rich
     text a Markdown textarea, an image the shared MediaPicker (brief media-picker), a caption a
     choice between the file's caption, none and its own, an
     optional group a "use" checkbox, a list its rows plus one empty row to add an entry. The
     controls are the shared Field, Fieldset and Checkbox (brief #56), so a block form looks like
     every other form of the admin; a refusal marks its control and is listed in the summary.
     With `groups` (MY-110 A), the content fields come first and the rarer ones (`display` and
     `source` of BLOCK_PRESENTATION) fold under those two labels; a fold with a refused field
     starts open. An image's
     caption says what it inherits from the file; its alt field is marked for the screen's
     script, which hides it while the image is decorative and the field is empty.
     A row's list is shown as the row the site shows: its entries side by side, typed in place, its
     style a choice above them. A gallery's is a grid of photos (`PhotoGrid`): chosen from the
     library, with the fields of one photo in a dialog. Adding, moving and removing an entry are
     submits to `arrange`, which shows the form again with nothing saved, so both change the same
     way with and without JavaScript. -->
<script lang="ts">
  import HeroAltRow from '../ui/edit/HeroAltRow.svelte';
  import WritingSurface from '#lib/editor/WritingSurface.svelte';
  import { toTiptap } from '#lib/editor/article-document.js';
  import { mediaKeyOf, type Arranged } from '#lib/editor/block-form.js';
  import { fromMarkdown } from '#lib/editor/markdown.js';
  import {
    BLOCK_DEFINITIONS,
    CHART_SLOTS,
    CHART_TYPES,
    defaultSlot,
    seriesOf,
    type BlockField,
    type BlockType,
    type ChartType,
  } from '@mycel/core';
  import { readTable, writeNumber } from '#lib/editor/chart-table.js';
  import { BLOCK_PRESENTATION } from '../block-presentation.js';
  import { fieldWords } from '../issue-label.js';
  import RowCard from './RowCard.svelte';
  import TargetPicker from './TargetPicker.svelte';
  import {
    ArrangeMenu,
    Button,
    Checkbox,
    Choices,
    Field,
    Fieldset,
    Icon,
    MediaPicker,
    PhotoCaption,
    PhotoGrid,
    Fold,
  } from '../ui/index.js';
  import type { MediaChoice } from '../media-choice.js';
  import { fill, isUiKey, ui, type UiKey } from '../../../i18n/index.js';
  import { shortId, withAbsent } from '../people/absent.js';

  interface Option {
    id: string;
    label: string;
    type?: 'article' | 'page';
  }
  interface Props {
    fields?: readonly BlockField[];
    block?: {
      type: BlockType;
      image: {
        description?: {
          image: string;
          alt: Record<string, string> | null;
          locales: readonly string[];
          missing?: boolean;
        };
      } | null;
    };
    values: Record<string, string>;
    locales: readonly string[];
    /** Unique per block on the page; element ids are `<idPrefix>-<name without prefix>`. */
    idPrefix: string;
    /** In front of every field name, for a block inside the one edit form (`b.<id>.`, #66 PR 2). */
    prefix?: string;
    media: readonly MediaChoice[];
    /** The tenant's admin root, for the media picker's thumbnails, search and upload. */
    base: string;
    /** The operator may upload (`media:write`): the picker offers it. */
    upload: boolean;
    items?: readonly Option[];
    references?: {
      workspace?: unknown;
      forms?: readonly Option[] | null;
      /** The site's own campaigns that are not archived (ADR 033 rule 4); null: not offered. */
      campaigns?: readonly Option[] | null;
      videos?: readonly Option[];
      /** Every podcast of the site, one that is off with that word; null: not offered. */
      podcastChoices?: readonly Option[] | null;
      items: readonly Option[];
      people: readonly Option[];
      personGroups: readonly Option[];
      /** The site's sections, for an overview's filter; absent: the id is typed. */
      sectionChoices?: readonly Option[];
      /** The site's dossier pages, for an overview's dossier filter (MY-260). */
      dossierChoices?: readonly Option[];
    };
    people?: readonly Option[];
    personGroups?: readonly Option[];
    /** What the last save refused, by form name: marked `aria-invalid`. */
    issues: readonly { name: string; copy: string; values?: Record<string, string> }[];
    locale: string;
    /** The legends of the two folds; without them every field stands in the open. */
    groups?: { display: string; source: string } | undefined;
    /** The page is a wide one, which decides some fields itself (`readingOnly`). */
    wide?: boolean;
    /** What a button of a list just did, when the form came back from one (`arrange`). */
    arranged?: Arranged | undefined;
    imageDescription?: {
      image: string;
      alt: Record<string, string> | null;
      locales: readonly string[];
      missing?: boolean;
    };
  }
  let {
    fields: suppliedFields,
    block,
    values,
    locales,
    idPrefix,
    prefix = '',
    media,
    base,
    upload,
    references,
    items = [],
    people = [],
    personGroups = [],
    issues,
    locale,
    groups,
    wide = false,
    arranged,
    imageDescription: suppliedDescription,
  }: Props = $props();
  const fields = $derived(suppliedFields ?? (block ? BLOCK_DEFINITIONS[block.type].fields : []));
  const imageDescription = $derived(suppliedDescription ?? block?.image?.description);
  const t = $derived(ui(locale));
  const invalid = $derived(issues.map((issue) => issue.name));
  const shape = $derived(block && BLOCK_PRESENTATION[block.type]);
  /** How the editor shows one of the block's lists, when not as rows of fields. */
  const row = $derived(shape?.row);
  const tiles = $derived(shape?.tiles);
  /** The top-level keys that stand in a fold. */
  const folds = $derived(
    groups && shape
      ? [
          { label: groups.display, keys: shape.display },
          { label: groups.source, keys: shape.source },
        ].filter(({ keys }) => keys.length)
      : []
  );
  /** An erased person's id still in the block (ADR 034): shown, removable, never offered. */
  const absentLabel = (id: string) => fill(t('admin.people.absent'), { id: shortId(id) });
  /** The edit screen's `arrange` action, in the locale the form shows, as every action carries. */
  const arrange = $derived(`?/arrange&locale=${encodeURIComponent(locales[0] ?? '')}`);
  const label = (key: string) => t(`admin.block.field.${key}` as UiKey);
  /** A field may name a value its own way (`variant.full`: "With form", not the width "Full"). */
  const option = (o: string, field?: string) => {
    const own = `admin.block.option.${field}.${o}`;
    return t(field && isUiKey(own) ? own : (`admin.block.option.${o}` as UiKey));
  };
  const layoutName = $derived(`${prefix}p.layout`);
  const pinName = $derived(`${prefix}p.pinned`);
  let layoutDraft = $state.raw<{
    initial: Record<string, string>;
    choice: string;
    pins: string[];
  }>();
  const layout = $derived(
    layoutDraft?.initial === values ? layoutDraft.choice : values[layoutName]
  );
  const overview = $derived(block?.type === 'overview');
  const opening = $derived(overview && layout === 'opening');
  const v = (name: string) => values[name] ?? '';
  const pins = $derived(
    layoutDraft?.initial === values
      ? layoutDraft.pins
      : Array.from({ length: Number(v(`${pinName}.rows`)) || 0 }, (_, i) =>
          v(`${pinName}.${i}.itemId`)
        )
  );
  function changeLayout(event: Event & { currentTarget: HTMLSelectElement }) {
    const form = event.currentTarget.form;
    if (!form) return;
    const posted = new FormData(form);
    const count = Number(posted.get(`${pinName}.rows`)) || 0;
    layoutDraft = {
      initial: values,
      choice: event.currentTarget.value,
      pins: Array.from({ length: count }, (_, i) =>
        String(posted.get(`${pinName}.${i}.itemId`) ?? '')
      ),
    };
  }
  const offeredArticles = $derived(
    (references?.items ?? items).filter((o) => o.type === 'article')
  );
  const id = (name: string) => `${idPrefix}-${name.slice(prefix.length).replaceAll('.', '-')}`;
  const bad = (name: string) => invalid.includes(name);
  const help = $derived(`${idPrefix}-markdown-help`);
  /** " (en)" after a localised label, only when the form shows more than one locale. */
  const per = (l: string) => (locales.length > 1 ? ` (${l})` : '');
  const prose = (value: string) => {
    const read = fromMarkdown(value);
    return read.ok ? toTiptap(read.doc) : null;
  };
  /**
   * What the editor opens with: after a refused save its own posted document, because the textarea
   * behind it still holds the words it loaded (#130). Rejected: writing every keystroke back into
   * the textarea, which would run Markdown over a document on each change.
   */
  const surfaceContent = (name: string) => {
    const posted = v(`${name}.editor`);
    if (!posted) return prose(v(name));
    try {
      return JSON.parse(posted) as ReturnType<typeof prose>;
    } catch {
      return prose(v(name));
    }
  };
  /** The file a caption field's image points at, for the caption it inherits. */
  const assetOf = (captionName: string) =>
    media.find((m) => m.id === v(captionName.replace(/caption$/, 'mediaId')));
  const inGroup = (key: string) =>
    folds.some(({ keys }) => keys.includes(key)) ||
    key === tiles?.list ||
    (!!row && (key === row.list || key === row.style));
  const listOf = (key: string | undefined) =>
    fields.find(
      (f): f is Extract<BlockField, { kind: 'list' }> => f.key === key && f.kind === 'list'
    );
  const rowList = $derived(listOf(row?.list));
  const photoList = $derived(listOf(tiles?.list));
  const photosName = $derived(`${prefix}p.${tiles?.list}`);
  /** A gallery without photos asks one thing; how it looks comes once there is something to see. */
  const unfilled = $derived(!!photoList && !Number(v(`${photosName}.rows`)));
  const rowStyle = $derived(
    row
      ? fields.find(
          (f): f is Extract<BlockField, { kind: 'choice' }> =>
            f.key === row.style && f.kind === 'choice'
        )
      : undefined
  );
  /** A group starts open when a refusal names one of its fields. */
  const refusedIn = (keys: readonly string[]) =>
    keys.some((k) => invalid.some((name) => name.startsWith(`${prefix}p.${k}`)));
  /** A field with a `when` shows while the block's choice holds one of its values (a chart's type). */
  const shown = (f: BlockField) =>
    f.kind !== 'computed' &&
    !(wide && shape?.readingOnly?.includes(f.key)) &&
    (!opening || ['layout', 'pinned', 'width'].includes(f.key)) &&
    (!f.when || f.when.is.includes(v(`${prefix}p.${f.when.key}`)));
  /** The chart type the form shows, for the table's hint and the choices made from the table. */
  const chartType = $derived.by((): ChartType | null => {
    const chosen = v(`${prefix}p.chart`);
    return (CHART_TYPES as readonly string[]).includes(chosen) ? (chosen as ChartType) : null;
  });
  /** The table the form shows, read as the server reads it, in the first locale of the form. */
  const chartTable = $derived(
    readTable(v(`${prefix}p.table.${locales[0] ?? locale}`), locales[0] ?? locale, chartType)
  );
  const pickOptions = (of: 'row' | 'series' | 'count'): Option[] =>
    of === 'series'
      ? chartTable.columns.slice(1).map((c, i) => ({ id: String(i + 1), label: c }))
      : chartTable.rows.map((r, i) => ({
          id: String(of === 'count' ? i + 1 : i),
          label: of === 'count' ? String(i + 1) : String(r[0] ?? i + 1),
        }));
  const personOptions = (chosen: string) =>
    withAbsent(
      references?.people ?? people,
      (o) => o.id,
      [chosen],
      (absent) => ({ id: absent, label: absentLabel(absent) })
    );
  const hasRichText = (fs: readonly BlockField[]): boolean =>
    fs.some((f) => f.kind === 'rich-text' || ('fields' in f && hasRichText(f.fields)));
</script>

{#snippet input(name: string, text: string, multiline = false, start = false)}
  <Field id={id(name)} label={text} {locale} invalid={bad(name)}>
    {#snippet control(attributes)}
      {#if multiline}
        <textarea {name} rows="3" {...attributes}>{v(name)}</textarea>
      {:else}
        <!-- svelte-ignore a11y_autofocus (where a dialog starts; on a page nothing asks for it) -->
        <input {name} type="text" value={v(name)} {...attributes} autofocus={start} />
      {/if}
    {/snippet}
  </Field>
{/snippet}

{#snippet dateInput(name: string, text: string)}
  <Field id={id(name)} label={text} {locale} invalid={bad(name)}>
    {#snippet control(attributes)}
      <input {name} type="date" value={v(name)} {...attributes} />
    {/snippet}
  </Field>
{/snippet}

{#snippet select(name: string, text: string, options: readonly Option[], empty?: string)}
  <Field id={id(name)} label={text} {locale} invalid={bad(name)}>
    {#snippet control(attributes)}
      <select {name} {...attributes}>
        {#if empty !== undefined}<option value="">{empty}</option>{/if}
        {#each options as o (o.id)}
          <option value={o.id} selected={v(name) === o.id}>{o.label}</option>
        {/each}
      </select>
    {/snippet}
  </Field>
{/snippet}

{#snippet field(f: BlockField, name: string)}
  {#if overview && name === layoutName && f.kind === 'choice'}
    <Field id={id(name)} label={label(f.key)} {locale} invalid={bad(name)}>
      {#snippet control(attributes)}
        <select {name} {...attributes} onchange={changeLayout}>
          {#each f.options.filter((o) => !references?.workspace || o !== 'opening' || layout === 'opening') as o (o)}
            <option value={o} selected={(layout || f.options[0]) === o}>{option(o, f.key)}</option>
          {/each}
        </select>
      {/snippet}
    </Field>
  {:else if overview && name === pinName && (opening || layoutDraft?.initial === values)}
    {@const count = opening ? Math.max(1, pins.filter(Boolean).length) : pins.length}
    {@const chosenPins = opening ? pins.filter(Boolean) : pins}
    <input type="hidden" name="{name}.rows" value={count} />
    {#if opening}
      <p class="ui-hint">
        {t(count > 1 ? 'admin.block.opening.chooseOne' : 'admin.block.opening.hint')}
      </p>
    {/if}
    {#each Array.from({ length: count }, (_, i) => i) as i (i)}
      {@const fieldName = `${name}.${i}.itemId`}
      {@const chosen = chosenPins[i] ?? ''}
      {@const available = opening ? offeredArticles : (references?.items ?? items)}
      {@const choices = withAbsent(
        available,
        (o) => o.id,
        [chosen].filter(Boolean),
        (id) => (references?.items ?? items).find((o) => o.id === id) ?? { id, label: shortId(id) }
      )}
      {#snippet itemSelect()}
        <Field
          id={id(fieldName)}
          label={opening ? t('admin.block.opening.lead') : label('itemId')}
          {locale}
          invalid={bad(fieldName) || bad(name)}
        >
          {#snippet control(attributes)}
            <select name={fieldName} {...attributes}>
              <option value="">{t('admin.block.none')}</option>
              {#each choices as item (item.id)}
                <option value={item.id} selected={chosen === item.id}>{item.label}</option>
              {/each}
            </select>
          {/snippet}
        </Field>
      {/snippet}
      {#if opening}
        <TargetPicker
          id={id(fieldName)}
          choices="{base}/content/choices?type=article&locale={encodeURIComponent(
            locales[0] ?? locale
          )}"
          {locale}
          label={t('admin.block.opening.lead')}
          itemOnly
          refused={bad(fieldName) || bad(name)}
        >
          {@render itemSelect()}
        </TargetPicker>
      {:else}
        {@render itemSelect()}
      {/if}
    {/each}
  {:else if f.kind === 'text'}
    {#if imageDescription && name === `${prefix}p.alt`}
      {@const work = locales[0] ?? locale}
      {@const saved = imageDescription}
      <HeroAltRow
        {locale}
        {work}
        locales={saved.locales}
        image={v(`${prefix}p.mediaId`)}
        savedImage={saved.image}
        text={v(`${name}.${work}`)}
        savedText={saved.alt?.[work] ?? ''}
        others={Object.fromEntries(
          saved.locales.filter((l) => l !== work).map((l) => [l, saved.alt?.[l]])
        )}
        clearing={v(`${prefix}imageAltClear`) === 'on'}
        flagged={bad(`${name}.${work}`) || bad(name)}
        fieldId={id(`${name}.${work}`)}
        fieldName={`${name}.${work}`}
        clearName={`${prefix}imageAltClear`}
        markerName={`${prefix}imageAltShown`}
        missing={saved.missing ?? false}
        missingName={`${prefix}imageAltMissing`}
        imageName={`${prefix}p.mediaId`}
        block
      />
    {:else if f.localized && f.key === 'alt'}
      <div class="ui-block-alt" data-alt-of={name.replace(/alt$/, 'decorative')}>
        {#each locales as l (l)}
          {@render input(`${name}.${l}`, `${label(f.key)}${per(l)}`, f.multiline)}
        {/each}
      </div>
    {:else if f.localized}
      {#each locales as l (l)}
        {@render input(`${name}.${l}`, `${label(f.key)}${per(l)}`, f.multiline)}
      {/each}
    {:else}
      {@render input(name, label(f.key), f.multiline)}
    {/if}
  {:else if f.kind === 'caption'}
    {#each locales as l (l)}
      <Fieldset legend="{label(f.key)}{per(l)}">
        {@render select(
          `${name}.${l}.mode`,
          t('admin.block.caption.mode'),
          (['inherit', 'hide', 'own'] as const).map((m) => ({
            id: m,
            label: t(`admin.block.caption.${m}`),
          }))
        )}
        {@render input(`${name}.${l}`, t('admin.block.caption.own'), true)}
        {@const asset = assetOf(name)}
        {#if asset?.card}
          <p class="ui-hint">
            {asset.card.caption[l]?.trim()
              ? fill(t('admin.block.caption.inherited'), { caption: asset.card.caption[l]! })
              : t('admin.block.caption.noneInherited')}
          </p>
        {/if}
      </Fieldset>
    {/each}
  {:else if f.kind === 'rich-text'}
    {#each locales as l (l)}
      {#if prefix !== 'new.' && surfaceContent(`${name}.${l}`)}
        <WritingSurface
          content={surfaceContent(`${name}.${l}`)}
          name="{name}.{l}.editor"
          {locale}
          contentLocale={l}
          nativeId={id(`${name}.${l}`)}
          value={v(`${name}.${l}.editor`)}
        />
      {/if}
      <Field
        id={id(`${name}.${l}`)}
        label="{label(f.key)}{per(l)}"
        {locale}
        invalid={bad(`${name}.${l}`)}
      >
        {#snippet control(attributes)}
          <textarea name="{name}.{l}" rows="8" {...attributes} aria-describedby={help}
            >{v(`${name}.${l}`)}</textarea
          >
        {/snippet}
      </Field>
    {/each}
  {:else if f.kind === 'media'}
    <MediaPicker
      id={id(name)}
      {name}
      label={label(f.key)}
      {locale}
      value={v(name)}
      options={media}
      accept={f.accept ?? 'image'}
      {base}
      {upload}
      invalid={bad(name)}
    />
  {:else if f.kind === 'reference' && f.to === 'form' && references?.forms}
    {@const chosen = v(name)}
    {@const available = references.forms}
    {@const found = available.some((o) => o.id === chosen)}
    {@render select(
      name,
      t('admin.block.form.choose'),
      chosen && !found
        ? [{ id: chosen, label: fill(t('admin.block.form.unknown'), { id: chosen }) }, ...available]
        : available,
      t('admin.block.none')
    )}
    {#if available.length}
      <p class="ui-hint">
        <a href="{base}/forms">{t('admin.block.form.definition')}</a>
      </p>
    {/if}
  {:else if f.kind === 'reference' && f.to === 'video'}
    {@const chosen = v(name)}
    {@const available = references?.videos ?? []}
    {@render select(
      name,
      t('admin.video.choose'),
      chosen && !available.some((o) => o.id === chosen)
        ? [{ id: chosen, label: chosen }, ...available]
        : available,
      t('admin.block.none')
    )}
    <p class="ui-hint"><a href="{base}/media/video">{t('admin.video.title')}</a></p>
  {:else if f.kind === 'reference' && f.to === 'campaign' && references?.campaigns}
    {@const chosen = v(name)}
    {@const available = references.campaigns}
    {@render select(
      name,
      t('admin.block.campaign.choose'),
      chosen && !available.some((o) => o.id === chosen)
        ? [
            { id: chosen, label: fill(t('admin.block.campaign.unknown'), { id: chosen }) },
            ...available,
          ]
        : available,
      t('admin.block.none')
    )}
    <p class="ui-hint">
      {t('admin.block.campaign.live')}
      <a href="{base}/campaigns">{t('admin.block.campaign.manage')}</a>
    </p>
  {:else if f.kind === 'reference' && f.to === 'podcast' && references?.podcastChoices}
    {@const chosen = v(name)}
    {@const available = references.podcastChoices}
    {@render select(
      name,
      label(f.key),
      chosen && !available.some((o) => o.id === chosen)
        ? [
            { id: chosen, label: fill(t('admin.block.podcast.unknown'), { id: chosen }) },
            ...available,
          ]
        : available,
      t('admin.block.none')
    )}
    <p class="ui-hint">
      {t('admin.block.podcast.live')}
      <a href="{base}/podcasts">{t('admin.block.podcast.manage')}</a>
    </p>
  {:else if f.kind === 'reference' && f.to === 'section' && references?.sectionChoices}
    {@render select(name, label(f.key), references.sectionChoices, t('admin.block.section.all'))}
    <p class="ui-hint">{t('admin.block.section.articles')}</p>
  {:else if f.kind === 'reference' && f.key === 'dossierId' && references?.dossierChoices}
    {@const chosen = v(name)}
    {@const available = references.dossierChoices}
    {@render select(
      name,
      label(f.key),
      chosen && !available.some((o) => o.id === chosen)
        ? [
            { id: chosen, label: fill(t('admin.block.dossier.unknown'), { id: chosen }) },
            ...available,
          ]
        : available,
      t('admin.block.dossier.all')
    )}
    <p class="ui-hint">{t('admin.block.dossier.sources')}</p>
  {:else if f.kind === 'reference' && f.to === 'item'}
    {@render select(name, label(f.key), references?.items ?? items, t('admin.block.none'))}
  {:else if f.kind === 'reference' && f.key === 'photographerPersonId'}
    <Choices
      id={id(name)}
      {name}
      legend={label(f.key)}
      {locale}
      searchable
      selected={[v(name)]}
      options={[
        { value: '', label: t('admin.block.none') },
        ...personOptions(v(name)).map((p) => ({ value: p.id, label: p.label })),
      ]}
    />
  {:else if f.kind === 'reference' && (f.to === 'person' || f.to === 'person_group')}
    {@render select(
      name,
      label(f.key),
      f.to === 'person' ? personOptions(v(name)) : (references?.personGroups ?? personGroups),
      t('admin.block.none')
    )}
  {:else if f.kind === 'reference'}
    {@render input(name, label(f.key))}
  {:else if f.kind === 'choice'}
    {@render select(
      name,
      label(f.key),
      f.options.map((o) => ({ id: o, label: option(o, f.key) }))
    )}
  {:else if f.kind === 'date'}
    {@render dateInput(name, label(f.key))}
  {:else if f.kind === 'boolean' && !(imageDescription && name === `${prefix}p.decorative`)}
    <Checkbox id={id(name)} {name} label={label(f.key)} checked={v(name) === 'on'} />
  {:else if f.kind === 'actions'}
    {#each Array.from({ length: f.max }, (_, i) => i) as i (i)}
      <Fieldset legend={fill(t('admin.block.action'), { n: i + 1 })}>
        {#each locales as l (l)}
          {@render input(`${name}.${i}.label.${l}`, `${t('admin.block.field.label')}${per(l)}`)}
        {/each}
        {@const target = `${name}.${i}.target`}
        <TargetPicker
          id={id(target)}
          choices="{base}/content/choices?locale={encodeURIComponent(locales[0] ?? locale)}"
          {locale}
          refused={bad(target) || bad(`${name}.${i}.url`)}
        >
          {@render select(
            target,
            t('admin.block.field.target'),
            [{ id: 'url', label: t('admin.block.target.url') }, ...(references?.items ?? items)],
            t('admin.block.none')
          )}
          {@render input(`${name}.${i}.url`, t('admin.block.field.url'))}
        </TargetPicker>
      </Fieldset>
    {/each}
  {:else if f.kind === 'chart-table'}
    {#each locales as l (l)}
      <Field
        id={id(`${name}.${l}`)}
        label="{label(f.key)}{per(l)}"
        {locale}
        invalid={bad(`${name}.${l}`)}
        hintInline
        hint="{t('admin.chart.table.paste')} {fill(t('admin.chart.table.numbers'), {
          example: `${new Intl.NumberFormat(l).format(1284)} · ${writeNumber(39.5, l)}`,
        })}{chartType ? ` ${t(`admin.chart.shape.${chartType}`)}` : ''}"
      >
        {#snippet control(attributes)}
          <textarea
            name="{name}.{l}"
            rows="8"
            spellcheck="false"
            class="ui-chart-table"
            {...attributes}>{v(`${name}.${l}`)}</textarea
          >
        {/snippet}
      </Field>
    {/each}
  {:else if f.kind === 'chart-colours'}
    {@const series = chartType ? seriesOf(chartType, chartTable) : []}
    {#if series.length}
      <Fieldset legend={label(f.key)}>
        {#each series as s, i (i)}
          {@const chosen = v(`${name}.${i}`) || defaultSlot(i)}
          <Field
            id={id(`${name}.${i}`)}
            label={fill(t('admin.chart.colour.of'), { name: s })}
            {locale}
            invalid={bad(`${name}.${i}`)}
            size="m"
          >
            {#snippet control(attributes)}
              <select name="{name}.{i}" {...attributes}>
                {#each CHART_SLOTS as slot (slot)}
                  <option value={slot} selected={chosen === slot}
                    >{t(`admin.chart.slot.${slot}`)}</option
                  >
                {/each}
              </select>
            {/snippet}
          </Field>
        {/each}
      </Fieldset>
    {:else if chartType && chartType !== 'key-figures'}
      <p class="ui-hint">{t('admin.chart.colour.later')}</p>
    {/if}
  {:else if f.kind === 'chart-pick'}
    {@const options = pickOptions(f.of)}
    {#if options.length}
      {@render select(
        name,
        label(f.key),
        options,
        f.optional
          ? t(f.of === 'count' ? 'admin.chart.pick.all' : 'admin.chart.pick.none')
          : undefined
      )}
    {:else}
      <p class="ui-hint">{label(f.key)}: {t('admin.chart.pick.later')}</p>
    {/if}
  {:else if f.kind === 'group'}
    {@const media = f.optional === 'omit' ? mediaKeyOf(f) : undefined}
    <Fieldset
      legend={label(f.key)}
      hint={block?.type === 'row' && media ? t('admin.block.row.imageHint') : undefined}
    >
      {#if f.optional === 'omit' && !media}
        <Checkbox
          id={id(`${name}.present`)}
          name="{name}.present"
          label={fill(t('admin.block.use'), { what: label(f.key) })}
          checked={v(`${name}.present`) === 'on'}
        />
      {/if}
      {#if media}
        <!-- What belongs to an image shows once there is one (block-row.css), also unscripted. -->
        {#each f.fields.filter((sub) => sub.key === media) as sub (sub.key)}
          {@render field(sub, `${name}.${sub.key}`)}
        {/each}
        <div class="ui-image-use">
          {#each f.fields.filter((sub) => sub.key !== media) as sub (sub.key)}
            {#if sub.kind === 'group'}
              <Fold
                class="ui-block-group"
                label={t('admin.block.group.source')}
                open={invalid.some((n) => n.startsWith(`${name}.${sub.key}`))}
              >
                {@render field(sub, `${name}.${sub.key}`)}
              </Fold>
            {:else}{@render field(sub, `${name}.${sub.key}`)}{/if}
          {/each}
        </div>
      {:else}
        {#each f.fields as sub (sub.key)}
          {@render field(sub, `${name}.${sub.key}`)}
        {/each}
      {/if}
    </Fieldset>
  {:else if f.kind === 'list'}
    {@const rows = Number(v(`${name}.rows`)) || 0}
    <input type="hidden" name="{name}.rows" value={rows} />
    {#each Array.from({ length: rows }, (_, i) => i) as i (i)}
      <Fieldset legend="{label(f.key)} {i + 1}">
        {#each f.fields as sub (sub.key)}
          {@render field(sub, `${name}.${i}.${sub.key}`)}
        {/each}
      </Fieldset>
    {/each}
    <p class="ui-hint">{t('admin.block.listHint')}</p>
  {/if}
{/snippet}

{#snippet rowEditor(
  list: Extract<BlockField, { kind: 'list' }>,
  style: Extract<BlockField, { kind: 'choice' }> | undefined,
  arrange: string
)}
  {@const name = `${prefix}p.${list.key}`}
  {@const rows = Number(v(`${name}.rows`)) || 0}
  {@const styleName = `${prefix}p.${style?.key}`}
  <div class="ui-row-editor">
    {#if style}
      <fieldset class="ui-row-style">
        <legend>{t('admin.block.row.style')}</legend>
        {#each style.options as o (o)}
          <label
            ><input
              type="radio"
              name={styleName}
              value={o}
              checked={(v(styleName) || style.options[0]) === o}
            />
            {option(o)}</label
          >
        {/each}
      </fieldset>
    {/if}
    <input type="hidden" name="{name}.rows" value={rows} />
    <ol class="ui-row-grid" data-count={rows} data-style={v(styleName) || style?.options[0]}>
      {#each Array.from({ length: rows }, (_, i) => i) as i (i)}
        <RowCard>
          <div class="ui-row-head">
            <span class="ui-row-number">{fill(t('admin.block.row.card'), { n: i + 1 })}</span>
            <ArrangeMenu
              action={arrange}
              list={name}
              index={i}
              count={rows}
              label={fill(t('admin.block.row.moreFor'), { n: i + 1 })}
              words={{
                more: t('admin.block.row.more'),
                earlier: t('admin.block.row.earlier'),
                later: t('admin.block.row.later'),
                remove: t('admin.block.row.remove'),
              }}
              kept={rows > list.min
                ? undefined
                : fill(t('admin.block.row.atLeast'), { n: list.min })}
            />
          </div>
          <input type="hidden" name="{name}.{i}.from" value={v(`${name}.${i}.from`)} />
          {#each list.fields as sub (sub.key)}
            {@render field(sub, `${name}.${i}.${sub.key}`)}
          {/each}
        </RowCard>
      {/each}
    </ol>
    <div class="ui-row-add">
      {#if rows < list.max}
        <Button
          variant="secondary"
          formaction={arrange}
          formnovalidate
          name="arrange"
          value="{name}|add|{rows}"><Icon name="plus" />{t('admin.block.row.add')}</Button
        >
      {/if}
      <span class="ui-hint">{fill(t('admin.block.row.count'), { n: rows, max: list.max })}</span>
    </div>
  </div>
{/snippet}

{#snippet photoField(index: number, key: string, photo: MediaChoice | undefined)}
  {@const f = photoList?.fields.find((candidate) => candidate.key === key)}
  {@const name = `${photosName}.${index}.${key}`}
  {#if f?.kind === 'media'}
    <MediaPicker
      id={id(name)}
      {name}
      label={label(f.key)}
      {locale}
      value={v(name)}
      options={media}
      {base}
      {upload}
      invalid={bad(name)}
      lazy
      change={t('admin.block.photos.another')}
    />
  {:else if f?.key === 'alt'}
    <!-- Most photos lack only this, so their dialog opens on it. -->
    <div class="ui-block-alt" data-alt-of="{photosName}.{index}.decorative">
      {#each locales as l, i (l)}
        {@render input(`${name}.${l}`, `${label(f.key)}${per(l)}`, false, i === 0)}
      {/each}
    </div>
  {:else if f?.kind === 'caption'}
    <PhotoCaption
      id={id(name)}
      {name}
      {values}
      {invalid}
      {locales}
      {locale}
      inherited={photo?.card?.caption}
    />
  {:else if f?.kind === 'group'}
    <Checkbox
      id={id(`${name}.present`)}
      name="{name}.present"
      label={fill(t('admin.block.use'), { what: label(f.key) })}
      checked={v(`${name}.present`) === 'on'}
    />
    {#each f.fields as sub (sub.key)}
      {@const subName = `${name}.${sub.key}`}
      {#if sub.kind === 'reference'}
        <!-- One line per person and photo: the searchable list of a single image is ten. -->
        {@render select(subName, label(sub.key), personOptions(v(subName)), t('admin.block.none'))}
      {:else}{@render field(sub, subName)}{/if}
    {/each}
  {:else if f}{@render field(f, name)}{/if}
{/snippet}

{#snippet ungrouped()}
  {#each fields as f (f.key)}
    {#if !inGroup(f.key) && shown(f)}{@render field(f, `${prefix}p.${f.key}`)}{/if}
  {/each}
{/snippet}

{#if row && rowList}{@render rowEditor(rowList, rowStyle, arrange)}{/if}
{#if photoList}
  <PhotoGrid
    id={id(photosName)}
    list={photosName}
    {values}
    {media}
    {locale}
    work={locales[0] ?? locale}
    max={photoList.max}
    action={arrange}
    {base}
    {upload}
    {arranged}
    refused={issues.map((issue) => ({
      name: issue.name,
      words: `${fieldWords(t, issue.name, locales)}: ${fill(t(issue.copy as UiKey), issue.values ?? {})}`,
    }))}
    control={photoField}
  />
{/if}
{#if unfilled}<div hidden>{@render ungrouped()}</div>{:else}{@render ungrouped()}{/if}
{#each folds as { label, keys } (label)}
  <Fold class="ui-block-group" {label} open={refusedIn(keys)} hidden={unfilled}>
    {#each fields.filter((f) => keys.includes(f.key) && shown(f)) as f (f.key)}
      {@render field(f, `${prefix}p.${f.key}`)}
    {/each}
  </Fold>
{/each}
{#if fields.length === 0}
  <p class="ui-hint">{t('admin.block.noFields')}</p>
{/if}
{#if hasRichText(fields)}
  <Fold id={help} label={t('admin.block.markdown.title')}>
    <ul>
      {#each ['headings', 'marks', 'lists', 'breaks', 'links', 'notes', 'lang', 'escape'] as k (k)}
        <li>{t(`admin.block.markdown.${k}` as UiKey)}</li>
      {/each}
    </ul>
  </Fold>
{/if}
