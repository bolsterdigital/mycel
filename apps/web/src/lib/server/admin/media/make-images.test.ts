// Who gets the image editor, and that no route loosens the opener policy. The second reads the
// sources: a route can set the header itself, so one that did would pass every test of the header
// function.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Capability } from '@mycel/core';
import { principal } from '@mycel/core/testing';
import { describe, expect, it } from 'vitest';
import { mayMakeImages } from './make-images.js';

const author: Capability[] = ['content:read', 'media:read', 'media:write'];

describe('mayMakeImages', () => {
  it('is for whoever may read the style and store in Media', () => {
    expect(mayMakeImages(principal({ capabilities: author }))).toBe(true);
  });

  it.each(author)('needs %s', (capability) => {
    const capabilities = author.filter((held) => held !== capability);
    expect(mayMakeImages(principal({ capabilities }))).toBe(false);
  });
});

describe('the looser opener policy', () => {
  it('is set nowhere', () => {
    const src = fileURLToPath(new URL('../../../../', import.meta.url));
    const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter(
      (file) =>
        statSync(src + file).isFile() &&
        /\.(ts|js|svelte)$/.test(file) &&
        !file.endsWith('.test.ts') &&
        readFileSync(src + file, 'utf8').includes('same-origin-allow-popups')
    );
    expect(files).toEqual([]);
  });
});
