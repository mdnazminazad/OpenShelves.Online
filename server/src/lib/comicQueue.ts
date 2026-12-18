import { randomUUID } from 'node:crypto';
import { and, asc, eq, inArray, lt, sql } from 'drizzle-orm';
import { config } from '../config.js';
import { db, schema } from '../db/client.js';
import { CREDIT_ROLES } from '../db/schema.js';
import { storage } from '../storage/index.js';
import { ComicError, COMIC_FAILURES, openArchive, selectPages, sniffContainer } from './comicArchive.js';
import { buildPage, PageError, pageKeys } from './comicPages.js';
import { fieldMetaOf, fromPdf, mergeExtraction, parseComicInfo, parseCreditsText, parseFilename, type ComicExtraction, type Partial_ } from './comicMeta.js';
import { ocrPages } from './comicOcr.js';
import { findOrCreateSeries, issueSortOf, refreshNeedsReview, setCredits, setTags, uniqueComicSlug } from './comics.js';
import { coverFontSupports, generateCover } from './coverGen.js';
import { logError } from './errorLog.js';
import { removeMediaIfUnused, saveImage } from './mediaSave.js';
import { readPdf, type PdfRead } from './pdfRead.js';
import { PdfError } from './documentResult.js';

const { comicUploads: ups, comics, comicPages, comicCredits } = schema;

export interface QueueLog {
  info: (obj: unknown, msg?: string) => void;
  warn: (obj: unknown, msg?: string) => void;
  error: (obj: unknown, msg?: string) => void;
}

type Stage = 'reading' | 'building_pages' | 'generating_cover';
const setStage = (id: string, status: Stage) => db.update(ups).set({ status }).where(eq(ups.id, id));
const MAX_INFO_BYTES = 1024 * 1024;

/** writes what was read into the comic: a first read fills every field; a re-read only touches fields nobody has confirmed */
export async function applyExtraction(comicId: string, e: ComicExtraction, opts: { reprocess: boolean; pageCount?: number }) {
  const [c] = await db.select().from(comics).where(eq(comics.id, comicId)).limit(1);
  if (!c) return;
  const prev = c.fieldMeta ?? {};
  const mayWrite = (key: string, current: unknown) => !opts.reprocess || key in prev || current === null || current === undefined || current === '';
  const set: Partial<typeof comics.$inferInsert> = {};
  const meta = { ...(opts.reprocess ? prev : {}) } as NonNullable<typeof c.fieldMeta>;
  const fm = fieldMetaOf(e);
  const take = <K extends keyof typeof comics.$inferInsert>(key: string, column: K, value: (typeof comics.$inferInsert)[K] | undefined, current: unknown) => {
    if (value === undefined || !mayWrite(key, current)) return;
    set[column] = value;
    if (fm[key]) meta[key] = fm[key]!;
  };
  take('title', 'title', e.title?.value, c.title);
  take('issueNumber', 'issueNumber', e.issueNumber?.value, c.issueNumber);
  if (e.issueNumber && mayWrite('issueNumber', c.issueNumber)) set.issueSort = issueSortOf(e.issueNumber.value);
  take('volume', 'volume', e.volume?.value, c.volume);
  take('storyArc', 'storyArc', e.storyArc?.value, c.storyArc);
  take('publisher', 'publisher', e.publisher?.value, c.publisher);
  take('publishedYear', 'publishedYear', e.publishedYear?.value, c.publishedYear);
  take('publishedMonth', 'publishedMonth', e.publishedMonth?.value, c.publishedMonth);
  if (!c.categoryId) take('genre', 'genre', e.genre?.value, c.genre); // a category chosen by the admin outranks the file's own genre
  take('ageRating', 'ageRating', e.ageRating?.value, c.ageRating);
  take('synopsis', 'synopsis', e.synopsis?.value, c.synopsis);
  take('characters', 'characters', e.characters?.value, c.characters?.length ? c.characters : null);
  take('readingDirection', 'readingDirection', e.readingDirection?.value, null);
  if (e.language) take('language', 'language', e.language.value, null);
  else if (!opts.reprocess) {
    meta.language = { source: 'assumed', confidence: 'low', note: 'No language was found in the file, so English is assumed. Change it if the comic is in another language.' };
  }
  if (e.series && mayWrite('series', c.seriesId)) {
    set.seriesId = await findOrCreateSeries(e.series.value);
    if (fm.series) meta.series = fm.series;
  }
  if (set.title && c.status === 'draft') set.slug = await uniqueComicSlug(set.title, c.id);
  if (opts.pageCount !== undefined) set.pageCount = opts.pageCount;

  const existing = await db.select({ role: comicCredits.role }).from(comicCredits).where(eq(comicCredits.comicId, comicId));
  for (const role of CREDIT_ROLES) {
    const f = e.credits?.[role];
    if (!f || !mayWrite(role, existing.some((x) => x.role === role) ? 'x' : null)) continue;
    await setCredits(comicId, role, f.value);
    if (fm[role]) meta[role] = fm[role]!;
  }
  if (e.tags && mayWrite('tags', null)) {
    await setTags(comicId, e.tags.value);
    if (fm.tags) meta.tags = fm.tags;
  }
  if (opts.pageCount !== undefined) meta.pageCount = fm.pageCount!;
  set.fieldMeta = meta;
  await db.update(comics).set(set).where(eq(comics.id, comicId));
  await refreshNeedsReview(comicId);
}

async function removePages(comicId: string) {
  const old = await db.select().from(comicPages).where(eq(comicPages.comicId, comicId));
  await Promise.all(old.flatMap((p) => [storage.remove(p.thumbKey), storage.remove(p.stdKey), storage.remove(p.zoomKey)])).catch(() => undefined);
  await db.delete(comicPages).where(eq(comicPages.comicId, comicId));
}

/**
 * Reads one uploaded comic end to end: finds the pages, reads the metadata, builds the page images and a cover, and fills the
 * draft. Progress is written to the row after each stage; a failure is stored as a message the admin can act on.
 */
export async function processComicUpload(id: string, log: QueueLog) {
  const [up] = await db.select().from(ups).where(eq(ups.id, id)).limit(1);
  if (!up) return;
  const job: 'full' | 'metadata' = (up.result as { _job?: string } | null)?._job === 'metadata' ? 'metadata' : 'full';
  let pdf: PdfRead | null = null;
  try {
    if (!up.storageKey || !up.comicId) throw new ComicError('corrupt', 'The uploaded file is no longer stored. Upload it again.');
    const comicId = up.comicId;
    const data = await storage.get(up.storageKey);
    if (!data) throw new ComicError('corrupt', 'The uploaded file could not be found in storage. Upload it again.');
    const container = sniffContainer(data);
    if (!container) throw new ComicError('unsupported', COMIC_FAILURES.unsupported);

    await setStage(id, 'reading');
    let pageCount: number;
    let getPage: (i: number) => Promise<Buffer>;
    const parts: { info?: Partial_; pdf?: Partial_; ocr?: Partial_; name: Partial_ } = { name: parseFilename(up.originalName) };
    const sources: string[] = [];
    let archiveCover: Buffer | null = null;
    let frontCoverIndex: number | undefined;
    const warnings: string[] = [];

    if (container === 'pdf') {
      try {
        pdf = await readPdf(data);
      } catch (err) {
        throw err instanceof PdfError ? new ComicError(err.failure === 'password' ? 'password' : 'corrupt', err.message) : err;
      }
      pageCount = pdf.pageCount;
      if (pageCount > config.COMIC_MAX_PAGES) throw new ComicError('too_many_pages', `The comic has ${pageCount} pages; this site allows ${config.COMIC_MAX_PAGES}.`);
      const reader = pdf;
      getPage = async (i) => (await reader.render(i + 1, 1800)).png;
      parts.pdf = fromPdf(pdf.info, pdf.outline);
      sources.push('the PDF’s properties and bookmarks');
    } else {
      const archive = await openArchive(data, container);
      const sel = selectPages(archive.entries);
      if (sel.pages.length === 0) throw new ComicError('empty', COMIC_FAILURES.empty);
      if (sel.pages.length > config.COMIC_MAX_PAGES) throw new ComicError('too_many_pages', `The comic has ${sel.pages.length} pages; this site allows ${config.COMIC_MAX_PAGES}.`);
      pageCount = sel.pages.length;
      getPage = (i) => archive.read(sel.pages[i]!.name);
      if (sel.comicInfo && sel.comicInfo.size <= MAX_INFO_BYTES) {
        parts.info = parseComicInfo((await archive.read(sel.comicInfo.name)).toString('utf8'));
        frontCoverIndex = parts.info.frontCoverIndex;
        sources.push('ComicInfo.xml');
      }
      if (sel.cover) archiveCover = await archive.read(sel.cover.name);
    }
    sources.push('the file name');

    // no metadata file: read the cover and the first interior pages (where the credits and indicia usually are)
    if (config.COMIC_OCR && !parts.info) {
      try {
        const imgs: Buffer[] = [];
        for (let i = 0; i < Math.min(4, pageCount); i++) imgs.push(await getPage(i));
        const texts = await ocrPages(imgs);
        if (texts.length) {
          parts.ocr = parseCreditsText(texts.join('\n'));
          sources.push('text read from the cover and first pages (OCR)');
        }
      } catch (err) {
        log.warn({ err, id }, 'OCR failed');
        warnings.push('The cover and credits could not be read automatically (OCR failed).');
      }
    }

    const extraction = mergeExtraction([parts.info, parts.pdf, parts.ocr, parts.name].filter((p): p is Partial_ => Boolean(p)), { pageCount, sources, fileName: up.originalName });
    extraction.warnings.push(...warnings);

    if (job === 'full') {
      await setStage(id, 'building_pages');
      await removePages(comicId);
      await db.update(ups).set({ pagesDone: 0, pageCount }).where(eq(ups.id, id));
      for (let i = 0; i < pageCount; i++) {
        let built;
        try {
          built = await buildPage(await getPage(i));
        } catch (err) {
          if (err instanceof PageError) throw new ComicError('corrupt', `Page ${i + 1} could not be read as an image. ${err.message}`);
          throw err;
        }
        const pageId = randomUUID();
        const keys = pageKeys(comicId, pageId);
        await Promise.all([storage.put(keys.thumbKey, built.thumb, 'image/webp'), storage.put(keys.stdKey, built.std, 'image/webp'), storage.put(keys.zoomKey, built.zoom, 'image/webp')]);
        await db.insert(comicPages).values({ id: pageId, comicId, pageNo: i + 1, ...keys, width: built.width, height: built.height, spread: built.spread, bytes: built.std.length, originalName: null });
        if ((i + 1) % 4 === 0 || i + 1 === pageCount) await db.update(ups).set({ pagesDone: i + 1 }).where(eq(ups.id, id));
      }
    }

    await setStage(id, 'generating_cover');
    const [comicNow] = await db.select().from(comics).where(eq(comics.id, comicId)).limit(1);
    if (job === 'full' || !comicNow?.coverMediaId) {
      const title = extraction.title?.value ?? up.originalName;
      let candidate: { buf: Buffer; source: NonNullable<ComicExtraction['cover']>['source']; reason: string } | null = null;
      if (archiveCover) candidate = { buf: archiveCover, source: 'archive_cover', reason: 'The file called cover was used.' };
      else if (frontCoverIndex !== undefined && frontCoverIndex >= 0 && frontCoverIndex < pageCount) candidate = { buf: await getPage(frontCoverIndex), source: 'comicinfo_front', reason: 'ComicInfo.xml names this page as the front cover.' };
      else candidate = { buf: await getPage(0), source: 'first_page', reason: 'The first page was used as the cover.' };
      let mediaId: string | null = null;
      try {
        mediaId = (await saveImage(candidate.buf, { alt: `Cover of ${title}`, originalName: `${up.originalName}-cover`, userId: up.createdBy })).id;
        extraction.cover = { source: candidate.source, reason: candidate.reason };
      } catch (err) {
        log.warn({ err, id }, 'cover image unusable, generating one');
        const writers = extraction.credits?.writer?.value ?? [];
        if (coverFontSupports(title) && writers.every(coverFontSupports)) {
          const png = await generateCover({ title, authors: writers, category: extraction.genre?.value });
          mediaId = (await saveImage(png, { alt: `Generated cover for ${title}`, originalName: `${title}-cover`, userId: up.createdBy })).id;
          extraction.cover = { source: 'generated', reason: 'No usable cover image was found, so an original cover was generated.' };
        } else extraction.warnings.push('No cover was made: the title uses characters the cover font cannot draw. Upload a cover image.');
      }
      if (mediaId) {
        const oldCover = comicNow?.coverMediaId;
        await db.update(comics).set({ coverMediaId: mediaId }).where(eq(comics.id, comicId));
        if (oldCover) await removeMediaIfUnused(oldCover);
      }
    }

    await applyExtraction(comicId, extraction, { reprocess: job === 'metadata' || Boolean(comicNow?.fieldMeta), pageCount: job === 'full' ? pageCount : undefined });
    await db.update(ups).set({ status: 'ready', result: extraction, pageCount, error: null, finishedAt: new Date() }).where(eq(ups.id, id));
  } catch (err) {
    const known = err instanceof ComicError;
    const message = known ? err.message : 'Something went wrong while reading this file. Try again; if it keeps failing, export it again or upload the pages as a ZIP.';
    if (!known) {
      log.error({ err, id }, 'comic processing failed');
      void logError(err, { statusCode: 500 });
    }
    if (job === 'full' && up.comicId) await removePages(up.comicId).catch(() => undefined);
    await db.update(ups).set({ status: 'failed', error: message.slice(0, 500), finishedAt: new Date() }).where(eq(ups.id, id));
  } finally {
    await pdf?.destroy();
  }
}

/** takes the oldest queued upload, if any; the status check makes sure two workers never take the same one */
export async function claimNextComic(): Promise<string | null> {
  const [next] = await db.select({ id: ups.id }).from(ups).where(eq(ups.status, 'queued')).orderBy(asc(ups.createdAt)).limit(1);
  if (!next) return null;
  const [res] = await db.update(ups).set({ status: 'reading', startedAt: new Date(), attempts: sql`${ups.attempts} + 1` }).where(and(eq(ups.id, next.id), eq(ups.status, 'queued')));
  return res.affectedRows === 1 ? next.id : null;
}

/** uploads left mid-way by a crash or restart go back in the queue (or fail after three tries) */
export async function recoverStuckComics() {
  const cutoff = new Date(Date.now() - 20 * 60_000);
  const stuck = and(inArray(ups.status, ['reading', 'building_pages', 'generating_cover']), lt(ups.startedAt, cutoff));
  await db.update(ups).set({ status: 'failed', error: 'Reading this file took too long and was stopped. Try again, or upload fewer or smaller pages.' }).where(and(stuck, sql`${ups.attempts} >= 3`));
  await db.update(ups).set({ status: 'queued' }).where(and(stuck, sql`${ups.attempts} < 3`));
}

/** processes one queued upload and waits for it; used by tests and scripts */
export async function processComicQueueOnce(log: QueueLog) {
  const id = await claimNextComic();
  if (!id) return false;
  await processComicUpload(id, log);
  return true;
}

/** Background worker: up to COMIC_WORKERS uploads at a time. Returns a function that stops it. */
export function startComicWorker(log: QueueLog) {
  if (config.COMIC_WORKERS === 0) return () => undefined;
  let running = 0;
  let stopped = false;
  const tick = async () => {
    while (!stopped && running < config.COMIC_WORKERS) {
      const id = await claimNextComic().catch(() => null);
      if (!id) return;
      running++;
      void processComicUpload(id, log)
        .catch((err) => log.error({ err, id }, 'comic worker error'))
        .finally(() => {
          running--;
        });
    }
  };
  void recoverStuckComics().catch(() => undefined);
  const poll = setInterval(() => void tick().catch(() => undefined), 2000);
  const recover = setInterval(() => void recoverStuckComics().catch(() => undefined), 60_000);
  poll.unref();
  recover.unref();
  return () => {
    stopped = true;
    clearInterval(poll);
    clearInterval(recover);
  };
}
