// One use of an image inside a block: its schema, its rule for alt text, the fields its form shows,
// what it carries per locale and what it refers to. The image block, a poster, a gallery and a row
// read the same five from here, so choosing an image takes part in the same media references and
// readiness checks wherever it stands. Rejected: a description per block type, which drifts from
// the schema beside it.
import { Uuid } from '../../util/ids.js';
import { z } from 'zod';
import { localized } from '../../i18n/locale.js';
import { CREDIT_KINDS, MediaCredit } from '../../media/model.js';
import type { LocalField, PropReference } from '../block-types.js';
import type { BlockField } from './block-field.js';

const CaptionText = z.string().max(2000);

/**
 * The use of one image: the media id plus what belongs to this use and not to the file (alt,
 * decorative, caption and credit overrides; docs/reference/media.md). An absent caption or credit
 * inherits the asset's; an empty caption string hides it in that locale.
 */
export const IMAGE_USE = {
  mediaId: Uuid,
  decorative: z.boolean(),
  alt: localized(z.string().min(1).max(1000).regex(/\S/, 'content.image.alt-empty')).nullable(),
  caption: localized(CaptionText).optional(),
  credit: MediaCredit.optional(),
};
// Not decorative with `alt: null` is "alt missing" (ADR 020 rule 3, 2026-11-22): valid, a warning.
export function altRule(p: { decorative: boolean; alt: unknown }, ctx: z.RefinementCtx) {
  if (p.decorative && p.alt !== null)
    ctx.addIssue({ code: 'custom', path: ['alt'], message: 'content.image.decorative-alt' });
}

const creditField: BlockField = {
  key: 'credit',
  kind: 'group',
  optional: 'omit',
  fields: [
    {
      key: 'work',
      kind: 'group',
      optional: 'null',
      fields: [
        { key: 'title', kind: 'text', localized: false },
        { key: 'maker', kind: 'text', localized: false },
      ],
    },
    { key: 'photographer', kind: 'text', localized: false, optional: 'null' },
    { key: 'photographerPersonId', kind: 'reference', to: 'person', optional: 'omit' },
    { key: 'kind', kind: 'choice', options: CREDIT_KINDS, optional: 'omit' },
  ],
};
/** The form's fields for `IMAGE_USE`, in the order it shows them. */
export const imageUseFields: BlockField[] = [
  { key: 'mediaId', kind: 'media' },
  { key: 'decorative', kind: 'boolean' },
  { key: 'alt', kind: 'text', localized: true, optional: 'null' },
  { key: 'caption', kind: 'caption' },
  creditField,
];

/** The localised maps of an image use at `prefix`: each there is required at publish. */
export function imageFields(
  prefix: (string | number)[],
  image: {
    alt: Record<string, string> | null;
    caption?: Record<string, string> | undefined;
  }
): LocalField[] {
  return (['alt', 'caption'] as const).flatMap((key) => {
    const value = image[key];
    return value ? [{ path: [...prefix, key], value, required: true }] : [];
  });
}

/** The asset and an optional maker, so validation and usage tracking share the same list. */
export const imageRefs = (image: {
  mediaId: string;
  credit?: MediaCredit | undefined;
}): PropReference[] => [
  { type: 'media', refId: image.mediaId },
  ...(image.credit?.photographerPersonId
    ? [{ type: 'person' as const, refId: image.credit.photographerPersonId }]
    : []),
];
