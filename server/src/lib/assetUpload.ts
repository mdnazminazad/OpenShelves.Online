import { randomUUID } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { config } from '../config.js';
import { db, schema } from '../db/client.js';
import { audit } from './audit.js';
import { mediaUrl } from './books.js';
import { HttpError } from './http.js';
import { ImageError, processImage } from './images.js';
import { scanUpload } from './scan.js';
import { storage } from '../storage/index.js';

/** Upload an image (PNG, JPEG, WebP, AVIF or a plain SVG) used by the homepage: stored like covers, re-encoded to WebP */
export async function uploadAsset(req: FastifyRequest, reply: FastifyReply, alt: string) {
  if (!req.isMultipart()) throw new HttpError(415, 'unsupported_media_type', 'Send the image as multipart/form-data.');
  const file = await req.file({ limits: { fileSize: config.maxUploadBytes, files: 1 } });
  if (!file) throw new HttpError(400, 'invalid_input', 'Choose an image to upload.', { file: 'Required.' });
  const buffer = await file.toBuffer();
  if (file.file.truncated) throw new HttpError(413, 'too_large', `The image is larger than ${config.MAX_UPLOAD_MB} MB.`, { file: 'Too large.' });
  await scanUpload(buffer, req.log);
  let processed;
  try {
    processed = await processImage(buffer, { svg: true });
  } catch (err) {
    if (err instanceof ImageError) throw new HttpError(400, 'invalid_image', err.message, { file: err.message });
    throw err;
  }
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
    originalName: file.filename.replace(/[^\w.\- ]+/g, '_').slice(0, 200),
    altText: alt,
    uploadedBy: req.admin!.id,
  });
  await audit(req, { action: 'media_uploaded', summary: `Uploaded ${alt.toLowerCase()} ${file.filename.slice(0, 80)}`, entityType: 'media', entityId: id });
  return reply.code(201).send({ id, src: `media:${id}`, url: mediaUrl(id), width: processed.width, height: processed.height });
}
