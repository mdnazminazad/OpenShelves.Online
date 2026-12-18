import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { and, asc, desc, eq, inArray, isNotNull, isNull, like, or, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { config } from '../config.js';
import { db, schema } from '../db/client.js';
import { COMIC_ACCESS, COMIC_STATUSES, CREDIT_ROLES, LICENSE_TYPES, READING_DIRECTIONS, READING_MODES, type CreditRole } from '../db/schema.js';
import { audit } from '../lib/audit.js';
import { ALLOWED_EXTENSIONS, formatOf, sniffContainer } from '../lib/comicArchive.js';
import { parseFilename } from '../lib/comicMeta.js';
import { buildPage, PageError } from '../lib/comicPages.js';
import { findOrCreateSeries, issueSortOf, loadComics, refreshNeedsReview, setCredits, setTags, uniqueComicSlug, type ComicDto } from '../lib/comics.js';
import { HttpError, idSchema, pageSchema, parse } from '../lib/http.js';
import { ImageError } from '../lib/images.js';
import { removeMediaIfUnused, saveImage } from '../lib/mediaSave.js';
import { likeEscape } from '../lib/slug.js';
import { scanUpload } from '../lib/scan.js';
import { requirePermission } from '../plugins/auth.js';
import { can } from '../rbac.js';
import { storage } from '../storage/index.js';
import { notifyIssueLive } from '../lib/waitlist.js';

const { comics, comicUploads: ups, comicPages, comicReads, comicSeries, categories } = schema;

const idParam = z.object({ id: idSchema });
const nullableText = (max: number) => z.string().trim().max(max).nullable().transform((v) => (v ? v : null));
const year = z.number().int().min(1900).max(new Date().getFullYear() + 1).nullable();
const names = z.array(z.string().trim().min(1).max(160)).max(20);

const updateBody = z
  .object({
    title: z.string().trim().min(1, 'A title is required.').max(255),
    seriesName: nullableText(200),
    issueNumber: nullableText(30),
    volume: nullableText(30),
    storyArc: nullableText(200),
    publisher: nullableText(160),
    publishedYear: year,
    publishedMonth: z.number().int().min(1).max(12).nullable(),
    genre: nullableText(100),
    categoryId: idSchema.nullable(),
    language: z.string().trim().min(1).max(40),
    ageRating: nullableText(40),
    synopsis: nullableText(8000),
    characters: z.array(z.string().trim().min(1).max(100)).max(40),
    tags: z.array(z.string().trim().min(1).max(60)).max(20),
    status: z.enum(COMIC_STATUSES),
    featured: z.boolean(),
    readingDirection: z.enum(READING_DIRECTIONS),
    readingMode: z.enum(READING_MODES),
    access: z.enum(COMIC_ACCESS),
    watermark: z.boolean(),
    allowDownload: z.boolean(),
    copyrightHolder: nullableText(200),
    licenseType: z.enum(LICENSE_TYPES).nullable(),
    licenseNotes: nullableText(4000),
    licenseExpires: z.string().trim().nullable().transform((v) => (v ? new Date(v) : null)).refine((d) => d === null || !Number.isNaN(d.getTime()), 'Enter a valid date.'),
    rightsConfirmed: z.boolean(),
    metaTitle: nullableText(120),
    metaDescription: nullableText(320),
    credits: z.object(Object.fromEntries(CREDIT_ROLES.map((r) => [r, names])) as Record<CreditRole, typeof names>).partial(),
    /** the admin has looked at the whole form: everything on it counts as confirmed */
    reviewed: z.boolean(),
  })
  .partial();

/** changing these is a publishing decision (what the public may see, and the rights to show it), not an editing one */
const PUBLISH_FIELDS = ['status', 'access', 'watermark', 'allowDownload', 'copyrightHolder', 'licenseType', 'licenseNotes', 'licenseExpires', 'rightsConfirmed'] as const;

const listQuery = pageSchema.extend({
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(['all', 'draft', 'published', 'archived', 'needs_review', 'trash']).default('all'),
  q: z.string().trim().max(120).optional(),
  series: idSchema.optional(),
  sort: z.enum(['updated', 'created', 'title', 'series']).default('updated'),
});

const extOf = (name: string) => path.extname(name).toLowerCase();
const cleanName = (name: string) => name.replace(/[^\w.\- ()]+/g, '_').slice(0, 200);

/** the latest upload of each comic: where it came from and how reading it went */
async function sourcesOf(ids: string[]) {
  if (ids.length === 0) return new Map<string, typeof ups.$inferSelect>();
  const rows = await db.select().from(ups).where(inArray(ups.comicId, ids)).orderBy(desc(ups.createdAt));
  const map = new Map<string, typeof ups.$inferSelect>();
  for (const r of rows) if (r.comicId && !map.has(r.comicId)) map.set(r.comicId, r);
  return map;
}

const uploadDto = (u: typeof ups.$inferSelect) => ({
  id: u.id,
  comicId: u.comicId,
  status: u.status,
  format: u.format,
  originalName: u.originalName,
  bytes: u.bytes,
  pageCount: u.pageCount,
  pagesDone: u.pagesDone,
  error: u.error,
  hasSource: Boolean(u.storageKey),
  createdAt: u.createdAt,
  finishedAt: u.finishedAt,
});

const rowDto = (d: ComicDto, src?: typeof ups.$inferSelect) => ({
  id: d.comic.id,
  title: d.comic.title,
  slug: d.comic.slug,
  status: d.comic.status,
  access: d.comic.access,
  featured: d.comic.featured,
  series: d.series?.name ?? null,
  issueNumber: d.comic.issueNumber,
  pageCount: d.comic.pageCount,
  coverThumbUrl: d.coverThumbUrl,
  needsReview: d.comic.needsReview ?? [],
  deletedAt: d.comic.deletedAt,
  updatedAt: d.comic.updatedAt,
  createdAt: d.comic.createdAt,
  source: src ? uploadDto(src) : null,
});

async function statsOf(comicId: string, views: number, pageCount: number) {
  const [r] = await db
    .select({ readers: sql<number>`count(*)`.mapWith(Number), completed: sql<number>`coalesce(sum(${comicReads.completed}), 0)`.mapWith(Number), avgMax: sql<number>`coalesce(avg(${comicReads.maxPage}), 0)`.mapWith(Number) })
    .from(comicReads)
    .where(eq(comicReads.comicId, comicId));
  const readers = r?.readers ?? 0;
  return { views, readers, completed: r?.completed ?? 0, completionRate: readers ? (r!.completed / readers) : 0, avgPagesRead: Math.round((r?.avgMax ?? 0) * 10) / 10, pageCount };
}

async function detailOf(id: string) {
  const [d] = await loadComics([id]);
  if (!d) return null;
  const [pages, src] = await Promise.all([db.select().from(comicPages).where(eq(comicPages.comicId, id)).orderBy(asc(comicPages.pageNo)), sourcesOf([id])]);
  const c = d.comic;
  return {
    id: c.id,
    title: c.title,
    slug: c.slug,
    seriesName: d.series?.name ?? null,
    issueNumber: c.issueNumber,
    volume: c.volume,
    storyArc: c.storyArc,
    publisher: c.publisher,
    publishedYear: c.publishedYear,
    publishedMonth: c.publishedMonth,
    genre: c.genre,
    categoryId: c.categoryId,
    tags: d.tags.map((t) => t.name),
    language: c.language,
    ageRating: c.ageRating,
    synopsis: c.synopsis,
    characters: c.characters ?? [],
    pageCount: c.pageCount,
    status: c.status,
    featured: c.featured,
    readingDirection: c.readingDirection,
    readingMode: c.readingMode,
    access: c.access,
    watermark: c.watermark,
    allowDownload: c.allowDownload,
    copyrightHolder: c.copyrightHolder,
    licenseType: c.licenseType,
    licenseNotes: c.licenseNotes,
    licenseExpires: c.licenseExpires,
    rightsConfirmed: c.rightsConfirmed,
    metaTitle: c.metaTitle,
    metaDescription: c.metaDescription,
    credits: Object.fromEntries(CREDIT_ROLES.map((r) => [r, d.credits[r].map((p) => p.name)])) as Record<CreditRole, string[]>,
    coverUrl: d.coverUrl,
    coverThumbUrl: d.coverThumbUrl,
    fieldMeta: c.fieldMeta ?? {},
    needsReview: c.needsReview ?? [],
    deletedAt: c.deletedAt,
    viewCount: c.viewCount,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
    pages: pages.map((p) => ({ id: p.id, pageNo: p.pageNo, width: p.width, height: p.height, spread: p.spread, thumbUrl: `/api/v1/comics/${c.slug}/pages/${p.pageNo}/thumb`, stdUrl: `/api/v1/comics/${c.slug}/pages/${p.pageNo}/std` })),
    source: src.get(id) ? uploadDto(src.get(id)!) : null,
    extraction: (src.get(id)?.result ?? null) as { warnings?: string[]; sources?: string[]; cover?: { source: string; reason: string } } | null,
    stats: await statsOf(id, c.viewCount, c.pageCount),
  };
}

/** the category (or sub-category) a comic is shelved under; the id must exist */
async function categoryOf(id: string) {
  const [c] = await db.select({ id: categories.id, name: categories.name, parentId: categories.parentId }).from(categories).where(eq(categories.id, id)).limit(1);
  if (!c) throw new HttpError(400, 'invalid_input', 'That category no longer exists.', { categoryId: 'Not found.' });
  return c;
}

async function readImage(req: FastifyRequest, label: string) {
  if (!req.isMultipart()) throw new HttpError(415, 'unsupported_media_type', `Send the ${label} as multipart/form-data.`);
  const file = await req.file({ limits: { fileSize: config.maxUploadBytes, files: 1 } });
  if (!file) throw new HttpError(400, 'invalid_input', `Choose a ${label} to upload.`, { file: 'Required.' });
  const buffer = await file.toBuffer();
  if (file.file.truncated) throw new HttpError(413, 'too_large', `The image is larger than ${config.MAX_UPLOAD_MB} MB.`, { file: 'Too large.' });
  await scanUpload(buffer, req.log);
  return { buffer, name: file.filename };
}

/** Comics: upload, list, edit, publish, pages, cover, reprocess, trash, statistics. Permissions follow the book roles. */
export async function comicAdminRoutes(app: FastifyInstance) {
  const read = requirePermission('comics:read');
  const create = requirePermission('comics:create');
  const update = requirePermission('comics:update');
  const remove = requirePermission('comics:delete');

  async function mustFind(id: string) {
    const [c] = await db.select().from(comics).where(eq(comics.id, id)).limit(1);
    if (!c) throw new HttpError(404, 'not_found', 'Comic not found.');
    return c;
  }

  // ───────────── list ─────────────
  app.get('/', { preHandler: read }, async (req) => {
    const q = parse(listQuery, req.query);
    const live = isNull(comics.deletedAt);
    const buckets: Record<string, SQL | undefined> = {
      all: live,
      draft: and(live, eq(comics.status, 'draft')),
      published: and(live, eq(comics.status, 'published')),
      archived: and(live, eq(comics.status, 'archived')),
      needs_review: and(live, sql`json_length(${comics.needsReview}) > 0`),
      trash: isNotNull(comics.deletedAt),
    };
    const conds: SQL[] = [buckets[q.status]!];
    if (q.series) conds.push(eq(comics.seriesId, q.series));
    if (q.q) {
      const p = `%${likeEscape(q.q)}%`;
      conds.push(or(like(comics.title, p), like(comics.publisher, p), sql`EXISTS (SELECT 1 FROM ${comicSeries} s WHERE s.id = ${comics.seriesId} AND s.name LIKE ${p})`, sql`EXISTS (SELECT 1 FROM ${ups} u WHERE u.comic_id = ${comics.id} AND u.original_name LIKE ${p})`)!);
    }
    const where = and(...conds);
    const [{ total = 0 } = {}] = await db.select({ total: sql<number>`count(*)`.mapWith(Number) }).from(comics).where(where);
    const order = q.sort === 'title' ? [asc(comics.title)] : q.sort === 'created' ? [desc(comics.createdAt)] : q.sort === 'series' ? [asc(comics.seriesId), asc(comics.issueSort)] : [desc(comics.updatedAt)];
    const ids = (await db.select({ id: comics.id }).from(comics).where(where).orderBy(...order).limit(q.pageSize).offset((q.page - 1) * q.pageSize)).map((r) => r.id);
    const [items, src] = await Promise.all([loadComics(ids), sourcesOf(ids)]);
    const counts: Record<string, number> = {};
    for (const [k, cond] of Object.entries(buckets)) {
      const [c] = await db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(comics).where(cond);
      counts[k] = c?.n ?? 0;
    }
    const seriesList = await db.select({ id: comicSeries.id, name: comicSeries.name }).from(comicSeries).orderBy(asc(comicSeries.name));
    return { items: items.map((d) => rowDto(d, src.get(d.comic.id))), total, page: q.page, pageSize: q.pageSize, counts, series: seriesList, limits: { maxMb: config.COMIC_MAX_MB, maxPages: config.COMIC_MAX_PAGES, maxFiles: 20, extensions: ALLOWED_EXTENSIONS, ocr: config.COMIC_OCR } };
  });

  // ───────────── upload: every file becomes a Draft the public cannot see ─────────────
  app.post('/upload', { preHandler: create, bodyLimit: config.COMIC_MAX_MB * 1024 * 1024 + 1024 * 1024, config: { rateLimit: { max: 200, timeWindow: '1 hour' } } }, async (req, reply) => {
    if (!req.isMultipart()) throw new HttpError(415, 'unsupported_media_type', 'Send the file as multipart/form-data.');
    const limit = config.COMIC_MAX_MB * 1024 * 1024;
    const file = await req.file({ limits: { fileSize: limit, files: 1 } });
    if (!file) throw new HttpError(400, 'invalid_input', 'Choose a comic file to upload.', { file: 'Required.' });
    const buffer = await file.toBuffer();
    if (file.file.truncated) throw new HttpError(413, 'too_large', `This file is larger than ${config.COMIC_MAX_MB} MB.`, { file: 'Too large.' });
    const format = formatOf(file.filename, sniffContainer(buffer));
    if (!format) throw new HttpError(400, 'invalid_file', `That is not a PDF, CBZ, CBR or ZIP of page images (supported: ${ALLOWED_EXTENSIONS.join(', ')}).`, { file: 'Unsupported file.' });
    await scanUpload(buffer, req.log);
    const wanted = parse(z.object({ categoryId: idSchema.optional() }), req.query).categoryId;
    const shelf = wanted ? await categoryOf(wanted) : null;

    const sha256 = createHash('sha256').update(buffer).digest('hex');
    const [earlier] = await db.select({ id: ups.id, comicId: ups.comicId, name: ups.originalName }).from(ups).where(eq(ups.sha256, sha256)).orderBy(asc(ups.createdAt)).limit(1);
    const originalName = cleanName(file.filename) || `comic${extOf(file.filename)}`;
    const guess = parseFilename(originalName);
    const title = guess.title?.value ?? originalName.replace(/\.[a-z0-9]{2,4}$/i, '');
    const comicId = randomUUID();
    const uploadId = randomUUID();
    const storageKey = `comic-src/${uploadId}${extOf(originalName)}`;
    await storage.put(storageKey, buffer, 'application/octet-stream'); // private: never served
    await db.insert(comics).values({ id: comicId, title: title.slice(0, 255), slug: await uniqueComicSlug(title), status: 'draft', access: 'private', categoryId: shelf?.id ?? null, genre: shelf ? shelf.name.slice(0, 100) : null, createdBy: req.admin!.id, updatedBy: req.admin!.id });
    await db.insert(ups).values({ id: uploadId, comicId, format, originalName, bytes: buffer.length, sha256, storageKey, createdBy: req.admin!.id });
    await audit(req, { action: 'comic_uploaded', summary: `Uploaded “${originalName.slice(0, 80)}” as a draft comic`, entityType: 'comic', entityId: comicId });
    const [row] = await db.select().from(ups).where(eq(ups.id, uploadId)).limit(1);
    return reply.code(201).send({ upload: uploadDto(row!), comicId, duplicate: earlier ? { uploadId: earlier.id, comicId: earlier.comicId, name: earlier.name } : null });
  });

  /** the recent uploads and how reading them is going, for the upload page */
  app.get('/uploads', { preHandler: read }, async () => {
    const rows = await db.select({ upload: ups, title: comics.title, comicStatus: comics.status, deletedAt: comics.deletedAt, needsReview: comics.needsReview }).from(ups).leftJoin(comics, eq(comics.id, ups.comicId)).orderBy(desc(ups.createdAt)).limit(40);
    return { items: rows.map((r) => ({ ...uploadDto(r.upload), comicTitle: r.title, comicStatus: r.comicStatus, comicDeleted: Boolean(r.deletedAt), needsReviewCount: r.needsReview?.length ?? 0 })) };
  });

  // ───────────── one comic ─────────────
  app.get('/:id', { preHandler: read }, async (req) => {
    const { id } = parse(idParam, req.params);
    await mustFind(id);
    return detailOf(id);
  });

  app.patch('/:id', { preHandler: update }, async (req) => {
    const { id } = parse(idParam, req.params);
    const body = parse(updateBody, req.body);
    const admin = req.admin!;
    const current = await mustFind(id);
    const touchesPublishing = PUBLISH_FIELDS.some((f) => body[f] !== undefined && (body[f] as unknown) !== (current as Record<string, unknown>)[f]);
    if (!can(admin.role, 'comics:update')) throw new HttpError(403, 'forbidden', 'You do not have permission to do that.');
    if (touchesPublishing && !can(admin.role, 'comics:publish')) throw new HttpError(403, 'forbidden', 'You do not have permission to change status, access or rights.');

    const next = { ...current, ...Object.fromEntries(Object.entries(body).filter(([k]) => k in current)) } as typeof current;
    if (body.status === 'published' && current.status !== 'published') {
      const problems: Record<string, string> = {};
      if (current.pageCount < 1) problems.pages = 'This comic has no pages yet.';
      if (!next.licenseType) problems.licenseType = 'Choose how you hold the rights to this comic.';
      if (!next.rightsConfirmed) problems.rightsConfirmed = 'Confirm that you have permission to publish this comic.';
      if (Object.keys(problems).length) throw new HttpError(409, 'publish_blocked', 'This comic cannot be published yet.', problems);
    }

    const set: Partial<typeof comics.$inferInsert> = { updatedBy: admin.id };
    const picked = body.categoryId ? await categoryOf(body.categoryId) : null;
    if (picked && body.genre === undefined && !current.genre) set.genre = picked.name.slice(0, 100); // a shelf is also the genre, until someone writes one
    const confirmed = new Set<string>();
    const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
    const field = <K extends keyof typeof comics.$inferInsert>(key: K, meta?: string) => {
      const v = (body as Record<string, unknown>)[key as string];
      if (v === undefined) return;
      if (!same(v, (current as Record<string, unknown>)[key as string])) {
        (set as Record<string, unknown>)[key as string] = v;
        confirmed.add(meta ?? (key as string));
      }
    };
    for (const k of ['title', 'issueNumber', 'volume', 'storyArc', 'publisher', 'publishedYear', 'publishedMonth', 'genre', 'categoryId', 'language', 'ageRating', 'synopsis', 'characters', 'readingDirection'] as const) field(k);
    for (const k of ['status', 'featured', 'readingMode', 'access', 'watermark', 'allowDownload', 'copyrightHolder', 'licenseType', 'licenseNotes', 'licenseExpires', 'rightsConfirmed', 'metaTitle', 'metaDescription'] as const) field(k);
    if (body.issueNumber !== undefined) set.issueSort = issueSortOf(body.issueNumber);
    if (body.seriesName !== undefined) {
      const [cur] = current.seriesId ? await db.select({ name: comicSeries.name }).from(comicSeries).where(eq(comicSeries.id, current.seriesId)).limit(1) : [];
      if ((cur?.name ?? null) !== body.seriesName) {
        set.seriesId = body.seriesName ? await findOrCreateSeries(body.seriesName) : null;
        confirmed.add('series');
      }
    }
    if (set.title && current.status === 'draft') set.slug = await uniqueComicSlug(set.title, id); // a published comic keeps its address
    if (body.status === 'archived' || body.status === 'draft') set.featured = body.featured ?? false;

    const meta = { ...(current.fieldMeta ?? {}) };
    if (body.reviewed) for (const k of Object.keys(meta)) delete meta[k];
    for (const k of confirmed) delete meta[k];
    for (const role of CREDIT_ROLES) {
      const list = body.credits?.[role];
      if (!list) continue;
      await setCredits(id, role, list);
      delete meta[role];
    }
    if (body.tags) {
      await setTags(id, body.tags);
      delete meta.tags;
    }
    set.fieldMeta = meta;
    await db.update(comics).set(set).where(eq(comics.id, id));
    await refreshNeedsReview(id);
    if (body.status === 'published' && current.status !== 'published') void notifyIssueLive(id, req.log);
    const verb = body.status && body.status !== current.status ? (body.status === 'published' ? 'comic_published' : 'comic_status_changed') : 'comic_updated';
    await audit(req, { action: verb, summary: `${body.status && body.status !== current.status ? `Set “${next.title}” to ${body.status}` : `Edited comic “${next.title}”`}`, entityType: 'comic', entityId: id });
    return detailOf(id);
  });

  // ───────────── read the file again ─────────────
  app.post('/:id/reprocess', { preHandler: update }, async (req) => {
    const { id } = parse(idParam, req.params);
    const { mode } = parse(z.object({ mode: z.enum(['metadata', 'full']).default('metadata') }), req.body ?? {});
    await mustFind(id);
    const [src] = await db.select().from(ups).where(eq(ups.comicId, id)).orderBy(desc(ups.createdAt)).limit(1);
    if (!src?.storageKey) throw new HttpError(409, 'source_deleted', 'The original file is no longer stored, so it cannot be read again. Upload it again.');
    if (['queued', 'reading', 'building_pages', 'generating_cover'].includes(src.status)) throw new HttpError(409, 'busy', 'This file is already being processed.');
    await db.update(ups).set({ status: 'queued', error: null, result: { _job: mode }, finishedAt: null }).where(eq(ups.id, src.id));
    await audit(req, { action: 'comic_reprocessed', summary: `Re-read the file for comic ${id} (${mode === 'full' ? 'metadata and pages' : 'metadata only'})`, entityType: 'comic', entityId: id });
    return { upload: uploadDto({ ...src, status: 'queued', error: null }) };
  });

  // ───────────── pages ─────────────
  app.patch('/:id/pages/order', { preHandler: update }, async (req) => {
    const { id } = parse(idParam, req.params);
    const { order } = parse(z.object({ order: z.array(idSchema).min(1).max(5000) }), req.body);
    await mustFind(id);
    const rows = await db.select({ id: comicPages.id }).from(comicPages).where(eq(comicPages.comicId, id));
    const same = rows.length === order.length && new Set(order).size === order.length && rows.every((r) => order.includes(r.id));
    if (!same) throw new HttpError(400, 'invalid_input', 'The new order must list every page of the comic exactly once.');
    await db.transaction(async (tx) => {
      await tx.update(comicPages).set({ pageNo: sql`${comicPages.pageNo} + 100000` }).where(eq(comicPages.comicId, id));
      for (let i = 0; i < order.length; i++) await tx.update(comicPages).set({ pageNo: i + 1 }).where(and(eq(comicPages.id, order[i]!), eq(comicPages.comicId, id)));
    });
    await db.update(comics).set({ updatedBy: req.admin!.id, updatedAt: new Date() }).where(eq(comics.id, id));
    await audit(req, { action: 'comic_pages_reordered', summary: `Reordered the pages of comic ${id}`, entityType: 'comic', entityId: id });
    return detailOf(id);
  });

  app.post('/:id/pages/:pageId/replace', { preHandler: update, bodyLimit: config.maxUploadBytes + 1024 * 1024, config: { rateLimit: { max: 120, timeWindow: '1 hour' } } }, async (req) => {
    const { id, pageId } = parse(z.object({ id: idSchema, pageId: idSchema }), req.params);
    await mustFind(id);
    const [page] = await db.select().from(comicPages).where(and(eq(comicPages.id, pageId), eq(comicPages.comicId, id))).limit(1);
    if (!page) throw new HttpError(404, 'not_found', 'Page not found.');
    const { buffer } = await readImage(req, 'page image');
    let built;
    try {
      built = await buildPage(buffer);
    } catch (err) {
      if (err instanceof PageError) throw new HttpError(400, 'invalid_image', err.message, { file: err.message });
      throw err;
    }
    await Promise.all([storage.put(page.thumbKey, built.thumb, 'image/webp'), storage.put(page.stdKey, built.std, 'image/webp'), storage.put(page.zoomKey, built.zoom, 'image/webp')]);
    await db.update(comicPages).set({ width: built.width, height: built.height, spread: built.spread, bytes: built.std.length }).where(eq(comicPages.id, pageId));
    await audit(req, { action: 'comic_page_replaced', summary: `Replaced page ${page.pageNo} of comic ${id}`, entityType: 'comic', entityId: id });
    return detailOf(id);
  });

  app.delete('/:id/pages/:pageId', { preHandler: update }, async (req) => {
    const { id, pageId } = parse(z.object({ id: idSchema, pageId: idSchema }), req.params);
    await mustFind(id);
    const [page] = await db.select().from(comicPages).where(and(eq(comicPages.id, pageId), eq(comicPages.comicId, id))).limit(1);
    if (!page) throw new HttpError(404, 'not_found', 'Page not found.');
    const [{ n = 0 } = {}] = await db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(comicPages).where(eq(comicPages.comicId, id));
    if (n <= 1) throw new HttpError(409, 'last_page', 'A comic needs at least one page. Delete the comic instead.');
    await db.delete(comicPages).where(eq(comicPages.id, pageId));
    // close the gap; ORDER BY makes MySQL renumber from the low end, so the unique page number never collides
    await db.execute(sql`UPDATE comic_pages SET page_no = page_no - 1 WHERE comic_id = ${id} AND page_no > ${page.pageNo} ORDER BY page_no ASC`);
    await db.update(comics).set({ pageCount: n - 1, updatedBy: req.admin!.id }).where(eq(comics.id, id));
    await Promise.all([storage.remove(page.thumbKey), storage.remove(page.stdKey), storage.remove(page.zoomKey)]).catch(() => undefined);
    await audit(req, { action: 'comic_page_deleted', summary: `Deleted page ${page.pageNo} of comic ${id}`, entityType: 'comic', entityId: id });
    return detailOf(id);
  });

  // ───────────── cover ─────────────
  const setCover = async (req: FastifyRequest, id: string, buffer: Buffer, alt: string, name: string) => {
    let media;
    try {
      media = await saveImage(buffer, { alt, originalName: name, userId: req.admin!.id });
    } catch (err) {
      if (err instanceof ImageError) throw new HttpError(400, 'invalid_image', err.message, { file: err.message });
      throw err;
    }
    const [c] = await db.select().from(comics).where(eq(comics.id, id)).limit(1);
    const meta = { ...(c?.fieldMeta ?? {}) };
    delete meta.cover;
    await db.update(comics).set({ coverMediaId: media.id, fieldMeta: meta, updatedBy: req.admin!.id }).where(eq(comics.id, id));
    if (c?.coverMediaId) await removeMediaIfUnused(c.coverMediaId);
    await refreshNeedsReview(id);
    await audit(req, { action: 'comic_cover_replaced', summary: `Replaced the cover of comic ${id}`, entityType: 'comic', entityId: id });
  };

  app.post('/:id/cover', { preHandler: update, bodyLimit: config.maxUploadBytes + 1024 * 1024, config: { rateLimit: { max: 60, timeWindow: '1 hour' } } }, async (req) => {
    const { id } = parse(idParam, req.params);
    const c = await mustFind(id);
    const { buffer, name } = await readImage(req, 'cover image');
    await setCover(req, id, buffer, `Cover of ${c.title}`, name);
    return detailOf(id);
  });

  app.post('/:id/cover/from-page', { preHandler: update }, async (req) => {
    const { id } = parse(idParam, req.params);
    const { pageNo } = parse(z.object({ pageNo: z.number().int().min(1) }), req.body);
    const c = await mustFind(id);
    const [page] = await db.select().from(comicPages).where(and(eq(comicPages.comicId, id), eq(comicPages.pageNo, pageNo))).limit(1);
    const img = page ? await storage.get(page.zoomKey) : null;
    if (!page || !img) throw new HttpError(404, 'not_found', 'Page not found.');
    await setCover(req, id, img, `Cover of ${c.title}`, `page-${pageNo}`);
    return detailOf(id);
  });

  /** erases a comic for good: its row, pages, cover and the original file */
  async function purgeComic(c: typeof comics.$inferSelect) {
    const pages = await db.select().from(comicPages).where(eq(comicPages.comicId, c.id));
    const sources = await db.select().from(ups).where(eq(ups.comicId, c.id));
    await db.delete(ups).where(eq(ups.comicId, c.id));
    await db.delete(comics).where(eq(comics.id, c.id));
    await Promise.all([...pages.flatMap((p) => [storage.remove(p.thumbKey), storage.remove(p.stdKey), storage.remove(p.zoomKey)]), ...sources.filter((s) => s.storageKey).map((s) => storage.remove(s.storageKey!))]).catch(() => undefined);
    if (c.coverMediaId) await removeMediaIfUnused(c.coverMediaId);
  }

  // ───────────── trash ─────────────
  /** "Delete all": the library goes to the trash (it can still be restored); everything already in the trash is erased for good */
  app.post('/delete-all', { preHandler: remove }, async (req) => {
    const { scope } = parse(z.object({ scope: z.enum(['library', 'trash']) }), req.body);
    let affected = 0;
    if (scope === 'library') {
      const live = await db.select({ id: comics.id }).from(comics).where(isNull(comics.deletedAt));
      if (live.length) await db.update(comics).set({ deletedAt: new Date(), deletedBy: req.admin!.id, featured: false }).where(isNull(comics.deletedAt));
      affected = live.length;
    } else {
      for (const c of await db.select().from(comics).where(isNotNull(comics.deletedAt))) {
        await purgeComic(c);
        affected++;
      }
    }
    await audit(req, { action: scope === 'library' ? 'comics_deleted_all' : 'comics_purged_all', summary: scope === 'library' ? `Moved all ${affected} comics to the trash` : `Permanently deleted ${affected} comics from the trash`, entityType: 'comic' });
    return { affected };
  });

  app.delete('/:id', { preHandler: remove }, async (req) => {
    const { id } = parse(idParam, req.params);
    const c = await mustFind(id);
    await db.update(comics).set({ deletedAt: new Date(), deletedBy: req.admin!.id, featured: false }).where(eq(comics.id, id));
    await audit(req, { action: 'comic_deleted', summary: `Moved comic “${c.title}” to the trash`, entityType: 'comic', entityId: id });
    return { ok: true };
  });

  app.post('/:id/restore', { preHandler: remove }, async (req) => {
    const { id } = parse(idParam, req.params);
    const c = await mustFind(id);
    await db.update(comics).set({ deletedAt: null, deletedBy: null }).where(eq(comics.id, id));
    await audit(req, { action: 'comic_restored', summary: `Restored comic “${c.title}”`, entityType: 'comic', entityId: id });
    return detailOf(id);
  });

  /** forever: the pages, the cover and the original file are removed too. Only from the trash. */
  app.delete('/:id/permanent', { preHandler: remove }, async (req) => {
    const { id } = parse(idParam, req.params);
    const c = await mustFind(id);
    if (!c.deletedAt) throw new HttpError(409, 'not_in_trash', 'Move the comic to the trash first.');
    await purgeComic(c);
    await audit(req, { action: 'comic_purged', summary: `Permanently deleted comic “${c.title}”`, entityType: 'comic', entityId: id });
    return { ok: true };
  });
}
