// One site-relative destination per ordinary form and locale. A return address may select
// an existing placement of that form. It cannot change the site, locale or form.

import {
  anonymousPrincipal,
  contentPath,
  formConfirmation,
  formConfirmationFlow,
  useCases,
} from '@mycel/core';
import type { TenantAccess } from '@mycel/core';
import type { RenderBlock } from '#lib/blocks/model.js';
import { parseContentPath, plainSitePath, thanksPath } from '../content-route.js';
import { runtime } from '../../runtime.js';
import { siteTenant, type Site } from '../../site.js';

export const confirmationPath = (id: string, locale: string, fallback: string) =>
  `${locale === fallback ? '' : `/${locale}`}/_forms/${id}/thanks`;

export function confirmationBack(back: string | null, locale: string, fallback: string) {
  const path = plainSitePath(back);
  if (!path) return undefined;
  const prefix = locale === fallback ? '' : `/${locale}`;
  if (prefix && path !== prefix && !path.startsWith(prefix + '/')) return undefined;
  const item = parseContentPath(path.slice(prefix.length).replace(/^\//, ''));
  return item && !item.thanks && contentPath(item, locale, fallback) === path ? item : undefined;
}

export function readConfirmation(
  tenant: {
    id: string;
    status: Principal['tenantStatus'];
    entitlements: Principal['entitlements'];
  },
  id: string,
  locale: string,
  preferred?: ReturnType<typeof confirmationBack>
) {
  const visitor = anonymousPrincipal(tenant, ['content:read', 'forms:read']);
  return runtime().uow.run(visitor, (ctx) => formConfirmation(ctx, id, locale, preferred));
}

export function placedForms(blocks: readonly RenderBlock[]) {
  return new Map(
    blocks.flatMap((block) =>
      block.type === 'form' && block.form ? [[block.form.formId, block.form] as const] : []
    )
  );
}

/** A placed form can belong to a payment or campaign flow, including a legacy form block. */
export async function specialConfirmationPath(
  site: Site,
  id: string,
  locale: string,
  source: NonNullable<ReturnType<typeof confirmationBack>>
) {
  const visitor = anonymousPrincipal(siteTenant(site), ['content:read', 'forms:read']);
  const rt = runtime();
  const flow = await rt.uow.run(visitor, (ctx) => formConfirmationFlow(ctx, id));
  const fallback = site.tenant.defaultLocale;
  if (flow.status === 'payment')
    return thanksPath(source, locale, fallback) + '?' + new URLSearchParams({ form: id });
  if (flow.status !== 'campaign') return null;
  const card = await rt.invoker.run(useCases.getCampaignCard, visitor, {
    campaignId: flow.campaignId,
    locale,
  });
  return card.available
    ? thanksPath(card.landing, locale, fallback) +
        '?' +
        new URLSearchParams({ back: contentPath(source, locale, fallback) })
    : null;
}
