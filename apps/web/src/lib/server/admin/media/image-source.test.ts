// Which photo may go into an image, per licence of the closed list, so a licence added later has
// to be decided here.
import { LICENCE_CODES, type MediaView } from '@mycel/core';
import { describe, expect, it } from 'vitest';
import { imageSource } from './image-source.js';

type Source = Parameters<typeof imageSource>[0];
const variant = (name: string, format: string, width: number | null) => ({
  name,
  format,
  width,
  height: null,
  path: '',
});
const photo = (over: Partial<Source> = {}): Source => ({
  kind: 'image',
  contentType: 'image/jpeg',
  access: 'public',
  licence: { code: 'own-work' },
  variants: [
    variant('thumb', 'webp', 160),
    variant('w960', 'webp', 960),
    variant('w1920', 'avif', 1920),
    variant('w1920', 'webp', 1920),
  ] satisfies MediaView['variants'],
  ...over,
});

describe('imageSource', () => {
  it('takes the widest WebP', () => {
    expect(imageSource(photo())).toEqual({ ok: true, file: 'w1920.webp', confirm: false });
  });

  it('decides every licence', () => {
    const outcome = (licence: Source['licence']) => {
      const source = imageSource(photo({ licence }));
      return !source.ok ? 'refused' : source.confirm ? 'confirm' : 'free';
    };
    expect(outcome(null)).toBe('confirm');
    expect(
      Object.fromEntries(
        LICENCE_CODES.map((code) => [
          code,
          outcome(code === 'other' ? { code, text: 'Pers' } : { code }),
        ])
      )
    ).toEqual({
      'cc-by': 'free',
      'cc-by-sa': 'free',
      'cc-by-nc': 'free',
      'cc-by-nd': 'refused',
      cc0: 'free',
      'all-rights-reserved': 'confirm',
      'own-work': 'free',
      permission: 'confirm',
      other: 'confirm',
    });
  });

  it.each([
    ['restricted', { access: 'restricted' as const }],
    ['kind', { kind: 'document' as const }],
    ['animated', { variants: [variant('thumb', 'webp', 160), variant('file', 'gif', 400)] }],
  ])('refuses: %s', (reason, over) => {
    expect(imageSource(photo(over))).toEqual({
      ok: false,
      error: `admin.imageEditor.source.${reason}`,
    });
  });
});
