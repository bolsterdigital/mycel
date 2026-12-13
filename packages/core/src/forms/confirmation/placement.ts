// Derive ordinary confirmation pages from live placement and the current form definition.
// A stored confirmation document would outlive the publication that makes it available.

import type { ContentType } from '../../content/model.js';
import { getPrefooter } from '../../navigation/prefooter.js';
import type { TransactionContext } from '../../ports.js';

export async function formConfirmationFlow(ctx: TransactionContext, id: string) {
  const form = await ctx.forms.findById(id);
  if (!form) return { status: 'missing' } as const;
  if (form.kind === 'donation' || form.kind === 'membership') return { status: 'payment' } as const;
  const campaign = await ctx.campaigns.byForm(id);
  if (campaign) return { status: 'campaign', campaignId: campaign.id } as const;
  return { status: 'ordinary', form } as const;
}

export async function formConfirmation(
  ctx: TransactionContext,
  id: string,
  locale: string,
  preferred?: { type: ContentType; slug: string }
) {
  const flow = await formConfirmationFlow(ctx, id);
  if (flow.status !== 'ordinary') return flow;

  const { zone } = await getPrefooter.handler(ctx, { locale });
  const inPrefooter =
    zone?.blocks.some(
      (block) =>
        (block.type === 'form' || block.type === 'signup-form') && block.props.formId === id
    ) ?? false;
  const placement = await ctx.content.publicFormPlacement(id, locale, inPrefooter, preferred);
  if (placement) return { status: 'active', form: flow.form, placement } as const;
  const follow = (await ctx.mailFollows.list()).some((entry) => entry.formId === id);
  return { status: follow ? 'follow' : 'unplaced' } as const;
}
