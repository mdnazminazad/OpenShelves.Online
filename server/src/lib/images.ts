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
 * With `svg: true` a plain SVG is accepted too (see processSvg).
 */
export async function processImage(input: Buffer, opts: { svg?: boolean } = {}): Promise<ProcessedImage> {
  if (opts.svg && looksLikeSvg(input)) return processSvg(input);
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

const looksLikeSvg = (b: Buffer) => /<svg[\s>]/i.test(b.subarray(0, 2048).toString('utf8'));

const UNSAFE_SVG = [
  /<script/i,
  /<foreignObject/i,
  /<!ENTITY/i,
  /<!DOCTYPE[^>]*\[/i,
  /xml-stylesheet/i,
  /@import/i,
  /\son[a-z]+\s*=/i, // onclick=, onload=…
  /href\s*=\s*["'](?!data:image\/(?:png|jpeg|webp);base64,|#)/i, // links to other files or sites
  /url\(\s*["']?(?!#)(?:https?:|file:|\/\/)/i,
];

/**
 * SVG is an XML document that can carry scripts and references to other files, so it is never
 * stored or served as is: it is checked, drawn to pixels, and only the WebP is kept.
 */
export function assertSafeSvg(text: string) {
  if (UNSAFE_SVG.some((re) => re.test(text))) throw new ImageError('That SVG uses features that are not allowed (scripts or links to other files). Export a plain SVG.');
}

async function processSvg(input: Buffer): Promise<ProcessedImage> {
  if (input.length > 1024 * 1024) throw new ImageError('The SVG is larger than 1 MB.');
  assertSafeSvg(input.toString('utf8'));
  try {
    const full = await sharp(input, { density: 192, limitInputPixels: MAX_PIXELS }).resize({ width: 1024 }).webp({ quality: 85, alphaQuality: 100 }).toBuffer({ resolveWithObject: true });
    const thumb = await sharp(input, { density: 96, limitInputPixels: MAX_PIXELS }).resize({ width: 320 }).webp({ quality: 80 }).toBuffer();
    return { full: full.data, thumb, width: full.info.width, height: full.info.height };
  } catch {
    throw new ImageError('That SVG could not be read.');
  }
}
