import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { config } from '../config.js';
import { db, schema } from '../db/client.js';
import { audit } from '../lib/audit.js';
import { HttpError, idSchema, pageSchema, parse } from '../lib/http.js';
import { scanUpload } from '../lib/scan.js';
import { ImageError, processImage } from '../lib/images.js';
import { sha256 } from '../lib/crypto.js';
import { requirePermission } from '../plugins/auth.js';
import { storage } from '../storage/index.js';
import { mediaUrl } from './books.js';

const { media, books } = schema;

const toDto = (m: typeof media.$inferSelect) => ({
  id: m.id,
  url: mediaUrl(m.id),
  thumbUrl: mediaUrl(m.id, 'thumb'),
  width: m.width,
  height: m.height,
  bytes: m.bytes,
  originalName: m.originalName,
  altText: m.altText,
  createdAt: m.createdAt,
});

/** Admin side: upload, list, delete (all behind login, CSRF and permissions) */
export async function mediaAdminRoutes(app: FastifyInstance) {
  app.get('/', { preHandler: requirePermission('books:read') }, async (req) => {
    const q = parse(pageSchema, req.query);
    const [{ total = 0 } = {}] = await db.select({ total: sql<number>`count(*)`.mapWith(Number) }).from(media);
    const rows = await db.select().from(media).orderBy(desc(media.createdAt)).limit(q.pageSize).offset((q.page - 1) * q.pageSize);
    return { items: rows.map(toDto), total, page: q.page, pageSize: q.pageSize };
  });

  app.post('/', { preHandler: requirePermission('media:upload'), bodyLimit: config.maxUploadBytes + 1024 * 1024, config: { rateLimit: { max: 60, timeWindow: '1 hour' } } }, async (req, reply) => {
    if (!req.isMultipart()) throw new HttpError(415, 'unsupported_media_type', 'Send the image as multipart/form-data.');
    const file = await req.file({ limits: { fileSize: config.maxUploadBytes, files: 1 } });
    if (!file) throw new HttpError(400, 'invalid_input', 'Choose an image to upload.', { file: 'Required.' });
    const buffer = await file.toBuffer();
    if (file.file.truncated) throw new HttpError(413, 'too_large', `The image is larger than ${config.MAX_UPLOAD_MB} MB.`, { file: 'Too large.' });

    await scanUpload(buffer, req.log);
    let processed;
    try {
      processed = await processImage(buffer);
    } catch (err) {
      if (err instanceof ImageError) throw new HttpError(400, 'invalid_image', err.message, { file: err.message });
      throw err;
    }
    const id = randomUUID();
    const storageKey = `covers/${id}.webp`;
    const thumbKey = `covers/${id}-thumb.webp`;
    await storage.put(storageKey, processed.full, 'image/webp');
    await storage.put(thumbKey, processed.thumb, 'image/webp');
    const altRaw = (file.fields.altText as { value?: unknown } | undefined)?.value;
    await db.insert(media).values({
      id,
      storageKey,
      thumbKey,
      mime: 'image/webp',
      bytes: processed.full.length,
      width: processed.width,
      height: processed.height,
      originalName: file.filename.replace(/[^\w.\- ]+/g, '_').slice(0, 200),
      altText: typeof altRaw === 'string' ? altRaw.trim().slice(0, 255) || null : null,
      uploadedBy: req.admin!.id,
    });
    await audit(req, { action: 'media_uploaded', summary: `Uploaded image ${file.filename.slice(0, 80)}`, entityType: 'media', entityId: id });
    const [row] = await db.select().from(media).where(eq(media.id, id)).limit(1);
    return reply.code(201).send(toDto(row!));
  });

  app.delete('/:id', { preHandler: requirePermission('media:delete') }, async (req, reply) => {
    const { id } = parse(z.object({ id: idSchema }), req.params);
    const [row] = await db.select().from(media).where(eq(media.id, id)).limit(1);
    if (!row) return reply.code(404).send({ error: 'not_found', message: 'Image not found.' });
    const [use] = await db.select({ id: books.id }).from(books).where(eq(books.coverMediaId, id)).limit(1);
    if (use) throw new HttpError(409, 'in_use', 'This image is the cover of a book. Change that book’s cover first.');
    const [comicUse] = await db.select({ id: schema.comics.id }).from(schema.comics).where(eq(schema.comics.coverMediaId, id)).limit(1);
    if (comicUse) throw new HttpError(409, 'in_use', 'This image is the cover of a comic. Change that comic’s cover first.');
    await db.delete(media).where(eq(media.id, id));
    await Promise.all([storage.remove(row.storageKey), storage.remove(row.thumbKey)]);
    await audit(req, { action: 'media_deleted', summary: `Deleted image ${row.originalName ?? row.id}`, entityType: 'media', entityId: id });
    return { ok: true };
  });
}

/** Public side: serves processed images. The storage bucket itself is never exposed. */
export async function mediaPublicRoutes(app: FastifyInstance) {
  app.get('/:id/:variant', async (req, reply) => {
    const { id, variant } = parse(z.object({ id: idSchema, variant: z.enum(['full', 'thumb']) }), req.params);
    const [row] = await db.select().from(media).where(eq(media.id, id)).limit(1);
    const body = row ? await storage.get(variant === 'thumb' ? row.thumbKey : row.storageKey) : null;
    if (!row || !body) return reply.code(404).send({ error: 'not_found', message: 'Not found.' });
    const etag = `"${sha256(`${id}${variant}`).slice(0, 24)}"`;
    if (req.headers['if-none-match'] === etag) return reply.code(304).send();
    return reply
      .header('Content-Type', 'image/webp')
      .header('Cache-Control', 'public, max-age=31536000, immutable')
      .header('X-Content-Type-Options', 'nosniff')
      .header('Cross-Origin-Resource-Policy', 'cross-origin')
      .header('ETag', etag)
      .send(body);
  });
}
