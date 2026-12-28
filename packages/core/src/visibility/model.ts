// Whether a site is open to visitors (ADR 047 rule 1): the site's own setting, and the one
// question every front asks of it. Open takes both layers: the hoster's right `public_site` and
// the setting `public`. The setting is a word, not a boolean, because "not public" is a state the
// admin names and the platform API takes as a value.
// Rejected: a third tenant status beside `suspended` (that is the hoster's lever and stops
// commands; an editor of a closed site works on as usual), and each front combining the two layers
// itself, where a next front would forget one of them.

import { z } from 'zod';
import type { TenantAccess } from '../entitlements/model.js';

export const SiteVisibility = z.enum(['public', 'closed']);
export type SiteVisibility = z.infer<typeof SiteVisibility>;

/** Whether a visitor without a view pass gets this site at all. */
export const siteIsOpen = (access: Pick<TenantAccess, 'entitlements' | 'visibility'>): boolean =>
  access.entitlements.public_site && access.visibility === 'public';
