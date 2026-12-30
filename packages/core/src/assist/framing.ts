// From faces to a crop, or to the whole image. The model only says where faces are; this rule
// decides, and it is the one measured on 230 labelled pictures: every head keeps its room or the
// answer is the whole image. One uncertain face makes the whole picture uncertain, because the
// face the model doubts is the one a crop would cut.
//
// A framing point is a share of what the frame cuts off (CSS `object-position`), rounded to whole
// percentages as the renderer does, so the rule is tested against the crop a visitor gets.
//
// Rejected: contrast-based attention cropping (it cut all four people out of a group photo), and
// one point for every frame, which is what cut foreheads off in the first place.

import { z } from 'zod';
import { ContentDocument, type Person } from '../content/model.js';
import { articleView } from '../content/header/article-profile.js';
import { effectiveImages } from '../content/header/effective.js';
import type { MediaRecord } from '../media/model.js';
import { ImageFraming, type ImagePlacement } from '../media/placement.js';
import type { AssistSuggestion, FaceRegion } from './ports.js';

/** The places of a document that crop an image and store a framing for it. */
export const FramingPlace = z.enum(['hero', 'featured']);
export type FramingPlace = z.infer<typeof FramingPlace>;

/** What a proposal holds: one framing per kind of screen, and nothing the model saw. */
export const FramingResult = z.strictObject({ narrow: ImageFraming, wide: ImageFraming });
export type FramingResult = z.infer<typeof FramingResult>;

type Size = readonly [width: number, height: number];
interface Frame {
  /** The frame the crop is composed for. */
  size: Size;
  /** Other shapes the same frame takes; the heads must stay inside those as well. */
  also: readonly Size[];
}

/** The frames of each layout, narrow and wide, in CSS pixels (apps/web/src/lib/theme). */
const FRAMES = {
  overview: {
    narrow: { size: [260, 173], also: [[16, 9]] },
    wide: { size: [359, 239], also: [[16, 9]] },
  },
  cover: {
    narrow: { size: [390, 830], also: [[895, 830]] },
    wide: {
      size: [1440, 830],
      also: [
        [896, 830],
        [1920, 830],
      ],
    },
  },
  split: {
    narrow: { size: [4, 3], also: [] },
    wide: {
      size: [4, 3],
      also: [
        [448, 480],
        [960, 640],
      ],
    },
  },
  compact: { narrow: { size: [16, 9], also: [] }, wide: { size: [3, 2], also: [] } },
  /** A person's card is 3:2 at every width; the square is the same portrait beside a byline. */
  person: {
    narrow: { size: [3, 2], also: [[1, 1]] },
    wide: { size: [3, 2], also: [[1, 1]] },
  },
} as const satisfies Record<string, Record<'narrow' | 'wide', Frame>>;
export type FramingLayout = keyof typeof FRAMES;

/** Every face the model reports must be at least this certain. */
const MIN_SCORE = 0.9;
/** A crop keeps at least this share of the picture. */
const MIN_AREA = 0.75;
/** Where the eyes of a single portrait go, from the top of the frame. */
const EYE_LINE = 1 / 3;
/** Room around a face as shares of its own size: what a crop aims for, and what it must keep. */
const AIM = { side: 0.22, top: 0.48, bottom: 0.12 };
const KEEP = { side: 0.35, top: 0.75, bottom: 0.25 };

type Box = readonly [left: number, top: number, right: number, bottom: number];

const around = (f: FaceRegion, room: typeof AIM, [width, height]: Size): Box => [
  Math.max(0, f.x - room.side * f.width),
  Math.max(0, f.y - room.top * f.height),
  Math.min(width, f.x + (1 + room.side) * f.width),
  Math.min(height, f.y + (1 + room.bottom) * f.height),
];
const contains = (outer: Box, inner: Box) =>
  outer[0] <= inner[0] + 0.01 &&
  outer[1] <= inner[1] + 0.01 &&
  outer[2] >= inner[2] - 0.01 &&
  outer[3] >= inner[3] - 0.01;

/** The largest part of the picture a frame of this shape shows. */
const shown = ([width, height]: Size, [a, b]: Size): Size => [
  Math.min(width, (height * a) / b),
  Math.min(height, (width * b) / a),
];
function cropAt(picture: Size, frame: Size, point: { x: number; y: number }): Box {
  const [w, h] = shown(picture, frame);
  const [left, top] = [(picture[0] - w) * point.x, (picture[1] - h) * point.y];
  return [left, top, left + w, top + h];
}

function frameFor(picture: Size, faces: readonly FaceRegion[], frame: Frame): ImageFraming {
  const whole: ImageFraming = { mode: 'full' };
  if (!faces.length || faces.some((f) => !(f.score >= MIN_SCORE))) return whole;
  const heads = faces.map((f) => around(f, AIM, picture));
  const low = [0, 1].map((i) => Math.min(...heads.map((h) => h[i]!)));
  const high = [2, 3].map((i) => Math.max(...heads.map((h) => h[i]!)));
  const size = shown(picture, frame.size);
  if (size[0] * size[1] < MIN_AREA * picture[0] * picture[1]) return whole;

  const at = (axis: 0 | 1): number | null => {
    const spare = picture[axis] - size[axis];
    if (high[axis]! - low[axis]! > size[axis]) return null;
    const target =
      axis === 1 && faces.length === 1
        ? faces[0]!.eyeY - size[1] * EYE_LINE
        : (low[axis]! + high[axis]! - size[axis]) / 2;
    const start = Math.min(
      Math.max(target, 0, high[axis]! - size[axis]),
      Math.min(low[axis]!, spare)
    );
    // Nothing is cut off on this axis, so every value shows the same.
    return spare < 1 ? 0.5 : Math.round((100 * start) / spare) / 100;
  };
  const [x, y] = [at(0), at(1)];
  if (x === null || y === null) return whole;

  const point = { x, y };
  const kept = faces.map((f) => around(f, KEEP, picture));
  return [frame.size, ...frame.also].every((shape) =>
    kept.every((head) => contains(cropAt(picture, shape, point), head))
  )
    ? { mode: 'manual', point }
    : whole;
}

/** The framing of a picture in one layout; `faces` are in its own pixels. */
export function proposeFraming(
  picture: { width: number; height: number; faces: readonly FaceRegion[] },
  layout: FramingLayout
): FramingResult {
  const size: Size = [picture.width, picture.height];
  const { narrow, wide } = FRAMES[layout];
  return {
    narrow: frameFor(size, picture.faces, narrow),
    wide: frameFor(size, picture.faces, wide),
  };
}

/** How the header crops its image; null where it shows the image whole or not at all. */
function heroLayout(doc: ContentDocument): FramingLayout | null {
  const view = doc.type === 'article' ? articleView(doc, doc.defaultLocale) : undefined;
  if (view?.video) return null;
  if (view) return view.header === 'cover' ? 'cover' : view.header === 'wide' ? null : 'compact';
  const header = doc.presentation?.header;
  return header === 'cover' || header === 'split' ? header : null;
}

export type FramingSource =
  | { ok: true; mediaId: string; layout: FramingLayout }
  | { ok: false; issue: 'framing-image' | 'framing-whole' };

/** The image a place shows and how it crops it, or why there is nothing to frame. */
export function framingSource(doc: ContentDocument, place: FramingPlace): FramingSource {
  const mediaId = effectiveImages(doc)[place].mediaId;
  if (!mediaId) return { ok: false, issue: 'framing-image' };
  const layout = place === 'featured' ? 'overview' : heroLayout(doc);
  return layout ? { ok: true, mediaId, layout } : { ok: false, issue: 'framing-whole' };
}

/** The portrait on a person's card; an organisation's card shows its logo whole. */
export function portraitSource(person: Pick<Person, 'kind' | 'imageId'>): FramingSource {
  if (!person.imageId) return { ok: false, issue: 'framing-image' };
  if (person.kind === 'organisation') return { ok: false, issue: 'framing-whole' };
  return { ok: true, mediaId: person.imageId, layout: 'person' };
}

/** Why an asset may not be looked at; null when it is a public image that is still there. */
export const unseeable = (media: MediaRecord | null) =>
  !media || media.deletedAt || media.kind !== 'image'
    ? 'framing-image'
    : media.access !== 'public'
      ? 'framing-restricted'
      : null;

/** The placement a ready proposal gives the person's portrait; null when it is another one now. */
export function framedPortrait(
  person: Pick<Person, 'kind' | 'imageId'>,
  row: Pick<AssistSuggestion, 'blockId' | 'value'>
): ImagePlacement | null {
  const source = portraitSource(person);
  if (!source.ok || source.mediaId !== row.blockId || !row.value) return null;
  const framing = FramingResult.safeParse(JSON.parse(row.value));
  return framing.success ? { mediaId: source.mediaId, ...framing.data } : null;
}

/** The document with a ready proposal applied to its place; null when either no longer fits. */
export function framedDocument(
  doc: ContentDocument,
  row: Pick<AssistSuggestion, 'blockId' | 'value'>
): ContentDocument | null {
  const place = FramingPlace.safeParse(row.blockId);
  if (!place.success || !row.value) return null;
  const source = framingSource(doc, place.data);
  const framing = FramingResult.safeParse(JSON.parse(row.value));
  if (!source.ok || !framing.success) return null;
  return ContentDocument.parse({
    ...doc,
    [`${place.data}Placement`]: { mediaId: source.mediaId, ...framing.data },
  });
}
