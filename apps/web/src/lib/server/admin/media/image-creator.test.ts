// Who gets the image editor, and that its page is the only one with a looser opener policy. The
// second reads the sources: the policy is set by a route, so a second route that set it would pass
// every test of the header function. The header itself is checked in a browser
// (e2e/lib/integrations/image-creator.ts).
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Capability } from '@mycel/core';
import { principal } from '@mycel/core/testing';
import { describe, expect, it } from 'vitest';
import { imageCreatorFor, mayMakeImages } from './image-creator.js';

const SITE = '0190a0b0-0000-7000-8000-000000000001';
const OTHER = '0190a0b0-0000-7000-8000-000000000002';
const config = {
  IMAGE_CREATOR_ORIGIN: 'https://images.example',
  IMAGE_CREATOR_PROJECTS: { [SITE]: 'my-project' },
};
const member = (capabilities: Capability[], tenantId = SITE) =>
  principal({ tenantId, capabilities });
const author: Capability[] = ['content:read', 'media:read', 'media:write'];

describe('imageCreatorFor', () => {
  it('gives the project of the own site', () => {
    expect(imageCreatorFor(config, member(author))).toEqual({
      origin: 'https://images.example',
      project: 'my-project',
    });
  });

  it('gives nothing to a site without a project, or without the setting', () => {
    expect(imageCreatorFor(config, member(author, OTHER))).toBeNull();
    expect(imageCreatorFor({}, member(author))).toBeNull();
  });

  it.each(['content:read', 'media:read', 'media:write'] as const)('needs %s', (capability) => {
    expect(
      imageCreatorFor(config, member(author.filter((held) => held !== capability)))
    ).toBeNull();
    expect(mayMakeImages(member(author.filter((held) => held !== capability)))).toBe(false);
  });

  it('leaves the built-in editor to the rights alone', () => {
    expect(mayMakeImages(member(author, OTHER))).toBe(true);
  });
});

describe('the looser opener policy', () => {
  it('is set by the page of the image editor and nowhere else', () => {
    const src = fileURLToPath(new URL('../../../../', import.meta.url));
    const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter(
      (file) =>
        statSync(src + file).isFile() &&
        /\.(ts|js|svelte)$/.test(file) &&
        !file.endsWith('.test.ts') &&
        readFileSync(src + file, 'utf8').includes('same-origin-allow-popups')
    );
    expect(files).toEqual(['routes/(admin)/admin/[tenant]/media/create/window/+page.server.ts']);
  });
});
