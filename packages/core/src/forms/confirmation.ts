// Derive ordinary confirmation pages from live placement and the current form definition.
// A stored confirmation document would outlive the publication that makes it available.

import type { ContentType } from '../content/model.js';
import { getPrefooter } from '../navigation/prefooter.js';
import type { TransactionContext } from '../ports.js';
import type { FormDefinition } from './model.js';

const isPaymentForm = (form: Pick<FormDefinition, 'kind'>) =>
  form.kind === 'donation' || form.kind === 'membership';

export async function formConfirmation(
  ctx: TransactionContext,
  id: string,
  locale: string,
  preferred?: { type: ContentType; slug: string }
) {
  const form = await ctx.forms.findById(id);
  if (!form) return { status: 'missing' } as const;
  if (isPaymentForm(form)) return { status: 'payment' } as const;
  if (await ctx.campaigns.byForm(id)) return { status: 'campaign' } as const;

  const { zone } = await getPrefooter.handler(ctx, { locale });
  const inPrefooter =
    zone?.blocks.some(
      (block) =>
        (block.type === 'form' || block.type === 'signup-form') && block.props.formId === id
    ) ?? false;
  const placement = await ctx.content.publicFormPlacement(id, locale, inPrefooter, preferred);
  return placement
    ? ({ status: 'active', form, placement } as const)
    : ({ status: 'unplaced' } as const);
}
