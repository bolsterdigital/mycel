// How the edit screen presents each registered block type (MY-110 A, brief block-editor-
// interactions § A1): what a block shows at rest, and which of its fields the open editor puts
// under "Display" or "Source and credits" instead of with the content. Core's props schema stays
// the storage contract; this only names keys of `BLOCK_DEFINITIONS`, never a second list of
// stored fields, and the mapped type makes a new block type a compile error until it has an
// entry here (the conformance test checks the keys). Rejected: deriving the groups from the
// field kind (a `choice` is display for `layout` but content for a video's `provider`) and a
// presentation field in core (the API and MCP have no use for it).
import type { BlockType } from '@mycel/core';
import type { IconName } from './ui/icons.js';

/** Decorative cues for the same registered types; visible names always carry their meaning. */
export const BLOCK_ICONS: Readonly<Record<BlockType, IconName>> = {
  'people-grid': 'users',
  heading: 'heading',
  'rich-text': 'text',
  image: 'image',
  quote: 'quote',
  callout: 'info',
  faq: 'circle-help',
  row: 'image',
  cta: 'megaphone',
  cards: 'clipboard-list',
  'file-download': 'download',
  gallery: 'images',
  timeline: 'calendar',
  audio: 'volume',
  'video-embed': 'video',
  video: 'video',
  'social-conversation': 'link',
  form: 'clipboard-list',
  'signup-form': 'mail',
  'campaign-card': 'megaphone',
  overview: 'newspaper',
  stories: 'newspaper',
  podcast: 'volume',
  paywall: 'lock',
  hero: 'image',
  chart: 'chart-column',
};

export type RestView =
  /** The picture itself at card scale, with the caption and credit the page shows. */
  | 'image'
  /** The words as the page sets them (`BlockText`): a heading, a text, a quote, a callout, an FAQ, a CTA, a video's title, a form's shape, a paywall's boundary, a legacy hero's words under its picture. */
  | 'text'
  /** A row: its words beside its image in the box the page crops it to (`BlockRow`). */
  | 'row'
  /** A gallery: its photos as thumbnails, with its layout in words (`PhotoStrip`). */
  | 'gallery';

export interface BlockPresentation {
  rest: RestView;
  /** Top-level field keys shown folded under "Display": layout, width, variant. */
  display: readonly string[];
  /** Top-level field keys shown folded under "Source and credits". */
  source: readonly string[];
  /**
   * Keys that do something in the reading layout only: a wide page decides them itself, so its
   * editor does not offer them. What is stored stays, for a page that turns back.
   */
  readingOnly?: readonly string[];
  /**
   * The MY-110 step that designed this entry: `A` is the image pilot, `C1` and `C2` the text
   * blocks, `C3` the video and the forms, `C4` the paywall and the legacy hero (brief
   * block-editor-interactions § C).
   */
  stage: 'A' | 'C1' | 'C2' | 'C3' | 'C4';
  /**
   * The open editor shows this list as the row the site shows: its entries side by side,
   * typed in place, added with a button instead of a spare row, and `style` as the choice above
   * them instead of under "Display".
   */
  row?: { list: string; style: string };
  /**
   * The open editor shows this list of images as a grid of photos: chosen from the library, several
   * at once, with the fields of one photo in a dialog and none on the grid.
   */
  tiles?: { list: string };
}

/** How a block's form offers new rows of its lists: with a button, or chosen from the library. */
export const listOptions = (type: BlockType) => {
  const { row, tiles } = BLOCK_PRESENTATION[type];
  return { addButton: row ? [row.list] : [], chosen: tiles ? [tiles.list] : [] };
};

export const BLOCK_PRESENTATION: { readonly [T in BlockType]: BlockPresentation } = {
  'people-grid': {
    rest: 'text',
    display: ['columns', 'showRole', 'showBio', 'showContact'],
    source: [],
    stage: 'C2',
  },
  image: { rest: 'image', display: ['layout'], source: ['credit'], stage: 'A' },
  heading: { rest: 'text', display: [], source: [], stage: 'C1' },
  'rich-text': { rest: 'text', display: [], source: [], stage: 'C1' },
  quote: { rest: 'text', display: ['variant', 'width'], source: [], stage: 'C1' },
  callout: { rest: 'text', display: ['variant'], source: [], stage: 'C2' },
  faq: { rest: 'text', display: ['variant', 'width'], source: [], stage: 'C2' },
  cta: {
    rest: 'text',
    display: ['variant', 'width', 'align'],
    source: [],
    readingOnly: ['width', 'align'],
    stage: 'C2',
  },
  cards: {
    rest: 'text',
    display: ['width'],
    source: [],
    stage: 'C2',
    row: { list: 'cards', style: 'accent' },
  },
  'file-download': { rest: 'text', display: [], source: [], stage: 'C2' },
  gallery: {
    rest: 'gallery',
    display: ['variant', 'width'],
    source: [],
    stage: 'C2',
    tiles: { list: 'images' },
  },
  timeline: { rest: 'text', display: ['order'], source: [], stage: 'C2' },
  audio: { rest: 'text', display: [], source: [], stage: 'C2' },
  video: { rest: 'text', display: [], source: [], stage: 'C3' },
  'social-conversation': { rest: 'text', display: [], source: [], stage: 'C3' },
  'video-embed': {
    rest: 'text',
    display: ['width'],
    source: ['maker', 'makerUrl', 'licenceLabel', 'licenceUrl'],
    stage: 'C3',
  },
  form: { rest: 'text', display: ['variant', 'width'], source: [], stage: 'C3' },
  'signup-form': { rest: 'text', display: [], source: [], stage: 'C3' },
  // ADR 033 rule 4: the campaign as the site shows it now, with its state and count.
  'campaign-card': { rest: 'text', display: ['variant', 'width'], source: [], stage: 'C3' },
  // The generated fields for now; pickers for pins and the section follow with the editor work.
  overview: { rest: 'text', display: ['layout', 'width'], source: [], stage: 'C3' },
  // ADR 042: a newsletter's pieces, as the generated list until an edition screen of its own.
  stories: { rest: 'text', display: ['width'], source: [], stage: 'C3' },
  podcast: { rest: 'text', display: ['width', 'showDescription'], source: [], stage: 'C3' },
  paywall: { rest: 'text', display: [], source: [], stage: 'C4' },
  hero: { rest: 'text', display: ['variant', 'width', 'align'], source: [], stage: 'C4' },
  row: { rest: 'row', display: [], source: [], stage: 'C2' },
  // MY-324: the title at rest; the source and note fold away like a video's credits.
  chart: { rest: 'text', display: [], source: ['source', 'note'], stage: 'C3' },
};

/** Which group of the open editor a top-level field belongs to. */
export function groupOf(type: BlockType, key: string): 'content' | 'display' | 'source' {
  const p = BLOCK_PRESENTATION[type];
  if (p.display.includes(key)) return 'display';
  if (p.source.includes(key)) return 'source';
  return 'content';
}
