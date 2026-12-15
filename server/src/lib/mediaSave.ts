import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { db, schema } from '../db/client.js';
import { storage } from '../storage/index.js';
import { processImage } from './images.js';

/** Stores an image (any format the image pipeline accepts) as a media row: re-encoded to WebP, metadata removed */
export async function saveImage(input: Buffer, opts: { alt: string; originalName: string; userId: string | null; svg?: boolean }) {
  const processed = await processImage(input, { svg: opts.svg });
  const id = randomUUID();
  await storage.put(`covers/${id}.webp`, processed.full, 'image/webp');
  await storage.put(`covers/${id}-thumb.webp`, processed.thumb, 'image/webp');
  await db.insert(schema.media).values({
    id,
    storageKey: `covers/${id}.webp`,
    thumbKey: `covers/${id}-thumb.webp`,
    mime: 'image/webp',
    bytes: processed.full.length,
    width: processed.width,
    height: processed.height,
    originalName: opts.originalName.slice(0, 200),
    altText: opts.alt.slice(0, 255),
    uploadedBy: opts.userId,
  });
  return { id, width: processed.width, height: processed.height };
}

/** Deletes a media row and its files, unless a book still uses it */
export async function removeMediaIfUnused(id: string) {
  const [used] = await db.select({ id: schema.books.id }).from(schema.books).where(eq(schema.books.coverMediaId, id)).limit(1);
  if (used) return false;
  const [usedByComic] = await db.select({ id: schema.comics.id }).from(schema.comics).where(eq(schema.comics.coverMediaId, id)).limit(1);
  if (usedByComic) return false;
  const [m] = await db.select().from(schema.media).where(eq(schema.media.id, id)).limit(1);
  if (!m) return false;
  await db.delete(schema.media).where(eq(schema.media.id, id));
  await Promise.all([storage.remove(m.storageKey), storage.remove(m.thumbKey)]).catch(() => undefined);
  return true;
}
