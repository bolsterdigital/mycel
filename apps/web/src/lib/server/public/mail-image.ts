// `/_mail/<id>.png` on every site: an image drawn for a mail (core `mailing/images.ts`).
//
//   an unknown id, another site's image, an item in the trash or restricted since -> 404, no-store
//   anything else                                    -> 200, public for a day, with an ETag
//
// The bytes never change under an id, but the item can be withdrawn, so a cache asks again after a
// day; `immutable`, as a media variant has, would keep a withdrawn image for a year. What a mail
// provider copied when the mail was opened stays there. The route draws nothing: a mail image
// exists before its mail is sent. Rejected: a signed address with an end (a newsletter is reread
// years later).
import {
  anonymousPrincipal,
  isUuid,
  mailImageKey,
  useCases,
  UseCaseError,
  type BlobStore,
  type Invoker,
  type Logger,
  type TenantRef,
} from '@mycel/core';
import { NO_STORE } from '../http/http-cache.js';

const CACHE = 'public, max-age=86400';

const notFound = () =>
  new Response(null, {
    status: 404,
    headers: { 'cache-control': NO_STORE, 'x-content-type-options': 'nosniff' },
  });

export async function serveMailImage(
  deps: { invoker: Invoker; blobs: BlobStore; log?: Logger },
  /** The visited site's tenant with its access (`siteTenant(site)`). */
  tenant: Exclude<TenantRef, string>,
  file: string
): Promise<Response> {
  const id = /^([0-9a-f-]{36})\.png$/.exec(file)?.[1];
  if (!id || !isUuid(id)) return notFound();
  let image;
  try {
    image = await deps.invoker.run(
      useCases.getMailImage,
      anonymousPrincipal(tenant, ['content:read']),
      { imageId: id }
    );
  } catch (e) {
    if (e instanceof UseCaseError && e.code === 'not_found') return notFound();
    throw e;
  }
  const bytes = await deps.blobs.get(mailImageKey(tenant.id, id));
  if (!bytes) {
    deps.log?.error('mail image: in the register but not in the store', { imageId: id });
    return notFound();
  }
  // hooks.server.ts answers a matching If-None-Match with a 304 (http-cache.ts).
  return new Response(new Uint8Array(bytes), {
    headers: {
      'content-type': 'image/png',
      etag: `"${image.checksum}"`,
      'cache-control': CACHE,
      'x-content-type-options': 'nosniff',
    },
  });
}
