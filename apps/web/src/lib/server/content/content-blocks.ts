// The server half of the block forms (brief content-editor § B): what a block form needs besides
// the field descriptions (the images and items a field can point at), one line per block for its
// summary, and core's refusals mapped onto the form's field names. The forms themselves come
// from `lib/editor/block-form.ts`; the actions call the block operations of the registry
// (`content.block.update`, `move`, `remove`, `insert`) with `baseRevisionId`, so a no-JS edit
// is the same command an agent sends.
//
// The pickers list a bounded page (a hundred, newest first) plus whatever the block already
// points at, like the author picker of A1, so opening and saving a form never drops a reference
// beyond the first page. Form choices use the authoring registry in `forms/editor.ts`.
// Rejected: loading every image and item of the site (unbounded), and a picker per field type in
// the component (the options belong to the tenant, not to the block).

import {
  formDefinitionName,
  BLOCK_DEFINITIONS,
  FILE_DOWNLOAD_ROWS,
  TIMELINE_ROWS,
  blockReferences,
  can,
  documentMedia,
  isUuid,
  useCases,
  type Block,
  type BlockField,
  type ContentDocument,
  type BlockType,
  type MediaCredit,
  type Principal,
  type RichTextDoc,
  type UseCaseError,
  type FormDefinition,
  type CampaignCard,
  type CampaignCardReason,
  type CampaignKind,
  type CampaignPhase,
  MAX_PAGE_SIZE,
  pickAny,
  wordsIn,
} from '@mycel/core';
import { runtime } from '../runtime.js';
import { peopleDirectory, groupDirectory } from '../people/directory.js';
import { withAssigned } from './content-admin.js';
import { dossierChoices } from './dossier-choices.js';
import { mediaChoice } from '../admin/media-choices.js';
import { richTextHtml } from '../../blocks/rich-text.js';
import { isUiKey, type UiKey } from '../../../i18n/index.js';
import type { MediaChoice } from '../../admin/media-choice.js';

export interface Option {
  type?: 'article' | 'page';
  id: string;
  label: string;
}

interface Labelled {
  slug: string;
  title: Record<string, string | undefined>;
}

/** How a picker names an item: its title in `locale` (or any), and its address. */
export function itemLabel(item: Labelled, locale: string): string {
  return `${pickAny(item.title, locale) ?? item.slug} (/${item.slug})`;
}

/** The item a split page header's button links to, which its picker must offer (MY-287). */
export const headerItems = (doc: ContentDocument): string[] =>
  doc.type === 'page' && doc.presentation?.action?.target.kind === 'item'
    ? [doc.presentation.action.target.itemId]
    : [];

/**
 * The images, items and sections the pickers offer: a page of each plus everything the blocks
 * use. Sections are `sectionChoices`, since the article's own section field already takes
 * `sections` on the edit screen; `dossierChoices` are the dossier pages an overview filters on
 * (MY-260), apart from `dossiers`, the item's own picker.
 */
export async function pickerOptions(
  principal: Principal,
  blocks: readonly Block[],
  locale: string,
  /**
   * Images chosen outside the blocks: the document's own, and what its chain shows under an empty
   * picker (the site's default too), so each has its thumbnail even when not among the newest.
   */
  alsoChosen: readonly string[] = [],
  /** Items chosen outside the blocks (a split page header's button). */
  alsoItems: readonly string[] = []
): Promise<{
  media: MediaChoice[];
  items: Option[];
  people: Option[];
  personGroups: Option[];
  sectionChoices: Option[];
  dossierChoices: Option[];
  upload: boolean;
}> {
  const { invoker } = runtime();
  const used = blockReferences(blocks);
  const orNull = <T>(p: Promise<T>) => p.catch(() => null);
  const [media, items, sectionChoices, dossiers] = await Promise.all([
    mediaChoices(principal, [
      ...new Set([...used.media, ...used.documents, ...used.audio, ...alsoChosen]),
    ]),
    invoker.run(useCases.listItems, principal, { limit: MAX_PAGE_SIZE }).then(({ items }) => {
      const label = (i: Labelled) => itemLabel(i, locale);
      return withAssigned(
        [...new Set([...used.items, ...alsoItems])],
        items.map((i) => ({ id: i.id, label: label(i), type: i.type })),
        async (itemId) => {
          const got = await orNull(invoker.run(useCases.getItem, principal, { itemId }));
          return got && { id: got.item.id, label: label(got.item), type: got.item.type };
        },
        (id) => ({ id, label: id })
      );
    }),
    invoker.run(useCases.listSections, principal, { limit: MAX_PAGE_SIZE }).then(({ sections }) =>
      withAssigned(
        used.sections,
        sections.map((s) => ({ id: s.id, label: pickAny(s.title, locale) ?? s.slug })),
        // A section that is gone keeps its id in the block until the editor picks another.
        async () => null,
        (id) => ({ id, label: id })
      )
    ),
    dossierChoices(principal, locale, []),
  ]);
  const people = (await peopleDirectory(principal, invoker)).map((p) => ({
    id: p.id,
    label: p.name,
  }));
  const personGroups = (await groupDirectory(principal, invoker)).map((g) => ({
    id: g.id,
    label: pickAny(g.name, locale) ?? g.id,
  }));
  return {
    media,
    items,
    people,
    personGroups,
    sectionChoices,
    dossierChoices: dossiers.available,
    upload: can(principal, 'media:write'),
  };
}

/**
 * What the media pickers offer: a page of the newest images and of the newest documents, each
 * picker showing its own kind, plus the ones already chosen. An
 * editor without `media:read` sees the chosen ones by id, and keeps them.
 */
export async function mediaChoices(
  principal: Principal,
  chosen: readonly string[]
): Promise<MediaChoice[]> {
  const { invoker } = runtime();
  if (!can(principal, 'media:read')) return chosen.map(missing);
  const [images, documents, audio] = await Promise.all(
    (['image', 'document', 'audio'] as const).map((kind) =>
      invoker.run(useCases.listMedia, principal, { kind, limit: MAX_PAGE_SIZE })
    )
  );
  return withAssigned(
    chosen,
    [...images!.items, ...documents!.items, ...audio!.items].map(mediaChoice),
    (id) => mediaOf(principal, id),
    missing
  );
}

/** A file the operator cannot see, or that is gone: its id is the only name there is. */
const missing = (id: string): MediaChoice => ({ id, label: id, thumb: false });

const mediaOf = (principal: Principal, id: string): Promise<MediaChoice | null> =>
  runtime()
    .invoker.run(useCases.getMedia, principal, { id })
    .then(mediaChoice, () => null);

/** Files by id, in that order, one read each: for the few a form names beside what it offers. */
export const mediaById = (principal: Principal, ids: readonly string[]): Promise<MediaChoice[]> =>
  Promise.all(ids.map(async (id) => (await mediaOf(principal, id)) ?? missing(id)));

/**
 * The files a posted form chose that the saved document does not use. One found by searching is
 * in neither the newest files nor the document's own, so the form that comes back would show it
 * as an id without a picture. Read one by one: a form adds a few, at most a gallery's worth.
 */
export function postedMedia(
  principal: Principal,
  doc: ContentDocument,
  values: Readonly<Record<string, unknown>>
): Promise<MediaChoice[]> {
  const { media, documents, audio } = blockReferences(doc.blocks);
  const used = new Set([
    ...media,
    ...documents,
    ...audio,
    ...documentMedia(doc).map((m) => m.mediaId),
  ]);
  const chosen = Object.entries(values)
    .filter(([name]) => /(?:mediaId|fileId|ImageId)$/.test(name))
    .flatMap(([, id]) => (typeof id === 'string' && isUuid(id) && !used.has(id) ? [id] : []));
  return mediaById(principal, [...new Set(chosen)]);
}

/** The text of a rich-text node and everything in it, in order. */
function textOf(node: unknown): string {
  const n = node as { text?: string; content?: unknown[] } | undefined;
  return (n?.text ?? '') + (n?.content ?? []).map(textOf).join('');
}

/** The first localised text of a block's fields in `locale`, lists and rich text included. */
function firstText(
  fields: readonly BlockField[],
  props: Record<string, unknown>,
  locale: string
): string | null {
  for (const f of fields) {
    const v = props[f.key];
    if (f.kind === 'text' && f.localized && v && typeof v === 'object') {
      const text = pickAny(v as Record<string, string>, locale);
      if (text) return text;
    }
    if (f.kind === 'list' && Array.isArray(v) && v[0]) {
      const inner = firstText(f.fields, v[0] as Record<string, unknown>, locale);
      if (inner) return inner;
    }
    if (f.kind === 'rich-text' && v && typeof v === 'object') {
      const doc = pickAny(v as Record<string, { content?: unknown[] }>, locale);
      const text = textOf(doc?.content?.[0]);
      if (text) return text;
    }
  }
  return null;
}

/** A localised value in `locale`, else in any locale that has one: a card shows what there is. */
function anyLocale<T>(v: unknown, locale: string): T | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const filled = Object.entries(v as Record<string, T | null | undefined>).filter(([, x]) => x);
  return pickAny(Object.fromEntries(filled) as Record<string, T>, locale);
}

/** One line that says which block this is: its first localised text in `locale`. */
export function summaryOf(block: Block, locale: string): string {
  const text = firstText(
    BLOCK_DEFINITIONS[block.type as BlockType].fields,
    block.props as Record<string, unknown>,
    locale
  );
  return clip(text ?? '');
}

/**
 * What a block card shows while it is folded (#66 PR 3, brief edit-screen § 9a), read from the
 * block register rather than per type: its first image (a picture says more than its alt text),
 * the caption, else the first text outside a list, and the entries of its first list one line each (the
 * questions of an FAQ). Rejected: a hand-written summary per block type, which a new type forgets.
 */
export interface BlockPreview {
  text: string;
  mediaId: string | null;
  entries: string[];
}

export function previewOf(
  block: Block,
  locale: string,
  references?: {
    people: Option[];
    personGroups: Option[];
    podcastChoices?: readonly Option[] | null;
  }
): BlockPreview {
  if (block.type === 'podcast') {
    const shown = references?.podcastChoices?.find((p) => p.id === block.props.podcastId);
    return { text: shown?.label ?? '', entries: [], mediaId: null };
  }
  if (block.type === 'people-grid') {
    const entries =
      block.props.source === 'group'
        ? (references?.personGroups
            .filter((g) => g.id === block.props.groupId)
            .map((g) => g.label) ?? [])
        : block.props.people.flatMap(
            (p) => references?.people.filter((v) => v.id === p.personId).map((v) => v.label) ?? []
          );
    return { text: entries.join(', '), entries, mediaId: null };
  }
  const fields = BLOCK_DEFINITIONS[block.type as BlockType].fields;
  const props = block.props as Record<string, unknown>;
  const local = (v: unknown): string => anyLocale<string>(v, locale) ?? '';
  const media = (fs: readonly BlockField[], ps: Record<string, unknown>): string | null => {
    for (const f of fs) {
      const v = ps[f.key];
      if (f.kind === 'media' && typeof v === 'string' && v) return v;
      if (f.kind === 'group' && v && typeof v === 'object') {
        const inner = media(f.fields, v as Record<string, unknown>);
        if (inner) return inner;
      }
    }
    return null;
  };
  const list = fields.find((f) => f.kind === 'list');
  const entries =
    list?.kind === 'list' && Array.isArray(props[list.key])
      ? (props[list.key] as Block[]).map((entry) =>
          clip(firstText(list.fields, entry as unknown as Record<string, unknown>, locale) ?? '')
        )
      : [];
  const caption = fields.find((f) => f.kind === 'caption');
  const text =
    (caption && local(props[caption.key])) ||
    firstText(
      fields.filter((f) => f.kind !== 'list'),
      props,
      locale
    ) ||
    (list ? '' : summaryOf(block, locale));
  return { text: clip(text), mediaId: media(fields, props), entries: entries.filter(Boolean) };
}

/**
 * A text block at rest (MY-110 C1, C2): what the page says, as the page sets it. Every `*From` names
 * the form fields a text comes from, so the screen's script can bring a closed block up to date
 * with what was typed; each name is a field, `|` between alternatives. `html` is the escaping walk
 * in its inert mode, and `proseFrom` the editor that holds the same text. Null for a type without
 * this view, or for a heading, text or quote with nothing to say yet: the card's summary then says
 * so. A callout, FAQ, CTA, video or form always has a view, as their schemas require words or a
 * reference. A form is `form: null` when its reference finds nothing, plus `unread` when it was not
 * looked up; `forms` holds what the lookups found (a definition is read, never copied in).
 */
export type TextRest =
  | { kind: 'heading'; text: string; from: string }
  | {
      kind: 'quote';
      text: string;
      by: string;
      variant: string;
      variantFrom: string;
      from: string;
      byFrom: readonly string[];
    }
  | { kind: 'rich-text'; html: string; proseFrom: string }
  | {
      kind: 'callout';
      variant: string;
      variantFrom: string;
      title: string;
      titleFrom: string;
      html: string;
      proseFrom: string;
    }
  | {
      kind: 'faq';
      variant: string;
      variantFrom: string;
      title: string;
      titleFrom: string;
      /** The list's field name and the locale on screen: how the script finds the rows. */
      list: string;
      locale: string;
      entries: readonly { question: string; from: string; html: string; proseFrom: string }[];
    }
  | {
      kind: 'cta';
      variant: string;
      variantFrom: string;
      title: string;
      titleFrom: string;
      body: string;
      bodyFrom: string;
      /** Always both places the form has, so one typed after opening has somewhere to show. */
      actions: readonly { label: string; from: string }[];
    }
  | {
      kind: 'cards';
      /** One place per row the form can have, so a card typed after opening shows at rest. */
      cards: readonly {
        title: string;
        titleFrom: string;
        body: string;
        bodyFrom: string;
        label: string;
        labelFrom: string;
      }[];
    }
  | {
      kind: 'file-download';
      title: string;
      titleFrom: string;
      body: string;
      bodyFrom: string;
      /** One place per row the form can have, so a file typed after opening shows at rest. */
      files: readonly { label: string; from: string }[];
    }
  | {
      kind: 'row';
      title: string;
      titleFrom: string;
      html: string;
      proseFrom: string;
      action: { label: string; from: string };
      /** The field with the image: without one the title stands beside the text. */
      imageFrom: string;
      /** The words in this locale, never another's: what the note about the length counts. */
      words: number;
    }
  /** A block known by its title: a sound file, a chart. */
  | { kind: 'audio'; title: string; titleFrom: string }
  | {
      kind: 'timeline';
      title: string;
      titleFrom: string;
      /** One place per row, by its title, in the order of the form rather than of the page. */
      events: readonly { label: string; from: string }[];
    }
  /** A paywall has no words of its own: the screen says what the boundary does. */
  | { kind: 'paywall' }
  | {
      kind: 'video';
      provider: string;
      providerFrom: string;
      title: string;
      titleFrom: string;
      caption: string;
      captionFrom: string;
    }
  | {
      kind: 'form';
      variant: string;
      /** Absent on the legacy `signup-form`, which has no variant. */
      variantFrom?: string;
      /** The block's own words; absent on the legacy `signup-form`, which has none. */
      words?: { title: string; titleFrom: string; body: string; bodyFrom: string };
      /** The reference field: what the screen cannot resolve before the save. */
      idFrom: string;
      /** The reference was not looked up: this principal may not read form definitions. */
      unread?: true;
      form: {
        name?: string;
        list: string;
        fields: readonly { type: FormDefinition['fields'][number]['type']; label: string }[];
        submit: string;
      } | null;
    }
  /**
   * A campaign card (ADR 033 rule 4): the campaign as the site shows it now in this locale, or
   * why it shows nothing. Live: it is read when the screen loads, not stored in the block.
   */
  | {
      kind: 'campaign';
      variant: string;
      variantFrom: string;
      idFrom: string;
      campaign: {
        title: string;
        kind: CampaignKind;
        phase: CampaignPhase;
        participants: number | null;
        raised: { amount: number; currency: string } | null;
        target: number | null;
      } | null;
      reason: CampaignCardReason | null;
    };

/** How many actions a CTA's form offers (`max` of its `actions` field). */
const CTA_ACTION_ROWS = 2;
const CARDS_ROWS = 6;

export function textRestOf(
  block: Block,
  locale: string,
  prefix: string,
  forms: ReadonlyMap<string, FormDefinition | null> = new Map(),
  fallback = locale,
  campaigns: ReadonlyMap<string, CampaignCard> = new Map()
): TextRest | null {
  const local = (v: unknown): string => anyLocale<string>(v, locale) ?? '';
  const field = (path: string) => `${prefix}p.${path}`;
  const inert = (v: unknown, idPrefix: string): string => {
    const doc = anyLocale<RichTextDoc>(v, locale);
    if (!doc || !textOf(doc)) return '';
    return richTextHtml(doc, {
      depth: 1,
      links: {},
      base: '',
      idPrefix,
      footnotes: '',
      footnoteBack: '',
      inert: true,
    });
  };
  if (block.type === 'heading') {
    const text = local(block.props.text);
    return text ? { kind: 'heading', text, from: field(`text.${locale}`) } : null;
  }
  if (block.type === 'quote') {
    const { text, attribution: by, variant } = block.props;
    return {
      kind: 'quote',
      text: local(text),
      // As the page prints it (`Quote.svelte`): the source, else the bare address.
      by: [by.name, local(by.role), local(by.source) || by.url].filter(Boolean).join(', '),
      variant,
      variantFrom: field('variant'),
      from: field(`text.${locale}`),
      byFrom: [
        field('attribution.name'),
        field(`attribution.role.${locale}`),
        `${field(`attribution.source.${locale}`)}|${field('attribution.url')}`,
      ],
    };
  }
  if (block.type === 'rich-text') {
    const html = inert(block.props.content, block.id);
    return html ? { kind: 'rich-text', html, proseFrom: field(`content.${locale}.editor`) } : null;
  }
  if (block.type === 'callout') {
    return {
      kind: 'callout',
      variant: block.props.variant,
      variantFrom: field('variant'),
      title: local(block.props.title),
      titleFrom: field(`title.${locale}`),
      html: inert(block.props.body, block.id),
      proseFrom: field(`body.${locale}.editor`),
    };
  }
  if (block.type === 'faq') {
    return {
      kind: 'faq',
      variant: block.props.variant,
      variantFrom: field('variant'),
      title: local(block.props.title),
      titleFrom: field(`title.${locale}`),
      list: field('entries'),
      locale,
      entries: block.props.entries.map((entry, i) => ({
        question: local(entry.question),
        from: field(`entries.${i}.question.${locale}`),
        html: inert(entry.answer, `${block.id}-${i}`),
        proseFrom: field(`entries.${i}.answer.${locale}.editor`),
      })),
    };
  }
  // A legacy hero's words are a CTA's: a title, a text and up to two actions. Its picture stands
  // above them on the screen (`imageRestOf`).
  if (block.type === 'cta' || block.type === 'hero') {
    return {
      kind: 'cta',
      variant: block.props.variant,
      variantFrom: field('variant'),
      title: local(block.props.title),
      titleFrom: field(`title.${locale}`),
      body: local(block.props.body),
      bodyFrom: field(`body.${locale}`),
      actions: Array.from({ length: CTA_ACTION_ROWS }, (_, i) => ({
        label: local(block.props.actions[i]?.label),
        from: field(`actions.${i}.label.${locale}`),
      })),
    };
  }
  if (block.type === 'cards') {
    return {
      kind: 'cards',
      cards: Array.from({ length: CARDS_ROWS }, (_, i) => {
        const card = block.props.cards[i];
        return {
          title: local(card?.title),
          titleFrom: field(`cards.${i}.title.${locale}`),
          body: local(card?.body),
          bodyFrom: field(`cards.${i}.body.${locale}`),
          label: local(card?.actions[0]?.label),
          labelFrom: field(`cards.${i}.actions.0.label.${locale}`),
        };
      }),
    };
  }
  if (block.type === 'file-download') {
    return {
      kind: 'file-download',
      title: local(block.props.title),
      titleFrom: field(`title.${locale}`),
      body: local(block.props.body),
      bodyFrom: field(`body.${locale}`),
      files: Array.from({ length: FILE_DOWNLOAD_ROWS }, (_, i) => ({
        label: local(block.props.files[i]?.name),
        from: field(`files.${i}.name.${locale}`),
      })),
    };
  }
  if (block.type === 'row') {
    return {
      kind: 'row',
      title: local(block.props.title),
      titleFrom: field(`title.${locale}`),
      html: inert(block.props.body, block.id),
      proseFrom: field(`body.${locale}.editor`),
      action: {
        label: local(block.props.actions[0]?.label),
        from: field(`actions.0.label.${locale}`),
      },
      imageFrom: field('image.mediaId'),
      words: wordsIn(block.props.body[locale]),
    };
  }
  if (block.type === 'audio' || block.type === 'chart') {
    return { kind: 'audio', title: local(block.props.title), titleFrom: field(`title.${locale}`) };
  }
  if (block.type === 'timeline') {
    return {
      kind: 'timeline',
      title: local(block.props.title),
      titleFrom: field(`title.${locale}`),
      events: Array.from({ length: TIMELINE_ROWS }, (_, i) => ({
        label: local(block.props.events[i]?.title),
        from: field(`events.${i}.title.${locale}`),
      })),
    };
  }
  if (block.type === 'paywall') return { kind: 'paywall' };
  if (block.type === 'video-embed') {
    return {
      kind: 'video',
      provider: block.props.provider,
      providerFrom: field('provider'),
      title: local(block.props.title),
      titleFrom: field(`title.${locale}`),
      caption: local(block.props.caption),
      captionFrom: field(`caption.${locale}`),
    };
  }
  if (block.type === 'campaign-card') {
    const card = campaigns.get(block.props.campaignId);
    return {
      kind: 'campaign',
      variant: block.props.variant,
      variantFrom: field('variant'),
      idFrom: field('campaignId'),
      campaign: card?.available
        ? {
            title: card.landing.title,
            kind: card.kind,
            phase: card.phase,
            participants: card.counter?.participants ?? null,
            raised: card.counter?.raised ?? null,
            target: card.counter?.target ?? null,
          }
        : null,
      reason: card && !card.available ? card.reason : null,
    };
  }
  if (block.type === 'form' || block.type === 'signup-form') {
    const form = forms.get(block.props.formId);
    return {
      kind: 'form',
      variant: block.type === 'form' ? block.props.variant : 'default',
      ...(block.type === 'form'
        ? {
            variantFrom: field('variant'),
            words: {
              title: local(block.props.title),
              titleFrom: field(`title.${locale}`),
              body: local(block.props.body),
              bodyFrom: field(`body.${locale}`),
            },
          }
        : {}),
      idFrom: field('formId'),
      ...(forms.has(block.props.formId) ? {} : { unread: true as const }),
      form: form
        ? {
            name: formDefinitionName(form, locale, fallback),
            list: form.list,
            fields: form.fields.map((f) => ({ type: f.type, label: local(f.label) })),
            submit: local(form.submitLabel),
          }
        : null,
    };
  }
  return null;
}

/**
 * An image block, or the image of a row, at rest (MY-110 A): the file it shows at card scale and the caption and credit
 * the page will print, by the renderer's rule (`lib/blocks/resolve.ts`): the block's own caption
 * wins and an empty one hides the file's; the block's credit replaces the file's. `card` is null
 * when the file cannot be shown, so the card says so instead of showing nothing.
 */
export interface ImageRest {
  /** All description locales for the standalone image's editor; never a legacy hero override. */
  description?: {
    image: string;
    alt: Record<string, string> | null;
    locales: readonly string[];
    /** Placed without a description, not decorative (ADR 020 rule 3, 2026-11-22). */
    missing: boolean;
  };
  mediaId: string;
  /** The file's name, or its id when the operator cannot read it. */
  label: string;
  card: { file: string; width: number; height: number } | null;
  caption: string | null;
  /**
   * The form field that holds the caption and the file's own words, so the screen's script can
   * follow the caption's mode at close; null on a hero, whose picture has no caption here.
   */
  captionSource: { from: string; inherited: string } | null;
  credit: MediaCredit | null;
  /** Where a crop keeps its focus, for a rest view that crops as the page does (a row). */
  focal: { x: number; y: number };
}

export function imageRestOf(
  block: Block,
  locale: string,
  media: readonly MediaChoice[],
  locales: readonly string[] = [],
  people: readonly Option[] = []
): ImageRest | null {
  const nested = block.type === 'hero' || block.type === 'row' ? block.props.image : undefined;
  // A legacy hero shows its picture, not its caption or credit: the page does not set them there.
  const onPage = block.type === 'image' || (block.type === 'row' && !!nested);
  if (!onPage && !nested) return null;
  const p = (nested ?? block.props) as {
    mediaId: string;
    caption?: Partial<Record<string, string>>;
    credit?: MediaCredit;
  };
  const asset = media.find((m) => m.id === p.mediaId);
  const focal = asset?.focal ?? { x: 0.5, y: 0.5 };
  if (!onPage) {
    return {
      focal,
      mediaId: p.mediaId,
      label: asset?.label ?? p.mediaId,
      card: asset?.card
        ? { file: asset.card.file, width: asset.card.width, height: asset.card.height }
        : null,
      caption: null,
      captionSource: null,
      credit: null,
    };
  }
  const description =
    block.type === 'image'
      ? {
          image: block.props.mediaId,
          alt: block.props.alt,
          locales,
          missing: !block.props.decorative && block.props.alt === null,
        }
      : undefined;
  const own = p.caption?.[locale];
  const inherited = asset?.card?.caption[locale] ?? '';
  const caption = own !== undefined ? own : inherited;
  const storedCredit = p.credit ?? asset?.card?.credit ?? null;
  const maker = storedCredit?.photographerPersonId
    ? people.find((p) => p.id === storedCredit.photographerPersonId)
    : null;
  const credit =
    storedCredit && maker ? { ...storedCredit, photographer: maker.label } : storedCredit;
  return {
    description,
    focal,
    mediaId: p.mediaId,
    label: asset?.label ?? p.mediaId,
    card: asset?.card
      ? { file: asset.card.file, width: asset.card.width, height: asset.card.height }
      : null,
    caption: caption.trim() ? caption : null,
    captionSource: {
      from: `b.${block.id}.p.${nested ? 'image.' : ''}caption.${locale}`,
      inherited,
    },
    credit: credit && (credit.work || credit.photographer) ? credit : null,
  };
}

const clip = (text: string) => (text.length > 80 ? `${text.slice(0, 79)}…` : text);

/** A refusal on one field of a block form: the field's name, catalog copy and what it fills in. */
export interface FieldIssue {
  name: string;
  copy: UiKey;
  values?: Record<string, string>;
}

const ISSUE_COPY: Record<string, UiKey> = {
  'content.overview.opening-pin': 'admin.block.opening.chooseOne',
  'content.overview.opening-article': 'admin.block.opening.article',
  'content.overview.opening-settings': 'admin.block.opening.settings',
  'i18n.localized.empty': 'admin.block.issue.required',
  'content.image.alt-required': 'admin.block.issue.altRequired',
  'content.image.decorative-alt': 'admin.block.issue.decorativeAlt',
  'content.image.alt-empty': 'admin.block.issue.required',
  'content.hero.image-required': 'admin.block.issue.heroImage',
  'content.link.unsafe': 'admin.block.issue.unsafeLink',
  'content.cta.one-action-to-continue': 'admin.block.issue.continueReading',
  'content.link.one-target': 'admin.block.issue.unsafeLink',
  'content.social-conversation.post-url': 'admin.block.issue.socialPostUrl',
  'content.video.id-invalid': 'admin.block.issue.videoId',
  'content.reference.person-group-unknown': 'admin.content.issue.referenceUnknown',
  'content.reference.author-unknown': 'admin.content.issue.referenceUnknown',
  'content.reference.author-organisation': 'admin.content.issue.authorOrganisation',
  'content.people-grid.group-required': 'admin.content.issue.referenceUnknown',
  'content.reference.item-unknown': 'admin.content.issue.referenceUnknown',
  'content.reference.form-unknown': 'admin.content.issue.referenceUnknown',
  'content.reference.campaign-unknown': 'admin.content.issue.referenceUnknown',
  'content.reference.podcast-unknown': 'admin.content.issue.referenceUnknown',
  'content.reference.media-unknown': 'admin.content.issue.referenceUnknown',
  'content.reference.media-not-image': 'admin.content.issue.mediaNotImage',
  'content.blocks.adjacent-rich-text': 'admin.block.issue.adjacentText',
  'content.blocks.merge-ambiguous': 'admin.block.issue.mergeAmbiguous',
  'content.blocks.too-many': 'admin.block.issue.tooMany',
  'content.cards.too-few': 'admin.block.issue.tooFewCards',
  'content.cards.too-many': 'admin.block.issue.tooManyCards',
  'content.stories.internal-only': 'admin.block.issue.storyInternalOnly',
  'content.stories.title-required': 'admin.block.issue.storyTitle',
  'content.stories.url-required': 'admin.block.issue.storyUrl',
  'content.stories.url-invalid': 'admin.block.issue.storyUrl',
  'content.stories.too-few': 'admin.block.issue.tooFewStories',
  'content.stories.too-many': 'admin.block.issue.tooManyStories',
  'content.audio.no-file': 'admin.block.issue.noAudio',
  'content.timeline.too-few': 'admin.block.issue.tooFewEvents',
  'content.timeline.no-date': 'admin.block.issue.noDate',
  'content.gallery.too-few': 'admin.block.issue.tooFewImages',
  'content.gallery.no-image': 'admin.block.issue.noImage',
  'content.files.too-few': 'admin.block.issue.tooFewFiles',
  'content.files.no-file': 'admin.block.issue.noFile',
  'content.reference.media-not-document': 'admin.content.issue.mediaNotDocument',
  'content.reference.media-not-audio': 'admin.content.issue.mediaNotAudio',
  'entitlements.feature-off': 'admin.block.issue.notIncluded',
  'editor.markdown.unclosed-link': 'admin.block.issue.unclosedLink',
  'editor.markdown.unknown-footnote': 'admin.block.issue.unknownFootnote',
  'editor.markdown.list-item-start': 'admin.block.issue.listItemStart',
  'editor.markdown.invalid': 'admin.block.issue.richText',
};

const CHART_ISSUE = 'content.chart.';

/**
 * Catalog copy for an issue key of core, of the Markdown reader or of the chart table. A chart
 * issue's copy is by its code (MY-324), with a wording of its own for an exact column count and
 * for a table without rows.
 */
export function issueCopy(message: string, params?: Record<string, string>): UiKey {
  if (message === 'editor.chart.shape') return 'admin.chart.issue.shape';
  if (message === 'editor.chart.number') return 'admin.chart.issue.number';
  if (message === 'editor.chart.translated') return 'admin.chart.issue.translated';
  if (message.startsWith(CHART_ISSUE)) {
    const code = message.slice(CHART_ISSUE.length);
    const key =
      code === 'columns' && params?.min === params?.max
        ? 'admin.chart.issue.columns.exact'
        : code === 'rows' && params?.max === undefined
          ? 'admin.chart.issue.rows.atLeast'
          : `admin.chart.issue.${code}`;
    return isUiKey(key) ? key : 'admin.block.issue.other';
  }
  return ISSUE_COPY[message] ?? 'admin.block.issue.other';
}

/**
 * What a chart issue fills into its copy: core counts rows and columns from 0 and names the
 * column's heading, a person counts from 1 and reads the heading (a heading that is missing is
 * its number). The chart table's own errors come worded already.
 */
function issueValues(params?: Record<string, string>): Record<string, string> | undefined {
  if (!params?.code) return params;
  const out = { ...params };
  if (params.row !== undefined) out.row = String(Number(params.row) + 1);
  if (params.column !== undefined) out.column = params.heading || String(Number(params.column) + 1);
  return out;
}

/** An issue's copy and what it fills in, for the form's list of refusals. */
export function issueOf(
  message: string,
  params?: Record<string, string>
): Pick<FieldIssue, 'copy' | 'values'> {
  const values = issueValues(params);
  return { copy: issueCopy(message, params), ...(values ? { values } : {}) };
}

/**
 * Core's issues of a block operation as field issues. A path inside the block's props
 * (`blocks.<i>.props.title.nl`) becomes the form name (`p.title.nl`); anything else (the tree,
 * an entitlement) is an issue on the block as a whole, with an empty name.
 */
export function fieldIssues(e: UseCaseError, index: number): FieldIssue[] {
  // The document's path to the block (`blocks.<i>.props`), or the operation's input (`props` of
  // update, `block.props` of insert).
  const prefixes = [`blocks.${index}.props`, 'block.props', 'props'];
  return e.issues.map((i) => {
    const prefix = prefixes.find((p) => i.path.startsWith(`${p}.`));
    return { name: prefix ? `p${i.path.slice(prefix.length)}` : '', copy: issueCopy(i.message) };
  });
}

/**
 * Core's refusal of a block operation itself, such as a removal or move that would join two text
 * blocks of different locales or names: issues on the block as a whole (empty name, as in
 * `fieldIssues`), so a summary names the reason without a link. Only keys with copy of their own.
 * Rejected: `issueCopy`, whose fallback turns an unknown key into a vague issue under a sentence
 * that ends in a colon; such a refusal keeps the general sentence instead.
 */
export const operationIssues = (e: UseCaseError): FieldIssue[] =>
  e.issues.flatMap((i) => {
    const copy = ISSUE_COPY[i.message];
    return copy ? [{ name: '', copy }] : [];
  });
