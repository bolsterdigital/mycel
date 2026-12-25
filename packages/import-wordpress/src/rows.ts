// What stands beside something else in WordPress: `core/media-text` and `core/columns`.
// Two shapes are a `row` of Mycel, a title and text beside an image and a title beside its text.
// Which side WordPress put the image on does not matter: a row has its own order. Anything else in
// the container (a second image, a list of posts, two buttons, text without a title) makes it no
// row, and the planner unwraps it as it does a group, so nothing is left out to make a row fit.
//
// Rejected: rows out of any two columns (a row holds one title, so half of the content would have
// nowhere to go) and a title made up from the first sentence (a heading nobody wrote).

import { BLOCK_DEFINITIONS } from '@mycel/core';
import { mapBlock, target, type BlockDraft, type MapContext } from './blocks.js';
import type { WpBlock } from './grammar.js';
import { find, parseMarkup } from './markup.js';
import { docFromHtml, isShortcode, plainText } from './rich.js';

/**
 * Layout containers whose inner blocks are the content: the planner maps the inner blocks
 * in the container's place, so a section of headings and paragraphs in a group keeps its text. A
 * Mycel page has no group or column block, so what the container itself carried (a class, a
 * colour) is a report line, see `lookOf`. Rejected: leaving the container out whole (a Dreamkit
 * front page that puts every section in a group lost all its text) and a `section` block of our
 * own (a layout wrapper is not a content type, ADR 013 offers block variants instead).
 */
const CONTAINERS = new Set(['core/group', 'core/columns', 'core/column', 'core/media-text']);
export const isContainer = (block: WpBlock): boolean => !!block.name && CONTAINERS.has(block.name);

const LOOK = ['className', 'backgroundColor', 'textColor', 'gradient', 'style'] as const;

/** What a container carried that its blocks lose, as `key=value` pairs; null if none. */
function lookOf(block: WpBlock): string | null {
  const pairs = LOOK.filter((key) => block.attrs[key] !== undefined).map((key) => {
    const value = block.attrs[key];
    return `${key}=${typeof value === 'string' ? value : JSON.stringify(value)}`;
  });
  return pairs.length ? pairs.join(' ') : null;
}

/** What an unwrapped container loses: its look, and that its parts stood beside each other. */
export function lossOf(block: WpBlock): string | null {
  const beside =
    block.name === 'core/media-text'
      ? 'text beside media'
      : block.name === 'core/columns' && block.innerBlocks.length > 1
        ? `${block.innerBlocks.length} columns`
        : null;
  return [beside, lookOf(block)].filter(Boolean).join(', ') || null;
}

/** The look a container and the containers inside it carried, which a row does not keep either. */
export const looksIn = (block: WpBlock): { block: string; detail: string }[] => {
  if (!isContainer(block)) return [];
  const look = lookOf(block);
  return [
    ...(look ? [{ block: block.name!, detail: look }] : []),
    ...block.innerBlocks.flatMap(looksIn),
  ];
};

const FIGURE = /<figure\b[^>]*\bwp-block-media-text__media\b[^>]*>[\s\S]*?<\/figure>/i;

/** The image or video of a media-text block, as the block it would have been on its own. */
function mediaOf(block: WpBlock): WpBlock {
  return {
    name: block.attrs.mediaType === 'video' ? 'core/video' : 'core/image',
    attrs: { id: block.attrs.mediaId },
    innerBlocks: [],
    html: FIGURE.exec(block.html)?.[0] ?? '',
  };
}

/** The blocks in a container in the order they read, the media of a media-text among them. */
export function contentOf(block: WpBlock): WpBlock[] {
  if (block.name !== 'core/media-text') return block.innerBlocks;
  return block.attrs.mediaPosition === 'right'
    ? [...block.innerBlocks, mediaOf(block)]
    : [mediaOf(block), ...block.innerBlocks];
}

/** The blocks of one half: groups opened, and what shows nothing left out. */
const partsOf = (blocks: WpBlock[]): WpBlock[] =>
  blocks.flatMap((b) => {
    if (b.name === 'core/group') return partsOf(b.innerBlocks);
    if (b.name === 'core/spacer') return [];
    return b.name === 'core/paragraph' && !plainText(b.html) ? [] : [b];
  });

const isImage = (block: WpBlock | undefined) =>
  block?.name === 'core/image' || block?.name === 'wings/image';

/** The one button of a `core/buttons`, or null when there are more or it leads nowhere. */
function buttonOf(block: WpBlock, ctx: MapContext) {
  const [button, ...more] = block.innerBlocks;
  if (button?.name !== 'core/button' || more.length) return null;
  const to = target(null, find(parseMarkup(button.html, 'html'), 'a')?.attrs.href ?? '', ctx);
  const label = plainText(button.html);
  return to && label ? { label: { [ctx.locale]: label }, target: to } : null;
}

/** Paragraphs and lists with at most one button after them, as the text of a row. */
function textOf(parts: WpBlock[], ctx: MapContext) {
  const last = parts.at(-1);
  const buttons = last?.name === 'core/buttons' ? last : null;
  const texts = buttons ? parts.slice(0, -1) : parts;
  if (
    !texts.length ||
    texts.some(
      (b) =>
        (b.name !== 'core/paragraph' && b.name !== 'core/list') || isShortcode(plainText(b.html))
    )
  )
    return null;
  const action = buttons && buttonOf(buttons, ctx);
  if (buttons && !action) return null;
  const doc = docFromHtml(texts.map((b) => b.html).join(''), ctx.link);
  return doc && { body: { [ctx.locale]: doc }, actions: action ? [action] : [] };
}

/** The row a `core/media-text` or two `core/columns` are, or null when they are not one. */
export function rowOf(block: WpBlock, ctx: MapContext): BlockDraft | null {
  const halves =
    block.name === 'core/media-text'
      ? [[mediaOf(block)], partsOf(block.innerBlocks)]
      : block.name === 'core/columns'
        ? block.innerBlocks.map((column) => partsOf(column.innerBlocks))
        : [];
  if (halves.length !== 2) return null;
  // The half that holds one thing, an image or a title; the other holds the text.
  const alone = halves.find(
    (h) => h.length === 1 && (isImage(h[0]) || h[0]!.name === 'core/heading')
  );
  const other = halves.find((h) => h !== alone);
  if (!alone || !other) return null;
  const image = isImage(alone[0]) ? alone[0]! : null;
  const [title, texts] = image ? [other[0], other.slice(1)] : [alone[0], other];
  if (title?.name !== 'core/heading' || !plainText(title.html)) return null;
  const text = textOf(texts, ctx);
  if (!text) return null;
  const props: Record<string, unknown> = {
    title: { [ctx.locale]: plainText(title.html) },
    ...text,
  };
  if (!BLOCK_DEFINITIONS.row.props.safeParse(props).success) return null;
  if (image) {
    const mapped = mapBlock(image, ctx);
    if (mapped.kind !== 'blocks') return null;
    const { layout: _layout, ...use } = mapped.blocks[0]!.props;
    props.image = use;
  }
  return { type: 'row', props };
}
