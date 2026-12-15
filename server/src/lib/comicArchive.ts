import path from 'node:path';
import { unzipSync } from 'fflate';
import { createExtractorFromData } from 'node-unrar-js';

export type ComicFormat = 'pdf' | 'cbz' | 'cbr' | 'zip';
export type Container = 'pdf' | 'zip' | 'rar';

export class ComicError extends Error {
  constructor(
    public code: 'unsupported' | 'corrupt' | 'password' | 'empty' | 'too_many_pages' | 'too_large' | 'unsafe',
    message: string,
  ) {
    super(message);
  }
}

/** what a reader of the file sees: one message per problem, written for the person who uploaded it */
export const COMIC_FAILURES = {
  unsupported: 'That file type is not supported. Upload a PDF, CBZ, CBR or a ZIP of page images.',
  corrupt: 'The file is damaged or cannot be opened. Try exporting or downloading it again.',
  password: 'The file is password-protected. Remove the password and upload it again.',
  empty: 'No page images were found in the file. A ZIP must contain the pages as JPG, PNG, WebP or AVIF files.',
  too_many_pages: 'The comic has more pages than this site allows.',
  too_large: 'The file, or something inside it, is larger than this site allows.',
  unsafe: 'The archive looks unsafe (an unusually high compression ratio) and was refused.',
} as const;

/** the real type of a file, from its first bytes: never trust the name */
export function sniffContainer(buf: Buffer): Container | null {
  if (buf.subarray(0, 1024).includes('%PDF-')) return 'pdf';
  if (buf.length > 4 && buf[0] === 0x50 && buf[1] === 0x4b && (buf[2] === 0x03 || buf[2] === 0x05) && (buf[3] === 0x04 || buf[3] === 0x06)) return 'zip';
  if (buf.length > 7 && buf.subarray(0, 6).equals(Buffer.from([0x52, 0x61, 0x72, 0x21, 0x1a, 0x07]))) return 'rar';
  return null;
}

export const ALLOWED_EXTENSIONS = ['.pdf', '.cbz', '.cbr', '.zip'] as const;

/** decides the stored format from the name and the real content; null if the pair makes no sense */
export function formatOf(fileName: string, container: Container | null): ComicFormat | null {
  const ext = path.extname(fileName).toLowerCase();
  if (!container || !(ALLOWED_EXTENSIONS as readonly string[]).includes(ext)) return null;
  if (container === 'pdf') return ext === '.pdf' ? 'pdf' : null;
  if (ext === '.pdf') return null;
  if (container === 'rar') return 'cbr'; // a .cbz/.zip that is really a RAR is still read as one
  return ext === '.cbz' ? 'cbz' : ext === '.cbr' ? 'cbz' : 'zip'; // many ".cbr" files are really ZIPs
}

export interface ArchiveEntry {
  name: string;
  size: number;
}

export interface Archive {
  entries: ArchiveEntry[];
  read(name: string): Promise<Buffer>;
}

const MAX_ENTRIES = 6000;
const MAX_ENTRY_BYTES = 100 * 1024 * 1024;
const MAX_TOTAL_BYTES = 4 * 1024 * 1024 * 1024;
const MAX_IMAGE_RATIO = 250; // images do not compress this well; a bomb does

const asU8 = (b: Buffer) => new Uint8Array(b.buffer, b.byteOffset, b.length);

/** an entry name we will look at: no folders, no macOS resource forks, no hidden files */
export const usableName = (name: string) => {
  const n = name.replace(/\\/g, '/');
  const base = path.posix.basename(n);
  return Boolean(base) && !n.endsWith('/') && !n.startsWith('__MACOSX/') && !n.includes('/__MACOSX/') && !base.startsWith('.') && base.toLowerCase() !== 'thumbs.db' && base.toLowerCase() !== 'desktop.ini';
};

export const IMAGE_RE = /\.(jpe?g|png|webp|gif|avif)$/i;

function zipArchive(data: Buffer): Archive {
  const u8 = asU8(data);
  const entries: ArchiveEntry[] = [];
  let total = 0;
  // a real ZIP ends with an "end of central directory" record; without one the file is cut off or not a ZIP at all
  if (!data.subarray(Math.max(0, data.length - 65_557)).includes(Buffer.from([0x50, 0x4b, 0x05, 0x06]))) throw new ComicError('corrupt', COMIC_FAILURES.corrupt);
  try {
    unzipSync(u8, {
      filter(file) {
        entries.push({ name: file.name, size: file.originalSize });
        if (entries.length > MAX_ENTRIES) throw new ComicError('too_large', COMIC_FAILURES.too_large);
        if (usableName(file.name)) {
          total += file.originalSize;
          if (IMAGE_RE.test(file.name)) {
            if (file.originalSize > MAX_ENTRY_BYTES) throw new ComicError('too_large', COMIC_FAILURES.too_large);
            if (file.size > 0 && file.originalSize > 1024 * 1024 && file.originalSize / file.size > MAX_IMAGE_RATIO) throw new ComicError('unsafe', COMIC_FAILURES.unsafe);
          }
          if (total > MAX_TOTAL_BYTES) throw new ComicError('too_large', COMIC_FAILURES.too_large);
        }
        return false;
      },
    });
  } catch (err) {
    if (err instanceof ComicError) throw err;
    throw new ComicError('corrupt', COMIC_FAILURES.corrupt);
  }
  return {
    entries,
    async read(name) {
      try {
        const out = unzipSync(u8, { filter: (f) => f.name === name });
        const file = out[name];
        if (!file) throw new Error('missing');
        return Buffer.from(file.buffer as ArrayBuffer, file.byteOffset, file.length);
      } catch {
        throw new ComicError('corrupt', COMIC_FAILURES.corrupt);
      }
    },
  };
}

async function rarArchive(data: Buffer): Promise<Archive> {
  let extractor: Awaited<ReturnType<typeof createExtractorFromData>>;
  const entries: ArchiveEntry[] = [];
  try {
    extractor = await createExtractorFromData({ data: data.buffer.slice(data.byteOffset, data.byteOffset + data.length) as ArrayBuffer });
    const { fileHeaders } = extractor.getFileList();
    let total = 0;
    for (const h of fileHeaders) {
      if (h.flags.directory) continue;
      if (h.flags.encrypted) throw new ComicError('password', COMIC_FAILURES.password);
      entries.push({ name: h.name, size: h.unpSize });
      total += h.unpSize;
      if (entries.length > MAX_ENTRIES || total > MAX_TOTAL_BYTES || (IMAGE_RE.test(h.name) && h.unpSize > MAX_ENTRY_BYTES)) throw new ComicError('too_large', COMIC_FAILURES.too_large);
    }
    // the reader accepts a damaged RAR and simply lists nothing; a real comic has files
    if (entries.length === 0) throw new ComicError('corrupt', COMIC_FAILURES.corrupt);
  } catch (err) {
    if (err instanceof ComicError) throw err;
    const msg = String((err as Error)?.message ?? '').toLowerCase();
    throw new ComicError(msg.includes('password') ? 'password' : 'corrupt', msg.includes('password') ? COMIC_FAILURES.password : COMIC_FAILURES.corrupt);
  }
  return {
    entries,
    async read(name) {
      try {
        const { files } = extractor.extract({ files: [name] });
        const file = [...files][0];
        const d = file?.extraction;
        if (!d) throw new Error('missing');
        return Buffer.from(d.buffer as ArrayBuffer, d.byteOffset, d.length);
      } catch {
        throw new ComicError('corrupt', COMIC_FAILURES.corrupt);
      }
    },
  };
}

export async function openArchive(data: Buffer, container: 'zip' | 'rar'): Promise<Archive> {
  return container === 'zip' ? zipArchive(data) : rarArchive(data);
}

const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
/** page2 before page10, and 1.jpg before 01a.jpg: the order a person expects */
export const naturalCompare = (a: string, b: string) => collator.compare(a, b) || (a < b ? -1 : a > b ? 1 : 0);

const COVER_NAMES = new Set(['cover', 'front', 'frontcover', 'front-cover', 'front_cover', 'folder']);

export interface Selected {
  /** the pages, in reading order */
  pages: ArchiveEntry[];
  /** a file called cover.* (not counted as a page when the comic has other pages) */
  cover: ArchiveEntry | null;
  comicInfo: ArchiveEntry | null;
}

export function selectPages(entries: ArchiveEntry[]): Selected {
  const usable = entries.filter((e) => usableName(e.name) && e.size > 0);
  const comicInfo = usable.find((e) => path.posix.basename(e.name.replace(/\\/g, '/')).toLowerCase() === 'comicinfo.xml') ?? null;
  const images = usable.filter((e) => IMAGE_RE.test(e.name)).sort((a, b) => naturalCompare(a.name.replace(/\\/g, '/'), b.name.replace(/\\/g, '/')));
  const coverIdx = images.findIndex((e) => COVER_NAMES.has(path.posix.basename(e.name.replace(/\\/g, '/')).replace(/\.[^.]+$/, '').toLowerCase()));
  let cover: ArchiveEntry | null = null;
  let pages = images;
  if (coverIdx >= 0 && images.length > 2) {
    cover = images[coverIdx]!;
    pages = images.filter((_, i) => i !== coverIdx);
  }
  return { pages, cover, comicInfo };
}
