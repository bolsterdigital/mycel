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
  it('gives the file of a catalogue font in the weight asked for', async () => {
    const font = { family: 'Inter', weight: 700, face: { kind: 'catalog', key: 'inter' } } as const;
    expect(await fontSource({ fonts }, font)).toMatchObject({
      url: '/fonts/inter.woff2',
    });
    await expect(fontSource({ fonts }, { ...font, weight: 500 })).rejects.toThrow('unknown font');
  });
  it('refuses an uploaded font the style does not name', async () => {
    const face = { kind: 'asset', asset: { id: 'x', sha256: 'a'.repeat(64) } } as const;
    await expect(fontSource({ fonts }, { family: 'Eigen', weight: 700, face })).rejects.toThrow(
      'unknown font'
    );
  });
});
