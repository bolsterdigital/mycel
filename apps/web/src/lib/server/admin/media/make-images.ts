// Who may make images (docs/reference/media.md § Making an image). The entrance in the library, the
// page and its two routes ask here, so they never disagree.
import { can, type Principal } from '@mycel/core';

/** An image takes the site's style, a photo from Media, and ends up there. */
export const mayMakeImages = (principal: Principal): boolean =>
  (['content:read', 'media:read', 'media:write'] as const).every((capability) =>
    can(principal, capability)
  );
