// Freeze the historic CTA prop shapes for revision reads. The current schema extends v2,
// so another change to the editor cannot silently expand what an older block accepts.
// Version 4 lost the width `intermediate` (Dreamkit's 960 px, a rail no other block had); the read
// conversion in blocks.ts reads it as `wide`.
import { z } from 'zod';
import { localized } from '../../i18n/locale.js';
import { BlockAction } from './action.js';

export const CTA_VARIANTS = ['band', 'card', 'highlight'] as const;
export const CTA_WIDTHS = ['content', 'wide', 'full'] as const;

export const CtaV2Props = z.strictObject({
  variant: z.enum(CTA_VARIANTS).default('band'),
  title: localized(z.string().min(1).max(200)),
  body: localized(z.string().min(1).max(5000)).optional(),
  actions: z.array(BlockAction).min(1).max(2),
  width: z.enum(['content', 'intermediate', 'wide', 'full']).default('content'),
  align: z.enum(['start', 'center', 'end']).default('start'),
});

export const CtaV1Props = CtaV2Props.extend({
  variant: z.enum(['band', 'card']).default('band'),
  width: z.enum(['content', 'wide', 'full']).default('content'),
});

/** "Continue reading" stands beside one button, never two. */
const oneActionToContinue = (props: {
  continueReading?: boolean | undefined;
  actions: unknown[];
}) => !props.continueReading || props.actions.length === 1;
const ONE_ACTION = { path: ['actions'], message: 'content.cta.one-action-to-continue' };

const CtaV3Shape = CtaV2Props.extend({ continueReading: z.boolean().optional() });
export const CtaV3Props = CtaV3Shape.refine(oneActionToContinue, ONE_ACTION);

export const CtaProps = CtaV3Shape.extend({
  width: z.enum(CTA_WIDTHS).default('content'),
}).refine(oneActionToContinue, ONE_ACTION);
