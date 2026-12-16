// The image editor of a site, for whoever may store what it makes (docs/reference/media.md § Images
// from the image editor). The entrance in the library and the page itself ask here, so they never
// disagree. Both values are the installation's settings; nothing here reads the request.
import { can, type Principal } from '@mycel/core';
import type { RuntimeConfig } from '@mycel/api/compose';

export interface ImageCreator {
  origin: string;
  project: string;
}

/** Null without a setting for this site, or without the rights to see and store its media. */
export function imageCreatorFor(
  config: Pick<RuntimeConfig, 'IMAGE_CREATOR_ORIGIN' | 'IMAGE_CREATOR_PROJECTS'>,
  principal: Principal
): ImageCreator | null {
  const origin = config.IMAGE_CREATOR_ORIGIN;
  const project = config.IMAGE_CREATOR_PROJECTS?.[principal.tenantId];
  const allowed = (['content:read', 'media:read', 'media:write'] as const).every((capability) =>
    can(principal, capability)
  );
  return origin && project && allowed ? { origin, project } : null;
}
