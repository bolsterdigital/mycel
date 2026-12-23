// The two pure helpers of the image editor's host. What talks to the server or the canvas is
// shown in a browser (e2e/lib/media/image-editor.ts).
import { describe, expect, it } from 'vitest';
import { fontSource, imageName } from './image-editor.js';

describe('imageName', () => {
  it('makes a file name of a title', () => {
    expect(imageName('Één stráát, vol bomen!')).toBe('een-straat-vol-bomen.png');
  });
  it('has a name for a title without letters, and an end', () => {
    expect(imageName('…')).toMatch(/^[a-z-]+\.png$/);
    expect(imageName('straat '.repeat(40)).length).toBeLessThan(100);
  });
});

describe('fontSource', () => {
  const fonts = { 'inter:700': { url: '/fonts/inter.woff2', weight: '400 700' } };
  it('gives the file of a catalogue font in the weight asked for', () => {
    const font = { family: 'Inter', weight: 700, face: { kind: 'catalog', key: 'inter' } } as const;
    expect(fontSource({ fonts } as never, font as never)).toMatchObject({
      url: '/fonts/inter.woff2',
    });
    expect(() => fontSource({ fonts } as never, { ...font, weight: 500 } as never)).toThrow();
  });
  it('refuses an uploaded font', () => {
    const face = { kind: 'asset', id: 'x', sha256: 'a'.repeat(64) };
    expect(() =>
      fontSource({ fonts } as never, { family: 'Eigen', weight: 700, face } as never)
    ).toThrow('unknown font');
  });
});
