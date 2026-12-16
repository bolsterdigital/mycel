// The settings of the image editor (docs/reference/media.md): a wrong origin or project map stops
// the process at its start, because afterwards it would only show as an editor that never answers.
import { describe, expect, it } from 'vitest';
import { loadConfig } from './config.js';

const SITE = '0190a0b0-0000-7000-8000-000000000001';
const base = {
  APP_DATABASE_URL: 'postgres://a@localhost/x',
  AUTH_DATABASE_URL: 'postgres://b@localhost/x',
  SIGNING_SECRET: 'test-only-signing-secret',
  PUBLIC_BASE_URL: 'https://example.org',
  MAIL_FROM: 'noreply@example.org',
  PLATFORM_DOMAIN: 'example.org',
};
const origin = 'https://images.example';
const projects = JSON.stringify({ [SITE]: 'my-project' });
const load = (env: Record<string, string>) => loadConfig({ ...base, ...env });

describe('the image editor settings', () => {
  it('are optional together and read per site', () => {
    expect(load({}).IMAGE_CREATOR_PROJECTS).toBeUndefined();
    const config = load({ IMAGE_CREATOR_ORIGIN: origin, IMAGE_CREATOR_PROJECTS: projects });
    expect(config.IMAGE_CREATOR_ORIGIN).toBe(origin);
    expect(config.IMAGE_CREATOR_PROJECTS).toEqual({ [SITE]: 'my-project' });
  });

  it('need each other', () => {
    expect(() => load({ IMAGE_CREATOR_ORIGIN: origin })).toThrow(/need each other/);
    expect(() => load({ IMAGE_CREATOR_PROJECTS: projects })).toThrow(/need each other/);
  });

  it.each(['https://images.example/', 'https://images.example/x', 'https://*.example', 'images'])(
    'refuse %s as an origin',
    (value) =>
      expect(() => load({ IMAGE_CREATOR_ORIGIN: value, IMAGE_CREATOR_PROJECTS: projects })).toThrow(
        /IMAGE_CREATOR_ORIGIN: expected an exact origin/
      )
  );

  it.each(['nonsense', '[]', '{"probe":"my-project"}', `{"${SITE}":"../x"}`, `{"${SITE}":""}`])(
    'refuse %s as projects',
    (value) =>
      expect(() => load({ IMAGE_CREATOR_ORIGIN: origin, IMAGE_CREATOR_PROJECTS: value })).toThrow(
        /IMAGE_CREATOR_PROJECTS/
      )
  );

  it('ask for https in production', () => {
    const env = { IMAGE_CREATOR_ORIGIN: 'http://localhost:5173', IMAGE_CREATOR_PROJECTS: projects };
    expect(load(env).IMAGE_CREATOR_ORIGIN).toBe('http://localhost:5173');
    expect(() => load({ ...env, NODE_ENV: 'production' })).toThrow(
      /IMAGE_CREATOR_ORIGIN must be https in production/
    );
  });
});
