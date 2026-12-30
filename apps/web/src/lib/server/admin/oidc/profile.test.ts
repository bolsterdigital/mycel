import { Configuration, customFetch, type IDToken } from 'openid-client';
import { describe, expect, it } from 'vitest';
import { dreamkitProfileLink, loginProfile, profilePicture } from './profile.js';

const issuer = 'https://auth.dreamkit.eu';
const picture = `${issuer}/assets/v1/team/users/operator/avatar?v=new`;
const token = {
  iss: issuer,
  aud: 'mycel',
  exp: 99999,
  iat: 0,
  sub: 'operator',
  name: 'Token Name',
  picture: picture.replace('new', 'old'),
} satisfies IDToken;

function provider(userInfo: Response) {
  const endpoint = `${issuer}/oidc/v1/userinfo`;
  const config = new Configuration({ issuer, userinfo_endpoint: endpoint }, 'mycel');
  config[customFetch] = async (url, options) => {
    if (
      String(url) !== endpoint ||
      new Headers(options.headers).get('authorization') !== 'Bearer profile-token'
    )
      return new Response(null, { status: 400 });
    return userInfo;
  };
  return config;
}

describe('operator profile claims', () => {
  it('uses the verified subject and refreshes the name and the exact versioned asset', async () => {
    const config = provider(Response.json({ sub: token.sub, name: 'Profile Name', picture }));
    await expect(loginProfile(config, token, 'profile-token', 'openid profile')).resolves.toEqual({
      name: 'Profile Name',
      picture,
    });
  });

  it('clears a stale token picture when the successful refresh has no picture', async () => {
    const config = provider(Response.json({ sub: token.sub }));
    await expect(loginProfile(config, token, 'profile-token', 'profile')).resolves.toEqual({
      name: token.name,
      picture: null,
    });
  });

  it.each([
    () => new Response(null, { status: 503 }),
    () => Response.json({ sub: 'different-operator', name: 'Different Account', picture }),
  ])('falls back to the verified token when UserInfo fails', async (response) => {
    await expect(
      loginProfile(provider(response()), token, 'profile-token', 'profile')
    ).resolves.toEqual({
      name: token.name,
      picture: token.picture,
    });
  });

  it('never sends the access token to UserInfo without the profile scope', async () => {
    const config = provider(Response.json({ sub: token.sub, picture }));
    let called = false;
    config[customFetch] = async () => {
      called = true;
      return new Response(null, { status: 503 });
    };
    await expect(loginProfile(config, token, 'profile-token', 'openid email')).resolves.toEqual({
      name: token.name,
      picture: token.picture,
    });
    expect(called).toBe(false);
  });

  it('accepts same-origin HTTPS assets and exposes the portal link for Dreamkit ID alone', () => {
    const generic = 'https://login.example.test/oidc';
    expect(profilePicture(picture, issuer)).toBe(picture);
    expect(profilePicture('https://login.example.test/picture.png', generic)).toBe(
      'https://login.example.test/picture.png'
    );
    for (const unsafe of [
      picture.replace('https:', 'http:'),
      picture.replace('auth.dreamkit.eu', 'auth.dreamkit.eu.example.test'),
      picture.replace('auth.dreamkit.eu', 'user:pass@auth.dreamkit.eu'),
      `${issuer}/other.png`,
      '/assets/v1/team/users/operator/avatar',
      'data:image/svg+xml,test',
    ])
      expect(profilePicture(unsafe, issuer)).toBeNull();

    const session = {
      operatorId: 'operator',
      email: 'operator@example.test',
      name: 'Operator',
      secondStep: false,
      issuedAt: new Date(0),
      expiresAt: new Date(1),
    };
    expect(dreamkitProfileLink({ ...session, profile: { issuer, picture: null } })).toBe(
      'https://portal.dreamkit.eu/settings#dreamkit-profile'
    );
    expect(
      dreamkitProfileLink({ ...session, profile: { issuer: generic, picture: null } })
    ).toBeNull();
    expect(dreamkitProfileLink(session)).toBeNull();
  });
});
