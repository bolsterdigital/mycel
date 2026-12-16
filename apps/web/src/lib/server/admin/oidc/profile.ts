// Display claims belong to the verified operator's session. UserInfo can refresh them at sign-in
// without keeping the access token or contacting the provider on every admin page.
import { setTimeout as delay } from 'node:timers/promises';
import * as client from 'openid-client';
import type { OperatorSession } from '@mycel/core';

const DREAMKIT_ISSUER = 'https://auth.dreamkit.eu';
const DREAMKIT_PROFILE = 'https://portal.dreamkit.eu/settings#dreamkit-profile';
const DREAMKIT_AVATAR = /^\/assets\/v1\/[a-z0-9_-]+\/users\/[a-z0-9_-]+\/avatar$/i;

function isDreamkitIssuer(issuer: string): boolean {
  return issuer === DREAMKIT_ISSUER || issuer === DREAMKIT_ISSUER + '/';
}

/** Mycel only requests HTTPS images from the account's issuer. Keep the asset's version. */
export function profilePicture(value: unknown, issuer: string): string | null {
  if (typeof value !== 'string' || value.length > 1024) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.origin !== new URL(issuer).origin) return null;
    if (url.username || url.password || url.hash) return null;
    if (isDreamkitIssuer(issuer) && !DREAMKIT_AVATAR.test(url.pathname)) return null;
    return url.href.length <= 1024 ? url.href : null;
  } catch {
    return null;
  }
}

function profileName(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const name = value.trim();
  return name.length > 0 && name.length <= 200 && !/\p{Cc}/u.test(name) ? name : null;
}

async function optionalUserInfo(config: client.Configuration, token: string, subject: string) {
  const wait = new AbortController();
  try {
    return await Promise.race([
      client.fetchUserInfo(config, token, subject).catch(() => null),
      delay(4000, null, { signal: wait.signal }),
    ]);
  } finally {
    wait.abort();
  }
}

export interface LoginProfile {
  name: string | null;
  picture: string | null;
}

export async function loginProfile(
  config: client.Configuration,
  claims: client.IDToken,
  accessToken: string,
  scopes: string
): Promise<LoginProfile> {
  const userInfo =
    config.serverMetadata().userinfo_endpoint && scopes.split(/\s+/).includes('profile')
      ? await optionalUserInfo(config, accessToken, claims.sub)
      : null;
  return {
    name: profileName(userInfo?.name) ?? profileName(claims.name),
    // A successful response is authoritative for the picture, including its absence.
    picture: profilePicture((userInfo ?? claims).picture, claims.iss),
  };
}

export function dreamkitProfileLink(session: OperatorSession): string | null {
  return session.profile && isDreamkitIssuer(session.profile.issuer) ? DREAMKIT_PROFILE : null;
}
