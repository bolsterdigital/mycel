// Who may make images (docs/reference/media.md § Making an image), and the separate image editor an
// installation may still offer in a window of its own. The entrance in the library and the pages
// ask here, so they never disagree. The window's two values are the installation's settings;
// nothing here reads the request.
import { can, type Principal } from '@mycel/core';
import type { RuntimeConfig } from '@mycel/api/compose';

export interface ImageCreator {
  origin: string;
  project: string;
}

/** An image takes the site's style, a photo from Media, and ends up there. */
export const mayMakeImages = (principal: Principal): boolean =>
  (['content:read', 'media:read', 'media:write'] as const).every((capability) =>
    can(principal, capability)
  );

/** Null without a setting for this site, or without the rights to see and store its media. */
export function imageCreatorFor(
  config: Pick<RuntimeConfig, 'IMAGE_CREATOR_ORIGIN' | 'IMAGE_CREATOR_PROJECTS'>,
  principal: Principal
): ImageCreator | null {
  const origin = config.IMAGE_CREATOR_ORIGIN;
  const project = config.IMAGE_CREATOR_PROJECTS?.[principal.tenantId];
  return origin && project && mayMakeImages(principal) ? { origin, project } : null;
}
