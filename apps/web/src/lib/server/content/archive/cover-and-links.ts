// The posted cover and subscription links of a section or a podcast, as the input of their use cases.
// The cover is left out for somebody who may not read the library: the use case then keeps it.
// Rejected: a copy per route, two readers of one set of controls (LinkSlots, CoverFields).
import { can, MAX_SECTION_LINKS, type Principal, type Section } from '@mycel/core';
import { placementFrom } from '../../../admin/header-fields/placement-fields.js';
import { text } from '../../admin/admin-actions.js';
import { localizedEdit } from '../content-locale.js';

export function postedLinks(data: FormData, locale: string, previous: Section['links'] = []) {
  return Array.from({ length: MAX_SECTION_LINKS }, (_, index) => {
    const read = (field: string) => text(data, `link.${index}.${field}`).trim();
    const kind = read('kind') as Section['links'][number]['kind'];
    const url = read('url');
    const label =
      kind === 'other' ? localizedEdit(previous[index]?.label, locale, read('label')) : {};
    return { kind, url, label: Object.keys(label).length ? label : undefined };
  }).filter(({ url }) => url);
}

export function postedCover(
  principal: Principal,
  data: FormData,
  stored: Pick<Section, 'imagePlacement'> | undefined
) {
  if (!can(principal, 'media:read')) return {};
  const imageId = text(data, 'imageId').trim() || null;
  return {
    imageId,
    imagePlacement:
      placementFrom(
        (key) => text(data, key),
        'imagePlacement',
        imageId ?? undefined,
        stored?.imagePlacement
      ) ?? null,
  };
}
