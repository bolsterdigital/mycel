// Which photo from Media may go into an image an editor makes, and what the new image says about
// its origin. Decided on the server, for the id the browser sends, so an id typed by
// hand meets the same rules as one from the picker.
//
// Refused: a restricted photo, because the upload route makes a public file; something that is no
// still image; and `cc-by-nd`, which allows no adaptation. A licence that says nothing about
// adapting (none, all rights reserved, "permission", another one) needs the editor's word first.
// Rejected: guessing from the credit, and refusing every photo without a licence, which is most
// of an ordinary library.
import type { LicenceCode, MediaView } from '@mycel/core';
import type { UiKey } from '../../../../i18n/index.js';

/** Licences that allow an adaptation by themselves; share-alike and non-commercial stay on it. */
const ADAPTABLE: ReadonlySet<LicenceCode> = new Set([
  'cc-by',
  'cc-by-sa',
  'cc-by-nc',
  'cc0',
  'own-work',
]);

export type ImageSource =
  { ok: true; file: string; confirm: boolean } | { ok: false; error: UiKey };

export function imageSource(
  m: Pick<MediaView, 'kind' | 'contentType' | 'access' | 'licence' | 'variants'>
): ImageSource {
  const refused = (error: UiKey) => ({ ok: false, error }) as const;
  if (m.kind !== 'image') return refused('admin.imageEditor.source.kind');
  if (m.access !== 'public') return refused('admin.imageEditor.source.restricted');
  if (m.licence?.code === 'cc-by-nd') return refused('admin.imageEditor.source.noDerivatives');
  // An animation is delivered as it was stored, without a still variant.
  const widest = m.variants
    .filter((v) => v.format === 'webp' && /^w\d+$/.test(v.name))
    .sort((a, b) => (b.width ?? 0) - (a.width ?? 0))[0];
  if (!widest || m.variants.some((v) => v.name === 'file'))
    return refused('admin.imageEditor.source.animated');
  return {
    ok: true,
    file: `${widest.name}.webp`,
    confirm: !m.licence || !ADAPTABLE.has(m.licence.code),
  };
}

/** What `media.update` stores on the new image: the photo's own maker, source and licence. */
export const originOf = (m: Pick<MediaView, 'credit' | 'source' | 'licence'>) => ({
  credit: m.credit,
  source: m.source,
  licence: m.licence,
});
