// Serve only the signed-in operator's picture. A same-origin CSS background leaves the
// initials visible on a load error, and the browser makes no request to the issuer.
import { MediaContentType } from '@mycel/core';
import { profilePicture } from '#lib/server/admin/oidc/profile.js';
import { boundedBytes } from '#lib/server/http/body-limit.js';
import { PRIVATE_NO_STORE } from '#lib/server/http/http-cache.js';
import { runtime } from '#lib/server/runtime.js';
import type { RequestHandler } from './$types';

const MAX_PICTURE_BYTES = 2 * 1024 * 1024;

export const GET: RequestHandler = async ({ locals, request }) => {
  const headers = {
    'cache-control': PRIVATE_NO_STORE,
    'content-security-policy': "default-src 'none'; sandbox",
  };
  const missing = () => new Response(null, { status: 404, headers });
  const profile = locals.session?.profile;
  const url = profile && profilePicture(profile.picture, profile.issuer);
  const issuer = URL.parse(runtime().config.OIDC_ISSUER ?? '');
  if (!url || !issuer || new URL(url).origin !== issuer.origin) return missing();

  const stop = new AbortController();
  try {
    const response = await fetch(url, {
      credentials: 'omit',
      redirect: 'error',
      signal: AbortSignal.any([request.signal, stop.signal, AbortSignal.timeout(3000)]),
    });
    const type = MediaContentType.safeParse(response.headers.get('content-type')?.split(';')[0]);
    if (
      !response.ok ||
      !response.body ||
      !type.success ||
      !type.data.startsWith('image/') ||
      Number(response.headers.get('content-length')) > MAX_PICTURE_BYTES
    )
      return missing();
    const body = await boundedBytes(response.body, MAX_PICTURE_BYTES);
    return body?.length
      ? new Response(body, { headers: { ...headers, 'content-type': type.data } })
      : missing();
  } catch {
    return missing();
  } finally {
    stop.abort();
  }
};
