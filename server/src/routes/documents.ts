import { createHash, randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { and, asc, desc, eq, inArray, isNotNull, isNull, ne, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { config } from '../config.js';
import { db, schema } from '../db/client.js';
import { audit } from '../lib/audit.js';
import { mediaUrl } from '../lib/books.js';
import { HttpError, idSchema, pageSchema, parse } from '../lib/http.js';
import { removeMediaIfUnused } from '../lib/mediaSave.js';
import { scanUpload } from '../lib/scan.js';
import { requirePermission } from '../plugins/auth.js';
import { storage } from '../storage/index.js';

const { bookDocuments: docs, books } = schema;

const BUCKETS = {
  processing: inArray(docs.status, ['queued', 'extracting', 'analyzing', 'generating_cover']),
  needs_review: and(eq(docs.status, 'ready'), isNull(docs.reviewedAt)),
  failed: eq(docs.status, 'failed'),
  created: isNotNull(docs.reviewedAt),
} as const;

const idParam = z.object({ id: idSchema });
const listQuery = pageSchema.extend({ bucket: z.enum(['all', 'processing', 'needs_review', 'failed', 'created']).default('all'), pageSize: z.coerce.number().int().min(1).max(100).default(30) });

type Row = typeof docs.$inferSelect;

async function toDto(rows: Row[]) {
  if (rows.length === 0) return [];
  const bookIds = rows.map((r) => r.bookId).filter((x): x is string => Boolean(x));
  const titles = bookIds.length ? await db.select({ id: books.id, title: books.title, status: books.status, deletedAt: books.deletedAt }).from(books).where(inArray(books.id, bookIds)) : [];
  // the same file uploaded before: an earlier document with the same hash
  const shas = [...new Set(rows.map((r) => r.sha256))];
  const same = await db.select({ id: docs.id, sha: docs.sha256, bookId: docs.bookId, name: docs.originalName, createdAt: docs.createdAt }).from(docs).where(inArray(docs.sha256, shas));
  return rows.map((r) => {
    const earlier = same.filter((s) => s.sha === r.sha256 && s.id !== r.id && s.createdAt < r.createdAt).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())[0];
    const book = titles.find((t) => t.id === r.bookId);
    return {
      id: r.id,
      status: r.status,
      originalName: r.originalName,
      bytes: r.bytes,
      pageCount: r.pageCount,
      error: r.error,
      result: r.result,
      coverUrl: mediaUrl(r.coverMediaId, 'thumb'),
      coverMediaId: r.coverMediaId,
      bookId: book ? r.bookId : null,
      bookTitle: book?.title ?? null,
      bookStatus: book?.status ?? null,
      reviewedAt: r.reviewedAt,
      hasSource: Boolean(r.storageKey),
      createdAt: r.createdAt,
      finishedAt: r.finishedAt,
      duplicateOf: earlier ? { id: earlier.id, bookId: earlier.bookId, name: earlier.name } : null,
    };
  });
}

/** Uploaded book documents: upload, progress, retry, delete. Super Admin and Librarian only (those who can create books). */
export async function documentRoutes(app: FastifyInstance) {
  const guard = requirePermission('books:create');

  app.get('/', { preHandler: guard }, async (req) => {
    const q = parse(listQuery, req.query);
    const where: SQL | undefined = q.bucket === 'all' ? undefined : BUCKETS[q.bucket];
    const [{ total = 0 } = {}] = await db.select({ total: sql<number>`count(*)`.mapWith(Number) }).from(docs).where(where);
    const rows = await db.select().from(docs).where(where).orderBy(desc(docs.createdAt), asc(docs.id)).limit(q.pageSize).offset((q.page - 1) * q.pageSize);
    const counts: Record<string, number> = {};
    for (const [k, cond] of Object.entries(BUCKETS)) {
      const [c] = await db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(docs).where(cond);
      counts[k] = c?.n ?? 0;
    }
    return { items: await toDto(rows), total, page: q.page, pageSize: q.pageSize, counts, limits: { maxMb: config.PDF_MAX_MB, maxPages: config.PDF_MAX_PAGES, maxFiles: 20 } };
  });

  app.get('/:id', { preHandler: guard }, async (req, reply) => {
    const { id } = parse(idParam, req.params);
    const [row] = await db.select().from(docs).where(eq(docs.id, id)).limit(1);
    if (!row) return reply.code(404).send({ error: 'not_found', message: 'Document not found.' });
    return (await toDto([row]))[0];
  });

  app.post('/', { preHandler: guard, bodyLimit: config.maxPdfBytes + 1024 * 1024, config: { rateLimit: { max: 200, timeWindow: '1 hour' } } }, async (req, reply) => {
    if (!req.isMultipart()) throw new HttpError(415, 'unsupported_media_type', 'Send the PDF as multipart/form-data.');
    const file = await req.file({ limits: { fileSize: config.maxPdfBytes, files: 1 } });
    if (!file) throw new HttpError(400, 'invalid_input', 'Choose a PDF to upload.', { file: 'Required.' });
    const buffer = await file.toBuffer();
    if (file.file.truncated) throw new HttpError(413, 'too_large', `This PDF is larger than ${config.PDF_MAX_MB} MB.`, { file: 'Too large.' });
    // a PDF starts with %PDF- (a few bytes of junk before it are allowed by the format)
    if (!buffer.subarray(0, 1024).includes('%PDF-')) throw new HttpError(400, 'invalid_file', 'That file is not a PDF.', { file: 'Not a PDF.' });
    await scanUpload(buffer, req.log);

    const sha256 = createHash('sha256').update(buffer).digest('hex');
    const earlier = await db.select({ id: docs.id, bookId: docs.bookId, name: docs.originalName }).from(docs).where(eq(docs.sha256, sha256)).orderBy(asc(docs.createdAt)).limit(1);
    const id = randomUUID();
    const storageKey = `pdfs/${id}.pdf`;
    await storage.put(storageKey, buffer, 'application/pdf'); // private: only ever served to signed-in staff
    await db.insert(docs).values({
      id,
      originalName: file.filename.replace(/[^\w.\- ()]+/g, '_').slice(0, 200) || 'book.pdf',
      bytes: buffer.length,
      sha256,
      storageKey,
      createdBy: req.admin!.id,
    });
    await audit(req, { action: 'document_uploaded', summary: `Uploaded “${file.filename.slice(0, 80)}” for auto-fill`, entityType: 'document', entityId: id });
    const [row] = await db.select().from(docs).where(eq(docs.id, id)).limit(1);
    return reply.code(201).send({ document: (await toDto([row!]))[0], duplicate: earlier[0] ?? null });
  });

  /** read it again from scratch: after a failure, or when the result was poor */
  app.post('/:id/retry', { preHandler: guard }, async (req, reply) => {
    const { id } = parse(idParam, req.params);
    const [row] = await db.select().from(docs).where(eq(docs.id, id)).limit(1);
    if (!row) return reply.code(404).send({ error: 'not_found', message: 'Document not found.' });
    if (!row.storageKey) throw new HttpError(409, 'source_deleted', 'The source file was deleted, so it cannot be read again. Upload it again.');
    if (['queued', 'extracting', 'analyzing', 'generating_cover'].includes(row.status)) throw new HttpError(409, 'busy', 'This document is already being processed.');
    if (row.coverMediaId && !row.bookId) await removeMediaIfUnused(row.coverMediaId); // the old generated cover
    await db.update(docs).set({ status: 'queued', error: null, result: null, coverMediaId: null, attempts: 0, startedAt: null, finishedAt: null }).where(eq(docs.id, id));
    await audit(req, { action: 'document_retried', summary: `Re-processing “${row.originalName}”`, entityType: 'document', entityId: id });
    return { ok: true };
  });

  /** `mode=file` removes only the stored PDF and text (the record and any book stay); the default removes the whole entry */
  app.delete('/:id', { preHandler: guard }, async (req, reply) => {
    const { id } = parse(idParam, req.params);
    const { mode } = parse(z.object({ mode: z.enum(['all', 'file']).default('all') }), req.query);
    const [row] = await db.select().from(docs).where(eq(docs.id, id)).limit(1);
    if (!row) return reply.code(404).send({ error: 'not_found', message: 'Document not found.' });
    if (['extracting', 'analyzing', 'generating_cover'].includes(row.status)) throw new HttpError(409, 'busy', 'This document is being processed right now. Try again in a moment.');
    const files = [row.storageKey, row.textKey].filter((k): k is string => Boolean(k));
    await Promise.all(files.map((k) => storage.remove(k))).catch((err) => req.log.error({ err }, 'document file cleanup failed'));
    if (mode === 'file') {
      await db.update(docs).set({ storageKey: null, textKey: null, sourceDeletedAt: new Date() }).where(eq(docs.id, id));
      await audit(req, { action: 'document_file_deleted', summary: `Deleted the source file of “${row.originalName}”`, entityType: 'document', entityId: id });
      return { ok: true };
    }
    await db.delete(docs).where(eq(docs.id, id));
    if (row.coverMediaId) await removeMediaIfUnused(row.coverMediaId); // a cover a book uses is kept
    await audit(req, { action: 'document_deleted', summary: `Removed “${row.originalName}” from the uploads`, entityType: 'document', entityId: id });
    return { ok: true };
  });

  /** the original PDF, for staff only */
  app.get('/:id/file', { preHandler: guard }, async (req, reply) => {
    const { id } = parse(idParam, req.params);
    const [row] = await db.select().from(docs).where(and(eq(docs.id, id), ne(docs.originalName, ''))).limit(1);
    const body = row?.storageKey ? await storage.get(row.storageKey) : null;
    if (!row || !body) return reply.code(404).send({ error: 'not_found', message: 'The source file is not available.' });
    return reply
      .header('Content-Type', 'application/pdf')
      .header('Content-Disposition', `attachment; filename="${row.originalName.replace(/[^\w.\- ]+/g, '_')}"`)
      .header('X-Content-Type-Options', 'nosniff')
      .header('Cache-Control', 'private, no-store')
      .send(body);
  });
}
