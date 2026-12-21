// Derive ordinary confirmation pages from live placement and the current form definition.
// A stored confirmation document would outlive the publication that makes it available.

import { getPublished } from '../../content/public.js';
import { UseCaseError } from '../../errors.js';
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
  preferred?: { type: ContentType; slug: string; archive?: string | undefined }
) {
  const flow = await formConfirmationFlow(ctx, id);
  if (flow.status !== 'ordinary') return flow;

  const { zone } = await getPrefooter.handler(ctx, { locale });
  const inPrefooter =
    zone?.blocks.some(
      (block) =>
        (block.type === 'form' || block.type === 'signup-form') && block.props.formId === id
    ) ?? false;
  // The edition's signup is projected from the list's current form, so it has no stored block
  // reference. Verify the same public projection that rendered it before accepting a return URL.
  const signupPlacement = async (target: {
    type: ContentType;
    slug: string;
    archive?: string | undefined;
  }) => {
    try {
      const item = await getPublished.handler(ctx, { ...target, locale });
      if (!item.edition && !item.archiveList) return null;
      if (
        !item.blocks.some(
          (block) =>
            (block.type === 'signup-form' || block.type === 'form') && block.props.formId === id
        )
      )
        return null;
      return { type: item.type, slug: item.slug, archiveSlugs: item.archiveSlugs };
    } catch (error) {
      if (error instanceof UseCaseError && error.code === 'not_found') return null;
      throw error;
    }
  };
  if (
    flow.form.kind === 'signup' &&
    preferred &&
    (preferred.archive || preferred.type === 'page')
  ) {
    const placement = await signupPlacement(preferred);
    if (placement) return { status: 'active', form: flow.form, placement } as const;
  }
  const placement = await ctx.content.publicFormPlacement(id, locale, inPrefooter, preferred);
  if (placement) {
    const fromArchive = flow.form.kind === 'signup' ? await signupPlacement(placement) : null;
    return { status: 'active', form: flow.form, placement: fromArchive ?? placement } as const;
  }
  if (flow.form.kind === 'signup') {
    const [row] = await ctx.content.publishedCards(
      { locale, type: 'article', profile: 'edition', listId: flow.form.list, order: 'newest' },
      0,
      1
    );
    const projected = row && (await signupPlacement(row));
    if (projected) return { status: 'active', form: flow.form, placement: projected } as const;
  }
  const follow = (await ctx.mailFollows.list()).some((entry) => entry.formId === id);
  return { status: follow ? 'follow' : 'unplaced' } as const;
}
