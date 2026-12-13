// One site-relative destination per ordinary form and locale. A return address may select
// an existing placement of that form. It cannot change the site, locale or form.

import { anonymousPrincipal, contentPath, formConfirmation } from '@mycel/core';
import type { Principal } from '@mycel/core';
import type { RenderBlock } from '#lib/blocks/model.js';
import { parseContentPath, plainSitePath } from '../content-route.js';
import { runtime } from '../../runtime.js';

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
