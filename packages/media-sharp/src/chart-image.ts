// A chart as a PNG, for a link preview and a mail. The chart core places everything, each line of
// text already a path in the site's font (`card-fonts.ts`): for a preview the frame with title,
// note and source, for a mail the drawing alone, since the mail words those itself. sharp
// rasterises that SVG in this process. The core hands over a checked chart, the light colours and
// the logo's bytes, so nothing here reads a URL.
//
// Rejected: the chart's web SVG through librsvg (its text would come from the container's
// fontconfig) and a screenshot of the block (a browser per image).

import sharp from 'sharp';
import { altText, frameSvg, mailSvg, type ChartTokens } from '@mycel/chart';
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

/** Twice the width a mail shows an image at. */
const MAIL_WIDTH = 1200;

/**
 * A chart may have hundreds of rows. Past this height the image gets fewer pixels, never fewer
 * than one per unit of the drawing: the smallest letters are then still 12 px.
 */
const MAIL_MAX_HEIGHT = 6000;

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
  const still = {
    tokens,
    language: d.language,
    fonts: { heading: cardLetters(d.headingFont), text, strong: text },
  };
  if (d.format === 'mail') return mailSvg(d.spec, still);
  return frameSvg(d.spec, {
    ...still,
    logo: d.logo && (await logoOf(d.logo, d.colours.surface)),
    wordmark: d.siteName,
  });
}

export async function renderChartImage(d: ChartImageDrawing): Promise<ChartImage> {
  const svg = Buffer.from(await chartImageSvg(d));
  let scale = 1;
  if (d.format === 'mail') {
    const { width, height } = await sharp(svg).metadata();
    scale = Math.min(MAIL_WIDTH / width, Math.max(1, MAIL_MAX_HEIGHT / height));
  }
  const { data, info } = await sharp(svg, { density: 72 * scale })
    .png({ compressionLevel: 9 })
    .toBuffer({ resolveWithObject: true });
  return {
    bytes: new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
    width: info.width,
    height: info.height,
    alt: altText(d.spec, d.language),
  };
}
