import fs from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

/** the English model, shipped with the @tesseract.js-data/eng package (no download at run time) */
const langPath = fileURLToPath(new URL('../../node_modules/@tesseract.js-data/eng/4.0.0_best_int', import.meta.url));

export const ocrAvailable = () => fs.existsSync(`${langPath}/eng.traineddata.gz`);

/**
 * Reads the text on page images (covers, credits, the indicia). Slow and memory-hungry, so it only runs when COMIC_OCR is on,
 * on a handful of pages, with a time limit; the worker is shut down afterwards.
 */
export async function ocrPages(images: Buffer[], timeoutMs = 90_000): Promise<string[]> {
  if (!ocrAvailable() || images.length === 0) return [];
  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker('eng', 1, { langPath, gzip: true, cachePath: os.tmpdir(), logger: () => undefined });
  const texts: string[] = [];
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      (async () => {
        for (const img of images) {
          // grayscale, a fixed width and stretched contrast make small comic lettering far easier to read
          const prepared = await sharp(img, { limitInputPixels: 60_000_000 }).rotate().grayscale().resize({ width: 1800, withoutEnlargement: false }).normalize().png().toBuffer();
          const { data } = await worker.recognize(prepared);
          texts.push(data.text);
        }
      })(),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, timeoutMs); // a partial result is better than none
      }),
    ]);
  } finally {
    clearTimeout(timer);
    await worker.terminate().catch(() => undefined);
  }
  return texts;
}
