import sharp, { type Metadata } from 'sharp';

/** What we accept, judged by the file's real content (magic bytes), never by its name or declared type */
const ALLOWED_FORMATS = new Set(['jpeg', 'png', 'webp', 'avif']);
const MAX_PIXELS = 40_000_000;

export class ImageError extends Error {}

export interface ProcessedImage {
  full: Buffer;
  thumb: Buffer;
  width: number;
  height: number;
}

/**
 * Validates an uploaded image and re-encodes it: this drops any metadata (EXIF, GPS), embedded
 * payloads and polyglot tricks. Output is a 1200px-wide WebP plus a 320px thumbnail.
 */
export async function processImage(input: Buffer): Promise<ProcessedImage> {
  let meta: Metadata;
  try {
    meta = await sharp(input, { limitInputPixels: MAX_PIXELS }).metadata();
  } catch {
    throw new ImageError('That file is not a valid image.');
  }
  if (!meta.format || !ALLOWED_FORMATS.has(meta.format)) throw new ImageError('Use a JPEG, PNG, WebP or AVIF image.');
  if (!meta.width || !meta.height) throw new ImageError('That file is not a valid image.');
  if (meta.width < 200 || meta.height < 200) throw new ImageError('The image is too small (at least 200×200 pixels).');

  const base = () => sharp(input, { limitInputPixels: MAX_PIXELS }).rotate(); // rotate() applies EXIF orientation, then output drops the tags
  const full = await base().resize({ width: 1200, withoutEnlargement: true }).webp({ quality: 82 }).toBuffer({ resolveWithObject: true });
  const thumb = await base().resize({ width: 320, withoutEnlargement: true }).webp({ quality: 78 }).toBuffer();
  return { full: full.data, thumb, width: full.info.width, height: full.info.height };
}
