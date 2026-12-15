import sharp, { type Metadata } from 'sharp';

const ALLOWED = new Set(['jpeg', 'png', 'webp', 'gif', 'avif']);
const MAX_PIXELS = 60_000_000;

export class PageError extends Error {}

export interface BuiltPage {
  thumb: Buffer;
  std: Buffer;
  zoom: Buffer;
  /** size of the standard image, which the reader lays out with */
  width: number;
  height: number;
  /** a wide page: a double-page spread */
  spread: boolean;
  /** the width and height of the original, for the admin */
  originalWidth: number;
  originalHeight: number;
}

/** wider than this (width / height) counts as a double-page spread */
export const SPREAD_RATIO = 1.2;

/**
 * One uploaded page becomes three WebP images: a thumbnail, the standard reading size and a high-resolution size for zooming.
 * Re-encoding also removes metadata and anything hidden in the file. The original is never kept or served.
 */
export async function buildPage(input: Buffer): Promise<BuiltPage> {
  let meta: Metadata;
  try {
    meta = await sharp(input, { limitInputPixels: MAX_PIXELS }).metadata();
  } catch {
    throw new PageError('A page is not a valid image.');
  }
  if (!meta.format || !ALLOWED.has(meta.format) || !meta.width || !meta.height) throw new PageError('A page is not a supported image.');
  // EXIF orientation can swap the sides
  const swapped = (meta.orientation ?? 1) >= 5;
  const ow = swapped ? meta.height : meta.width;
  const oh = swapped ? meta.width : meta.height;
  if (ow < 50 || oh < 50) throw new PageError('A page image is too small.');
  const spread = ow / oh > SPREAD_RATIO;

  const base = () => sharp(input, { limitInputPixels: MAX_PIXELS }).rotate();
  const fit = (w: number, h: number) => ({ width: w, height: h, fit: 'inside' as const, withoutEnlargement: true });
  const std = await base().resize(fit(spread ? 1800 : 1100, spread ? 1400 : 1700)).webp({ quality: 80 }).toBuffer({ resolveWithObject: true });
  const zoom = await base().resize(fit(spread ? 3400 : 2000, spread ? 2600 : 3000)).webp({ quality: 82 }).toBuffer();
  const thumb = await base().resize(fit(spread ? 420 : 260, 400)).webp({ quality: 70 }).toBuffer();
  return { thumb, std: std.data, zoom, width: std.info.width, height: std.info.height, spread, originalWidth: ow, originalHeight: oh };
}

export const pageKeys = (comicId: string, pageId: string) => ({
  thumbKey: `comics/${comicId}/${pageId}-t.webp`,
  stdKey: `comics/${comicId}/${pageId}-s.webp`,
  zoomKey: `comics/${comicId}/${pageId}-z.webp`,
});
