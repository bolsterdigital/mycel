// A chart as a PNG, for a link preview and a mail. The chart core places everything: the
// frame with the title, the drawing, the note and source, each line of text already a path in the
// site's font (`card-fonts.ts`). sharp rasterises that SVG in this process. The core hands over a
// checked chart, the light colours and the logo's bytes, so nothing here reads a URL.
//
// Rejected: the chart's web SVG through librsvg (its text would come from the container's
// fontconfig) and a screenshot of the block (a browser per image).

import sharp from 'sharp';
import { altText, frameSize, frameSvg, type ChartTokens } from '@mycel/chart';
import type { ChartImage, ChartImageDrawing } from '@mycel/core';
import { cardLetters } from './card-fonts.js';

/** Twice the height the frame gives a logo, so it stays sharp after scaling. */
const LOGO_HEIGHT = 104;

/** The plate's edge around the logo, as a share of the logo's height. */
const PLATE_EDGE = 0.25;

/**
 * The logo as the PNG `data:` URL the frame embeds: librsvg reads no WebP, the stored form. On a
 * plate of its own background where that is not the page's, as the site's header shows it.
 */
async function logoOf(
  { bytes, background }: { bytes: Uint8Array; background: string },
  page: string
) {
  let { data, info } = await sharp(bytes, { limitInputPixels: 4_000_000 })
    .resize({ height: LOGO_HEIGHT, width: 640, fit: 'inside', withoutEnlargement: true })
    .png()
    .toBuffer({ resolveWithObject: true });
  if (background.toLowerCase() !== page.toLowerCase()) {
    const edge = Math.round(info.height * PLATE_EDGE);
    ({ data, info } = await sharp(data)
      .extend({ top: edge, bottom: edge, left: edge, right: edge, background })
      .flatten({ background })
      .png()
      .toBuffer({ resolveWithObject: true }));
  }
  return {
    href: `data:image/png;base64,${data.toString('base64')}`,
    width: info.width,
    height: info.height,
  };
}

/** The SVG that `renderChartImage` rasterises; apart, so a test can read what it is made of. */
export async function chartImageSvg(d: ChartImageDrawing): Promise<string> {
  const { slots, ...surfaces } = d.colours;
  const text = cardLetters(d.bodyFont);
  const tokens: ChartTokens = {
    scheme: 'light',
    ...surfaces,
    slots: {
      'series-1': slots.series1,
      'series-2': slots.series2,
      'series-3': slots.series3,
      rest: slots.rest,
      accent: slots.accent,
    },
    // Named only where a line falls back to `<text>`, which `cardLetters` rules out.
    headingFont: 'sans-serif',
    textFont: 'sans-serif',
    headingWeight: 400,
    // As on the site (`apps/web/src/lib/blocks/chart-tokens.ts`).
    dataRadius: 2,
    surfaceRadius: 6,
    headingCharWidth: 0.64,
    textCharWidth: 0.58,
  };
  return frameSvg(d.spec, {
    tokens,
    format: d.format,
    language: d.language,
    fonts: { heading: cardLetters(d.headingFont), text, strong: text },
    logo: d.logo && (await logoOf(d.logo, d.colours.surface)),
    wordmark: d.siteName,
  });
}

export async function renderChartImage(d: ChartImageDrawing): Promise<ChartImage> {
  const svg = await chartImageSvg(d);
  const png = await sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toBuffer();
  return {
    bytes: new Uint8Array(png.buffer, png.byteOffset, png.byteLength),
    ...frameSize(d.format),
    alt: altText(d.spec, d.language),
  };
}
