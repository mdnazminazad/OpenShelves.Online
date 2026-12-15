import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCanvas } from '@napi-rs/canvas';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { config } from '../config.js';
import { PdfError } from './documentResult.js';

const pkgDir = path.dirname(fileURLToPath(import.meta.resolve('pdfjs-dist/package.json')));
// pdf.js wants a directory path that ends in a forward slash, on Windows too
const asDir = (p: string) => path.join(pkgDir, p).split(path.sep).join('/') + '/';

export interface PdfLine {
  text: string;
  size: number;
  y: number;
  page: number;
}

export interface PdfRead {
  pageCount: number;
  info: { title?: string; author?: string; subject?: string; keywords?: string; language?: string };
  /** titles of the top-level bookmarks, if the PDF has any */
  outline: string[];
  /** text of each page, for the first pages up to the size cap */
  pageTexts: string[];
  /** the first three pages as lines with their font size, to find the title and author */
  lines: PdfLine[];
  /** words on page one, to tell a cover from a text page */
  firstPageWords: number;
  /** draws a page as a PNG, `width` pixels wide */
  render: (page: number, width: number) => Promise<{ png: Buffer; width: number; height: number }>;
  destroy: () => Promise<void>;
}

const MAX_TEXT_PAGES = 400;
const MAX_TEXT_CHARS = 2_000_000;
const READ_TIMEOUT_MS = 120_000;

async function withTimeout<T>(p: Promise<T>, ms: number, onTimeout: () => void): Promise<T> {
  let t: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      p,
      new Promise<T>((_, reject) => {
        t = setTimeout(() => {
          onTimeout();
          reject(new PdfError('timeout'));
        }, ms);
      }),
    ]);
  } finally {
    clearTimeout(t);
  }
}

export const classify = (err: unknown): PdfError => {
  if (err instanceof PdfError) return err;
  const name = (err as { name?: string })?.name ?? '';
  if (name === 'PasswordException') return new PdfError('password');
  if (name === 'InvalidPDFException' || name === 'FormatError' || name === 'MissingPDFException') return new PdfError('corrupt');
  return new PdfError('unsupported', `This PDF could not be read (${name || 'unknown error'}).`);
};

const clean = (s: unknown) => (typeof s === 'string' ? s.replace(/\0/g, '').trim() : undefined) || undefined;

/**
 * Opens a PDF and reads what the analysis needs. Nothing in the file is executed: scripting is off,
 * `eval` is off, fonts are not installed, and reading is stopped after a time limit.
 */
export async function readPdf(data: Buffer): Promise<PdfRead> {
  const task = pdfjs.getDocument({
    data: new Uint8Array(data),
    disableFontFace: true,
    useSystemFonts: false,
    enableXfa: false,
    verbosity: 0,
    standardFontDataUrl: asDir('standard_fonts'),
    cMapUrl: asDir('cmaps'),
    cMapPacked: true,
  });
  let pdf: Awaited<typeof task.promise>;
  try {
    pdf = await withTimeout(task.promise, 30_000, () => void task.destroy());
  } catch (err) {
    throw classify(err);
  }
  const destroy = async () => {
    try {
      await task.destroy();
    } catch {
      /* already gone */
    }
  };

  try {
    if (pdf.numPages > config.PDF_MAX_PAGES) throw new PdfError('too_many_pages');
    const meta = await pdf.getMetadata().catch(() => null);
    const info = (meta?.info ?? {}) as Record<string, unknown>;
    const xmp = meta?.metadata as { get?: (k: string) => unknown } | null | undefined;

    const outlineRaw = await pdf.getOutline().catch(() => null);
    const outline = (outlineRaw ?? []).map((o) => clean(o.title)).filter((t): t is string => Boolean(t)).slice(0, 40);
    const pageTexts: string[] = [];
    const lines: PdfLine[] = [];
    let firstPageWords = 0;
    let chars = 0;
    const started = Date.now();
    const readAll = (async () => {
      for (let n = 1; n <= Math.min(pdf.numPages, MAX_TEXT_PAGES); n++) {
        if (chars > MAX_TEXT_CHARS || Date.now() - started > READ_TIMEOUT_MS - 20_000) break;
        const page = await pdf.getPage(n);
        const content = await page.getTextContent();
        const items = content.items.filter((i): i is typeof i & { str: string; transform: number[] } => 'str' in i && i.str.trim() !== '');
        pageTexts.push(items.map((i) => i.str).join(' ').replace(/\s+/g, ' ').trim());
        chars += pageTexts[n - 1]!.length;
        if (n <= 3) {
          // join pieces that sit on the same baseline into lines
          const rows: Array<{ y: number; size: number; parts: Array<{ x: number; s: string }> }> = [];
          for (const it of items) {
            const [a, b, , , x, y] = it.transform as [number, number, number, number, number, number];
            const size = Math.hypot(a, b);
            const row = rows.find((r) => Math.abs(r.y - y) < Math.max(1.5, size * 0.25));
            if (row) {
              row.parts.push({ x: x!, s: it.str });
              row.size = Math.max(row.size, size);
            } else rows.push({ y: y!, size, parts: [{ x: x!, s: it.str }] });
          }
          for (const r of rows.sort((p, q) => q.y - p.y)) {
            const text = r.parts.sort((p, q) => p.x - q.x).map((p) => p.s).join(' ').replace(/\s+/g, ' ').trim();
            if (text) lines.push({ text, size: r.size, y: r.y, page: n });
          }
        }
        if (n === 1) firstPageWords = pageTexts[0]!.split(/\s+/).filter(Boolean).length;
        page.cleanup();
      }
    })();
    await withTimeout(readAll, READ_TIMEOUT_MS, () => void task.destroy());

    return {
      pageCount: pdf.numPages,
      info: {
        title: clean(info.Title),
        author: clean(info.Author),
        subject: clean(info.Subject),
        keywords: clean(info.Keywords),
        language: clean(info.Language) ?? clean(xmp?.get?.('dc:language')),
      },
      outline,
      pageTexts,
      lines,
      firstPageWords,
      async render(pageNumber, width) {
        const page = await pdf.getPage(pageNumber);
        const base = page.getViewport({ scale: 1 });
        const vp = page.getViewport({ scale: width / base.width });
        const canvas = createCanvas(Math.ceil(vp.width), Math.ceil(vp.height));
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await withTimeout(page.render({ canvasContext: ctx as never, viewport: vp, canvas: canvas as never }).promise, 40_000, () => void task.destroy());
        page.cleanup();
        return { png: await canvas.encode('png'), width: canvas.width, height: canvas.height };
      },
      destroy,
    };
  } catch (err) {
    await destroy();
    throw classify(err);
  }
}
