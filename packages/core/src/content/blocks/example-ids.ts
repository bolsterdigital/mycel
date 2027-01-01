// Stable synthetic references shared by block examples and their render/seed fixtures.
// Rejected: per-renderer ids, which would leave new examples unresolved.
import { exampleId } from '../../util/ids.js';

/** Example ids: the renderer's resolver fixtures (#8c) map these to a form, an item and images. */
export const EXAMPLE_IDS = {
  form: exampleId(0xf001),
  item: exampleId(0xc001),
  image: exampleId(0xd001),
  portrait: exampleId(0xd002),
  document: exampleId(0xd003),
  audio: exampleId(0xd004),
  video: exampleId(0xd005),
  campaign: exampleId(0xc1),
  section: exampleId(0x5ec1),
  dossier: exampleId(0xd055),
  podcast: exampleId(0xb0d1),
  podcastMembers: exampleId(0xb0d2),
  podcastLong: exampleId(0xb0d3),
  podcastEmpty: exampleId(0xb0d4),
} as const;
