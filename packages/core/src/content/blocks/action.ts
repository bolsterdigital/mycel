// Keep block actions on the same link rules as rich text. An item target uses its stable id
// so renaming it leaves the action in place.
import { Uuid } from '../../util/ids.js';
import { z } from 'zod';
import { localized } from '../../i18n/locale.js';
import { isSafeHref } from '../rich-text.js';

export const SafeUrl = z.string().min(1).max(2048).refine(isSafeHref, 'content.link.unsafe');

export const BlockAction = z
  .object({
    label: localized(z.string().min(1).max(100)),
    target: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('item'), itemId: Uuid }).strict(),
      z.object({ kind: z.literal('url'), url: SafeUrl }).strict(),
    ]),
  })
  .strict();
