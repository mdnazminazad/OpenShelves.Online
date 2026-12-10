import { and, asc, eq, inArray, lt, sql } from 'drizzle-orm';
import { config } from '../config.js';
import { db, schema } from '../db/client.js';
import { storage } from '../storage/index.js';
import { aiDescription } from './aiDescription.js';
import { coverFontSupports, generateCover, looksLikeCover } from './coverGen.js';
import { FAILURE_MESSAGES, PdfError, type DocumentResult } from './documentResult.js';
import { logError } from './errorLog.js';
import { saveImage } from './mediaSave.js';
import { analyze, excerptsFor, ruleDescription } from './pdfAnalyze.js';
import { readPdf } from './pdfRead.js';

const { bookDocuments: docs, books, categories, authors } = schema;

export interface QueueLog {
  info: (obj: unknown, msg?: string) => void;
  warn: (obj: unknown, msg?: string) => void;
  error: (obj: unknown, msg?: string) => void;
}

type Stage = 'extracting' | 'analyzing' | 'generating_cover';
const setStage = (id: string, status: Stage) => db.update(docs).set({ status }).where(eq(docs.id, id));

/**
 * Reads one uploaded PDF end to end: text and metadata, analysis, cover. Progress is written to the
 * row after each stage so the admin sees it, and a failure is stored as a message the admin can act on.
 */
export async function processDocument(id: string, log: QueueLog) {
  const [doc] = await db.select().from(docs).where(eq(docs.id, id)).limit(1);
  if (!doc) return;
  let reader: Awaited<ReturnType<typeof readPdf>> | null = null;
  try {
    if (!doc.storageKey) throw new PdfError('corrupt', 'The uploaded file is no longer stored. Upload it again.');
    const data = await storage.get(doc.storageKey);
    if (!data) throw new PdfError('corrupt', 'The uploaded file could not be found in storage. Upload it again.');

    await setStage(id, 'extracting');
    reader = await readPdf(data);
    const sample = reader.pageTexts.slice(0, 20);
    const avg = sample.reduce((n, t) => n + t.length, 0) / Math.max(1, sample.length);
    if (avg < 40) throw new PdfError('no_text');
    // the text is kept privately, for internal search and re-analysis; it is never served
    const textKey = `texts/${id}.txt`;
    await storage.put(textKey, Buffer.from(reader.pageTexts.join('\n\n'), 'utf8').subarray(0, 2_000_000), 'text/plain');

    await setStage(id, 'analyzing');
    const [cats, auths] = await Promise.all([
      db.select({ id: categories.id, name: categories.name, slug: categories.slug }).from(categories),
      db.select({ id: authors.id, name: authors.name }).from(authors),
    ]);
    const { chapters, ...result } = analyze(
      { fileName: doc.originalName, pageCount: reader.pageCount, info: reader.info, pageTexts: reader.pageTexts, lines: reader.lines },
      { categories: cats, authors: auths, currentYear: new Date().getFullYear() },
    );

    if (result.isbn) {
      const [taken] = await db.select({ id: books.id, title: books.title }).from(books).where(eq(books.isbn, result.isbn.value)).limit(1);
      if (taken) {
        result.isbnTakenBy = taken;
        result.warnings.push(`A book with this ISBN already exists: “${taken.title}”.`);
      }
    }

    const title = result.title?.value ?? doc.originalName.replace(/\.pdf$/i, '');
    const authorNames = result.authors?.value.map((a) => a.name) ?? [];
    const ai = await aiDescription({ title, authors: authorNames, category: result.category?.value.name, language: result.language?.value, excerpts: excerptsFor(reader.pageTexts) });
    if (ai) {
      result.description = { value: ai, source: 'written by an AI model from short excerpts of the text', confidence: 'medium', method: 'ai', note: 'Check the facts before publishing.' };
    } else {
      result.description = {
        value: ruleDescription({ title, authors: authorNames, category: result.category?.value.name, pages: reader.pageCount, year: result.publishedYear?.value, language: result.language?.value, themes: result.themes ?? [], chapters }),
        source: 'the details found in the document',
        confidence: 'low',
        method: 'rules',
        note: config.ANTHROPIC_API_KEY ? 'The AI description could not be produced, so this short summary was used instead.' : 'A short summary built from the details found. Set ANTHROPIC_API_KEY for a fuller, written description.',
      };
      result.lowConfidence.push('description');
    }

    await setStage(id, 'generating_cover');
    let coverMediaId: string | null = null;
    try {
      const page = await reader.render(1, 1000);
      const verdict = await looksLikeCover(page.png, page.width, page.height, reader.firstPageWords);
      if (verdict.ok) {
        coverMediaId = (await saveImage(page.png, { alt: `Cover of ${title}`, originalName: `${doc.originalName}-cover`, userId: doc.createdBy })).id;
        result.cover = { source: 'pdf', reason: `Page one was used as the cover: ${verdict.reason}.` };
      } else if (coverFontSupports(title) && authorNames.every(coverFontSupports)) {
        const png = await generateCover({ title, authors: authorNames, category: result.category?.value.name, themes: result.themes });
        coverMediaId = (await saveImage(png, { alt: `Generated cover for ${title}`, originalName: `${title}-cover`, userId: doc.createdBy })).id;
        result.cover = { source: 'generated', reason: `An original cover was generated because ${verdict.reason}.` };
      } else {
        result.warnings.push('No cover was made: the title uses characters the cover font cannot draw. Upload a cover image.');
      }
    } catch (err) {
      log.warn({ err, id }, 'cover step failed');
      result.warnings.push('The cover could not be made automatically. Upload a cover image.');
    }
    if (!coverMediaId) result.missing.push('cover');

    await db
      .update(docs)
      .set({ status: 'ready', result: result as DocumentResult, pageCount: reader.pageCount, textKey, coverMediaId, error: null, finishedAt: new Date() })
      .where(eq(docs.id, id));
  } catch (err) {
    const message = err instanceof PdfError ? err.message : 'Something went wrong while reading this file. Try again; if it keeps failing, add the book by hand.';
    if (!(err instanceof PdfError)) {
      log.error({ err, id }, 'document processing failed');
      void logError(err, { statusCode: 500 });
    }
    await db.update(docs).set({ status: 'failed', error: message.slice(0, 500), finishedAt: new Date() }).where(eq(docs.id, id));
  } finally {
    await reader?.destroy();
  }
}

/** takes the oldest queued document, if any; the status check makes sure two workers never take the same one */
export async function claimNext(): Promise<string | null> {
  const [next] = await db.select({ id: docs.id }).from(docs).where(eq(docs.status, 'queued')).orderBy(asc(docs.createdAt)).limit(1);
  if (!next) return null;
  const [res] = await db.update(docs).set({ status: 'extracting', startedAt: new Date(), attempts: sql`${docs.attempts} + 1` }).where(and(eq(docs.id, next.id), eq(docs.status, 'queued')));
  return res.affectedRows === 1 ? next.id : null;
}

/** documents left mid-way by a crash or restart go back in the queue (or fail after three tries) */
export async function recoverStuck() {
  const cutoff = new Date(Date.now() - 10 * 60_000);
  const stuck = and(inArray(docs.status, ['extracting', 'analyzing', 'generating_cover']), lt(docs.startedAt, cutoff));
  await db.update(docs).set({ status: 'failed', error: FAILURE_MESSAGES.timeout }).where(and(stuck, sql`${docs.attempts} >= 3`));
  await db.update(docs).set({ status: 'queued' }).where(and(stuck, sql`${docs.attempts} < 3`));
}

/** processes one queued document and waits for it; used by tests and available for scripts */
export async function processQueueOnce(log: QueueLog) {
  const id = await claimNext();
  if (!id) return false;
  await processDocument(id, log);
  return true;
}

/** Background worker: up to DOC_WORKERS documents at a time. Returns a function that stops it. */
export function startDocumentWorker(log: QueueLog) {
  if (config.DOC_WORKERS === 0) return () => undefined;
  let running = 0;
  let stopped = false;
  const tick = async () => {
    while (!stopped && running < config.DOC_WORKERS) {
      const id = await claimNext().catch(() => null);
      if (!id) return;
      running++;
      void processDocument(id, log)
        .catch((err) => log.error({ err, id }, 'worker error'))
        .finally(() => {
          running--;
        });
    }
  };
  void recoverStuck().catch(() => undefined);
  const poll = setInterval(() => void tick().catch(() => undefined), 2000);
  const recover = setInterval(() => void recoverStuck().catch(() => undefined), 60_000);
  poll.unref();
  recover.unref();
  return () => {
    stopped = true;
    clearInterval(poll);
    clearInterval(recover);
  };
}
