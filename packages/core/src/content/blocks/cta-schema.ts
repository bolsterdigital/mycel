// Freeze the historic CTA prop shapes for revision reads. The current schema extends v2,
// so another change to the editor cannot silently expand what a v1 or v2 block accepts.
import { z } from 'zod';
import { localized } from '../../i18n/locale.js';
import { BlockAction } from './action.js';

export const CTA_VARIANTS = ['band', 'card', 'highlight'] as const;
export const CTA_WIDTHS = ['content', 'intermediate', 'wide', 'full'] as const;

export const CtaV2Props = z.strictObject({
  variant: z.enum(CTA_VARIANTS).default('band'),
  title: localized(z.string().min(1).max(200)),
  body: localized(z.string().min(1).max(5000)).optional(),
  actions: z.array(BlockAction).min(1).max(2),
  width: z.enum(CTA_WIDTHS).default('content'),
  align: z.enum(['start', 'center', 'end']).default('start'),
});

export const CtaV1Props = CtaV2Props.extend({
  variant: z.enum(['band', 'card']).default('band'),
  width: z.enum(['content', 'wide', 'full']).default('content'),
});

export const CtaV3Props = CtaV2Props.extend({ continueReading: z.boolean().optional() }).refine(
  (props) => !props.continueReading || props.actions.length === 1,
  { path: ['actions'], message: 'content.cta.one-action-to-continue' }
);
