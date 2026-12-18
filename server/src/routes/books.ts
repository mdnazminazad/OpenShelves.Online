import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { and, asc, desc, eq, inArray, isNotNull, isNull, like, or, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { config } from '../config.js';
import { db, schema } from '../db/client.js';
import { AVAILABILITY, BOOK_STATUSES, FORMATS, LINK_KINDS, READING_LEVELS } from '../db/schema.js';
import { audit } from '../lib/audit.js';
import { loadBooks, relatedBookIds, toPublic, type BookDto } from '../lib/books.js';
import { isSafeUrl, sniffFile } from '../lib/files.js';
import { scanUpload } from '../lib/scan.js';
import { HttpError, idSchema, pageSchema, parse } from '../lib/http.js';
import { likeEscape, slugify } from '../lib/slug.js';
import { softDeleteEnabled } from '../lib/settings.js';
import { notifyBookLive } from '../lib/waitlist.js';
import { requirePermission } from '../plugins/auth.js';
import { can, type Permission } from '../rbac.js';
import { storage } from '../storage/index.js';
import { inCategory } from '../lib/categories.js';

const { books, authors, bookAuthors, categories, media, tags, bookTags, bookLinks, bookFiles, bookDocuments } = schema;

export { loadBooks, mediaUrl } from '../lib/books.js';

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === '' ? null : v))
    .nullable();

const isbnSchema = z
  .string()
  .trim()
  .transform((v) => v.replace(/[\s-]/g, '').toUpperCase())
  .refine((v) => v === '' || /^(\d{9}[\dX]|\d{13})$/.test(v), 'Enter a 10 or 13 digit ISBN.')
  .transform((v) => (v === '' ? null : v))
  .nullable();

const linkSchema = z.object({
  kind: z.enum(LINK_KINDS),
  label: z.string().trim().min(1, 'Give the link a label.').max(80),
  url: z.string().trim().max(1000).refine(isSafeUrl, 'Use a full http(s) link.'),
});

const fields = {
  title: z.string().trim().min(1, 'Title is required.').max(255),
  isbn: isbnSchema,
  shortDescription: optionalText(300),
  description: optionalText(20000),
  publisher: optionalText(160),
  pages: z.number().int().min(1).max(20000).nullable(),
  publishedYear: z.number().int().min(1000).max(new Date().getFullYear() + 5).nullable(),
  language: z.string().trim().min(2).max(40),
  rating: z.number().min(0).max(5).nullable(),
  categoryId: idSchema.nullable(),
  authorIds: z.array(idSchema).max(10),
  tagIds: z.array(idSchema).max(30),
  coverMediaId: idSchema.nullable(),
  status: z.enum(BOOK_STATUSES),
  featured: z.boolean(),
  readingLevel: z.enum(READING_LEVELS).nullable(),
  formats: z.array(z.enum(FORMATS)).max(3),
  price: z.number().min(0).max(100000).nullable(),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, 'Use a 3-letter code like USD.'),
  availability: z.enum(AVAILABILITY),
  metaTitle: optionalText(120),
  metaDescription: optionalText(320),
  links: z.array(linkSchema).max(12),
};

const createBody = z.object({
  title: fields.title,
  isbn: fields.isbn.default(null),
  shortDescription: fields.shortDescription.default(null),
  description: fields.description.default(null),
  publisher: fields.publisher.default(null),
  pages: fields.pages.default(null),
  publishedYear: fields.publishedYear.default(null),
  language: fields.language.default('English'),
  rating: fields.rating.default(null),
  categoryId: fields.categoryId.default(null),
  authorIds: fields.authorIds.default([]),
  tagIds: fields.tagIds.default([]),
  coverMediaId: fields.coverMediaId.default(null),
  status: fields.status.default('draft'),
  featured: fields.featured.default(false),
  readingLevel: fields.readingLevel.default(null),
  formats: fields.formats.default([]),
  price: fields.price.default(null),
  currency: fields.currency.default('USD'),
  availability: fields.availability.default('available'),
  metaTitle: fields.metaTitle.default(null),
  metaDescription: fields.metaDescription.default(null),
  links: fields.links.default([]),
  // the uploaded PDF this book was made from, if any
  documentId: idSchema.nullable().default(null),
});
const updateBody = z.object(fields).partial();

/** which permission each editable field needs */
const FIELD_PERMISSION: Record<keyof typeof fields, Permission> = {
  title: 'books:update',
  isbn: 'books:update',
  shortDescription: 'books:edit_content',
  description: 'books:edit_content',
  publisher: 'books:update',
  pages: 'books:update',
  publishedYear: 'books:update',
  language: 'books:update',
  rating: 'books:update',
  categoryId: 'books:update',
  authorIds: 'books:update',
  tagIds: 'books:update',
  coverMediaId: 'books:edit_content',
  status: 'books:update',
  featured: 'books:feature',
  readingLevel: 'books:update',
  formats: 'books:update',
  price: 'books:update',
  currency: 'books:update',
  availability: 'books:update',
  metaTitle: 'books:edit_content',
  metaDescription: 'books:edit_content',
  links: 'books:edit_content',
};

const listQuery = pageSchema.extend({
  q: z.string().trim().max(120).optional(),
  status: z.enum(BOOK_STATUSES).optional(),
  categoryId: idSchema.optional(),
  authorId: idSchema.optional(),
  tagId: idSchema.optional(),
  featured: z.enum(['true', 'false']).optional(),
  trash: z.enum(['none', 'only', 'all']).default('none'),
  fromPdf: z.enum(['true', 'false']).optional(),
  sort: z.enum(['updatedAt', 'createdAt', 'title', 'author', 'category', 'popularity', 'status', 'publishedYear']).default('updatedAt'),
  dir: z.enum(['asc', 'desc']).default('desc'),
});

const idParam = z.object({ id: idSchema });

async function uniqueSlug(title: string, ignoreId?: string) {
  const base = slugify(title);
  for (let n = 0; n < 50; n++) {
    const candidate = n === 0 ? base : `${base}-${n + 1}`;
    const [hit] = await db.select({ id: books.id }).from(books).where(eq(books.slug, candidate)).limit(1);
    if (!hit || hit.id === ignoreId) return candidate;
  }
  return `${base}-${Date.now()}`;
}

async function assertRefs(input: { categoryId?: string | null; authorIds?: string[]; tagIds?: string[]; coverMediaId?: string | null }) {
  if (input.categoryId) {
    const [c] = await db.select({ id: categories.id }).from(categories).where(eq(categories.id, input.categoryId)).limit(1);
    if (!c) throw new HttpError(400, 'invalid_input', 'That category no longer exists.', { categoryId: 'Not found.' });
  }
  if (input.authorIds?.length) {
    const found = await db.select({ id: authors.id }).from(authors).where(inArray(authors.id, input.authorIds));
    if (found.length !== new Set(input.authorIds).size) throw new HttpError(400, 'invalid_input', 'One of the authors no longer exists.', { authorIds: 'Not found.' });
  }
  if (input.tagIds?.length) {
    const found = await db.select({ id: tags.id }).from(tags).where(inArray(tags.id, input.tagIds));
    if (found.length !== new Set(input.tagIds).size) throw new HttpError(400, 'invalid_input', 'One of the tags no longer exists.', { tagIds: 'Not found.' });
  }
  if (input.coverMediaId) {
    const [m] = await db.select({ id: media.id }).from(media).where(eq(media.id, input.coverMediaId)).limit(1);
    if (!m) throw new HttpError(400, 'invalid_input', 'That cover image no longer exists.', { coverMediaId: 'Not found.' });
  }
}

async function assertIsbnFree(isbn: string | null | undefined, ignoreId?: string) {
  if (!isbn) return;
  const [hit] = await db.select({ id: books.id }).from(books).where(eq(books.isbn, isbn)).limit(1);
  if (hit && hit.id !== ignoreId) throw new HttpError(409, 'duplicate_isbn', 'Another book already has this ISBN.', { isbn: 'Already in use.' });
}

const setAuthors = async (bookId: string, authorIds: string[]) => {
  await db.delete(bookAuthors).where(eq(bookAuthors.bookId, bookId));
  const unique = [...new Set(authorIds)];
  if (unique.length) await db.insert(bookAuthors).values(unique.map((authorId, position) => ({ bookId, authorId, position })));
};
const setTags = async (bookId: string, tagIds: string[]) => {
  await db.delete(bookTags).where(eq(bookTags.bookId, bookId));
  const unique = [...new Set(tagIds)];
  if (unique.length) await db.insert(bookTags).values(unique.map((tagId) => ({ bookId, tagId })));
};
const setLinks = async (bookId: string, links: Array<z.infer<typeof linkSchema>>) => {
  await db.delete(bookLinks).where(eq(bookLinks.bookId, bookId));
  if (links.length) await db.insert(bookLinks).values(links.map((l, position) => ({ ...l, bookId, position })));
};

/** next slot at the end of the featured list */
async function nextFeaturedPosition() {
  const [row] = await db.select({ m: sql<number | null>`max(${books.featuredPosition})`.mapWith((v) => (v === null ? null : Number(v))) }).from(books);
  return (row?.m ?? -1) + 1;
}

/** Permanently removes a book, its files and (if nothing else uses it) its cover image */
async function purgeBook(id: string, log: FastifyInstance['log']) {
  const [current] = await db.select().from(books).where(eq(books.id, id)).limit(1);
  if (!current) return;
  const files = await db.select().from(bookFiles).where(eq(bookFiles.bookId, id));
  await db.delete(books).where(eq(books.id, id)); // links, tags, authors and file rows cascade
  const cleanup: Promise<unknown>[] = files.map((f) => storage.remove(f.storageKey));
  if (current.coverMediaId) {
    const [still] = await db.select({ id: books.id }).from(books).where(eq(books.coverMediaId, current.coverMediaId)).limit(1);
    const [m] = still ? [] : await db.select().from(media).where(eq(media.id, current.coverMediaId)).limit(1);
    if (m) {
      await db.delete(media).where(eq(media.id, m.id));
      cleanup.push(storage.remove(m.storageKey), storage.remove(m.thumbKey));
    }
  }
  await Promise.all(cleanup).catch((err) => log.error({ err }, 'file cleanup failed'));
  return current;
}

export async function bookRoutes(app: FastifyInstance) {
  app.get('/', { preHandler: requirePermission('books:read') }, async (req) => {
    const q = parse(listQuery, req.query);
    const conds: SQL[] = [];
    if (q.trash === 'none') conds.push(isNull(books.deletedAt));
    if (q.trash === 'only') conds.push(isNotNull(books.deletedAt));
    if (q.q) {
      const pattern = `%${likeEscape(q.q)}%`;
      conds.push(
        or(
          like(books.title, pattern),
          like(books.isbn, pattern),
          like(books.shortDescription, pattern),
          like(books.publisher, pattern),
          sql`EXISTS (SELECT 1 FROM ${bookAuthors} ba INNER JOIN ${authors} a ON a.id = ba.author_id WHERE ba.book_id = ${books.id} AND a.name LIKE ${pattern})`,
          sql`EXISTS (SELECT 1 FROM ${categories} c WHERE c.id = ${books.categoryId} AND c.name LIKE ${pattern})`,
          sql`EXISTS (SELECT 1 FROM ${bookTags} bt INNER JOIN ${tags} t ON t.id = bt.tag_id WHERE bt.book_id = ${books.id} AND t.name LIKE ${pattern})`,
          sql`${books.status} LIKE ${pattern}`,
        )!,
      );
    }
    if (q.fromPdf) conds.push(sql`${q.fromPdf === 'true' ? sql`EXISTS` : sql`NOT EXISTS`} (SELECT 1 FROM ${bookDocuments} bd WHERE bd.book_id = ${books.id})`);
    if (q.status) conds.push(eq(books.status, q.status));
    if (q.categoryId) conds.push(inCategory(q.categoryId));
    if (q.featured) conds.push(eq(books.featured, q.featured === 'true'));
    if (q.authorId) conds.push(sql`EXISTS (SELECT 1 FROM ${bookAuthors} ba WHERE ba.book_id = ${books.id} AND ba.author_id = ${q.authorId})`);
    if (q.tagId) conds.push(sql`EXISTS (SELECT 1 FROM ${bookTags} bt WHERE bt.book_id = ${books.id} AND bt.tag_id = ${q.tagId})`);
    const where = conds.length ? and(...conds) : undefined;

    const column = {
      updatedAt: books.updatedAt,
      createdAt: books.createdAt,
      title: books.title,
      publishedYear: books.publishedYear,
      popularity: books.viewCount,
      status: books.status,
      author: sql`(SELECT MIN(a.name) FROM ${bookAuthors} ba INNER JOIN ${authors} a ON a.id = ba.author_id WHERE ba.book_id = ${books.id})`,
      category: sql`(SELECT c.name FROM ${categories} c WHERE c.id = ${books.categoryId})`,
    }[q.sort];
    const [{ total = 0 } = {}] = await db.select({ total: sql<number>`count(*)`.mapWith(Number) }).from(books).where(where);
    const idRows = await db
      .select({ id: books.id })
      .from(books)
      .where(where)
      .orderBy(q.dir === 'asc' ? asc(column) : desc(column), asc(books.id))
      .limit(q.pageSize)
      .offset((q.page - 1) * q.pageSize);
    return { items: await loadBooks(idRows.map((r) => r.id)), total, page: q.page, pageSize: q.pageSize };
  });

  // ---- featured books, in the order they appear on the site ----
  app.get('/featured', { preHandler: requirePermission('books:read') }, async () => {
    const rows = await db
      .select({ id: books.id })
      .from(books)
      .where(and(eq(books.featured, true), isNull(books.deletedAt)))
      .orderBy(asc(sql`${books.featuredPosition} IS NULL`), asc(books.featuredPosition), asc(books.createdAt));
    return { items: await loadBooks(rows.map((r) => r.id)) };
  });

  app.put('/featured-order', { preHandler: requirePermission('books:feature') }, async (req) => {
    const { ids } = parse(z.object({ ids: z.array(idSchema).min(1).max(500) }), req.body);
    const unique = [...new Set(ids)];
    const found = await db.select({ id: books.id }).from(books).where(and(inArray(books.id, unique), eq(books.featured, true), isNull(books.deletedAt)));
    if (found.length !== unique.length) throw new HttpError(409, 'stale_list', 'The featured list changed. Reload and try again.');
    for (const [position, id] of unique.entries()) await db.update(books).set({ featuredPosition: position }).where(eq(books.id, id));
    await audit(req, { action: 'featured_reordered', summary: `Reordered ${unique.length} featured books`, entityType: 'book' });
    return { ok: true };
  });

  // ---- bulk actions ----
  const BULK_PERMISSION: Record<string, Permission> = {
    publish: 'books:update',
    unpublish: 'books:update',
    archive: 'books:update',
    feature: 'books:feature',
    unfeature: 'books:feature',
    delete: 'books:delete',
    restore: 'books:delete',
  };
  app.post('/bulk', { preHandler: requirePermission('books:read') }, async (req) => {
    const body = parse(z.object({ ids: z.array(idSchema).min(1).max(200), action: z.enum(['publish', 'unpublish', 'archive', 'feature', 'unfeature', 'delete', 'restore']) }), req.body);
    if (!can(req.admin!.role, BULK_PERMISSION[body.action]!)) throw new HttpError(403, 'forbidden', 'You do not have permission to do that.');
    const ids = [...new Set(body.ids)];
    const rows = await db.select().from(books).where(inArray(books.id, ids));
    const live = rows.filter((r) => r.deletedAt === null);
    const trashed = rows.filter((r) => r.deletedAt !== null);
    let affected = 0;

    switch (body.action) {
      case 'publish':
      case 'unpublish':
      case 'archive': {
        const status = body.action === 'publish' ? 'published' : body.action === 'archive' ? 'archived' : 'draft';
        const target = live.filter((r) => r.status !== status).map((r) => r.id);
        if (target.length) await db.update(books).set({ status, updatedBy: req.admin!.id }).where(inArray(books.id, target));
        if (status === 'published') for (const bookId of target) void notifyBookLive(bookId, req.log);
        affected = target.length;
        break;
      }
      case 'feature': {
        let position = await nextFeaturedPosition();
        for (const r of live.filter((r) => !r.featured)) {
          await db.update(books).set({ featured: true, featuredPosition: position++, updatedBy: req.admin!.id }).where(eq(books.id, r.id));
          affected++;
        }
        break;
      }
      case 'unfeature': {
        const target = live.filter((r) => r.featured).map((r) => r.id);
        if (target.length) await db.update(books).set({ featured: false, featuredPosition: null, updatedBy: req.admin!.id }).where(inArray(books.id, target));
        affected = target.length;
        break;
      }
      case 'delete': {
        const soft = await softDeleteEnabled();
        for (const r of live) {
          if (soft) await db.update(books).set({ deletedAt: new Date(), deletedBy: req.admin!.id }).where(eq(books.id, r.id));
          else await purgeBook(r.id, req.log);
          affected++;
        }
        break;
      }
      case 'restore': {
        const target = trashed.map((r) => r.id);
        if (target.length) await db.update(books).set({ deletedAt: null, deletedBy: null, updatedBy: req.admin!.id }).where(inArray(books.id, target));
        affected = target.length;
        break;
      }
    }
    await audit(req, { action: `bulk_${body.action}`, summary: `Bulk ${body.action}: ${affected} of ${ids.length} books`, entityType: 'book' });
    return { affected, requested: ids.length };
  });

  /** "Delete all": the library goes to the trash when soft delete is on (otherwise it is erased); everything already in the trash is erased for good */
  app.post('/delete-all', { preHandler: requirePermission('books:delete') }, async (req) => {
    const { scope } = parse(z.object({ scope: z.enum(['library', 'trash']) }), req.body);
    let affected = 0;
    let trashed = false;
    if (scope === 'library') {
      trashed = await softDeleteEnabled();
      const live = await db.select({ id: books.id }).from(books).where(isNull(books.deletedAt));
      if (trashed) {
        if (live.length) await db.update(books).set({ deletedAt: new Date(), deletedBy: req.admin!.id, featured: false, featuredPosition: null }).where(isNull(books.deletedAt));
        affected = live.length;
      } else {
        for (const r of live) {
          await purgeBook(r.id, req.log);
          affected++;
        }
      }
    } else {
      for (const r of await db.select({ id: books.id }).from(books).where(isNotNull(books.deletedAt))) {
        await purgeBook(r.id, req.log);
        affected++;
      }
    }
    await audit(req, { action: 'books_deleted_all', summary: scope === 'library' && trashed ? `Moved all ${affected} books to the trash` : `Permanently deleted ${affected} books`, entityType: 'book' });
    return { affected, trashed };
  });

  app.get('/:id', { preHandler: requirePermission('books:read') }, async (req, reply) => {
    const { id } = parse(idParam, req.params);
    const [book] = await loadBooks([id]);
    if (!book) return reply.code(404).send({ error: 'not_found', message: 'Book not found.' });
    return book;
  });

  /** The book exactly as the public site would render it (whatever its status), with related titles */
  app.get('/:id/preview', { preHandler: requirePermission('books:read') }, async (req, reply) => {
    const { id } = parse(idParam, req.params);
    const [book] = await loadBooks([id]);
    if (!book) return reply.code(404).send({ error: 'not_found', message: 'Book not found.' });
    const related = await loadBooks(await relatedBookIds(book));
    return { book: toPublic(book), related: related.map(toPublic), visibility: visibilityOf(book) };
  });

  app.post('/', { preHandler: requirePermission('books:create') }, async (req, reply) => {
    const body = parse(createBody, req.body);
    if (body.featured && !can(req.admin!.role, 'books:feature')) throw new HttpError(403, 'forbidden', 'You cannot feature books.');
    await assertRefs(body);
    await assertIsbnFree(body.isbn);
    const { authorIds, tagIds, links, documentId, ...values } = body;
    if (documentId) {
      const [d] = await db.select({ id: bookDocuments.id, bookId: bookDocuments.bookId }).from(bookDocuments).where(eq(bookDocuments.id, documentId)).limit(1);
      if (!d) throw new HttpError(400, 'invalid_input', 'That uploaded document no longer exists.', { documentId: 'Not found.' });
      if (d.bookId) throw new HttpError(409, 'already_used', 'A book has already been created from this document.');
    }
    const slug = await uniqueSlug(body.title);
    const [created] = await db
      .insert(books)
      .values({ ...values, slug, featuredPosition: body.featured ? await nextFeaturedPosition() : null, createdBy: req.admin!.id, updatedBy: req.admin!.id })
      .$returningId();
    const id = created!.id;
    await Promise.all([setAuthors(id, authorIds), setTags(id, tagIds), setLinks(id, links)]);
    if (documentId) await db.update(bookDocuments).set({ bookId: id, reviewedAt: new Date() }).where(eq(bookDocuments.id, documentId));
    await audit(req, { action: 'book_created', summary: `Added “${body.title}”${documentId ? ' from an uploaded PDF' : ''}`, entityType: 'book', entityId: id });
    const [book] = await loadBooks([id]);
    return reply.code(201).send(book);
  });

  app.patch('/:id', { preHandler: requirePermission('books:read') }, async (req, reply) => {
    const { id } = parse(idParam, req.params);
    const body = parse(updateBody, req.body);
    const keys = Object.keys(body) as Array<keyof typeof fields>;
    const denied = keys.filter((k) => !can(req.admin!.role, FIELD_PERMISSION[k]));
    if (denied.length) {
      throw new HttpError(403, 'forbidden', `You are not allowed to change: ${denied.join(', ')}.`, Object.fromEntries(denied.map((k) => [k, 'Not allowed for your role.'])));
    }
    const [current] = await db.select().from(books).where(eq(books.id, id)).limit(1);
    if (!current) return reply.code(404).send({ error: 'not_found', message: 'Book not found.' });
    if (current.deletedAt) throw new HttpError(409, 'in_trash', 'This book is in the trash. Restore it to edit it.');

    await assertRefs(body);
    if (body.isbn !== undefined) await assertIsbnFree(body.isbn, id);
    const { authorIds, tagIds, links, ...values } = body;
    const slug = body.title && body.title !== current.title ? await uniqueSlug(body.title, id) : undefined;
    const featuredChange = body.featured === undefined || body.featured === current.featured ? {} : { featuredPosition: body.featured ? await nextFeaturedPosition() : null };
    if (Object.keys(values).length) await db.update(books).set({ ...values, ...featuredChange, ...(slug ? { slug } : {}), updatedBy: req.admin!.id }).where(eq(books.id, id));
    if (authorIds) await setAuthors(id, authorIds);
    if (tagIds) await setTags(id, tagIds);
    if (links) await setLinks(id, links);
    if (!Object.keys(values).length && (authorIds || tagIds || links)) await db.update(books).set({ updatedBy: req.admin!.id }).where(eq(books.id, id));
    await audit(req, { action: 'book_updated', summary: `Edited “${body.title ?? current.title}” (${keys.join(', ') || 'nothing'})`, entityType: 'book', entityId: id });
    const [book] = await loadBooks([id]);
    // a book that was not on sale yet is now live: tell the people who asked to hear about it (after the answer, so saving is not slowed)
    const wasWaiting = current.status !== 'published' || current.availability === 'coming_soon' || current.availability === 'preorder';
    if (book && wasWaiting && book.status === 'published' && book.availability !== 'coming_soon' && book.availability !== 'preorder') void notifyBookLive(id, req.log);
    return book;
  });

  /** Moves to the trash when soft delete is on (the default), otherwise erases for good */
  app.delete('/:id', { preHandler: requirePermission('books:delete') }, async (req, reply) => {
    const { id } = parse(idParam, req.params);
    const [current] = await db.select().from(books).where(eq(books.id, id)).limit(1);
    if (!current) return reply.code(404).send({ error: 'not_found', message: 'Book not found.' });
    if (current.deletedAt) throw new HttpError(409, 'in_trash', 'This book is already in the trash.');
    if (await softDeleteEnabled()) {
      await db.update(books).set({ deletedAt: new Date(), deletedBy: req.admin!.id }).where(eq(books.id, id));
      await audit(req, { action: 'book_trashed', summary: `Moved “${current.title}” to the trash`, entityType: 'book', entityId: id });
      return { ok: true, trashed: true };
    }
    await purgeBook(id, req.log);
    await audit(req, { action: 'book_deleted', summary: `Deleted “${current.title}”`, entityType: 'book', entityId: id });
    return { ok: true, trashed: false };
  });

  app.post('/:id/restore', { preHandler: requirePermission('books:delete') }, async (req, reply) => {
    const { id } = parse(idParam, req.params);
    const [current] = await db.select().from(books).where(eq(books.id, id)).limit(1);
    if (!current) return reply.code(404).send({ error: 'not_found', message: 'Book not found.' });
    if (!current.deletedAt) throw new HttpError(409, 'not_in_trash', 'This book is not in the trash.');
    await db.update(books).set({ deletedAt: null, deletedBy: null, updatedBy: req.admin!.id }).where(eq(books.id, id));
    await audit(req, { action: 'book_restored', summary: `Restored “${current.title}”`, entityType: 'book', entityId: id });
    return { ok: true };
  });

  /** Erases a book that is already in the trash */
  app.delete('/:id/permanent', { preHandler: requirePermission('books:delete') }, async (req, reply) => {
    const { id } = parse(idParam, req.params);
    const [current] = await db.select().from(books).where(eq(books.id, id)).limit(1);
    if (!current) return reply.code(404).send({ error: 'not_found', message: 'Book not found.' });
    if (!current.deletedAt) throw new HttpError(409, 'not_in_trash', 'Move the book to the trash first.');
    await purgeBook(id, req.log);
    await audit(req, { action: 'book_deleted', summary: `Permanently deleted “${current.title}”`, entityType: 'book', entityId: id });
    return { ok: true };
  });

  // ---- sample chapters and audio ----
  app.post(
    '/:id/files',
    { preHandler: requirePermission('books:edit_content'), bodyLimit: config.maxFileBytes + 1024 * 1024, config: { rateLimit: { max: 40, timeWindow: '1 hour' } } },
    async (req, reply) => {
      const { id } = parse(idParam, req.params);
      const [current] = await db.select({ id: books.id, title: books.title, deletedAt: books.deletedAt }).from(books).where(eq(books.id, id)).limit(1);
      if (!current || current.deletedAt) return reply.code(404).send({ error: 'not_found', message: 'Book not found.' });
      const [{ n = 0 } = {}] = await db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(bookFiles).where(eq(bookFiles.bookId, id));
      if (n >= 10) throw new HttpError(409, 'too_many', 'A book can have up to 10 sample files.');
      if (!req.isMultipart()) throw new HttpError(415, 'unsupported_media_type', 'Send the file as multipart/form-data.');
      const file = await req.file({ limits: { fileSize: config.maxFileBytes, files: 1 } });
      if (!file) throw new HttpError(400, 'invalid_input', 'Choose a file to upload.', { file: 'Required.' });
      const buffer = await file.toBuffer();
      if (file.file.truncated) throw new HttpError(413, 'too_large', `The file is larger than ${config.MAX_FILE_UPLOAD_MB} MB.`, { file: 'Too large.' });
      await scanUpload(buffer, req.log);
      const sniffed = sniffFile(buffer);
      if (!sniffed) throw new HttpError(400, 'invalid_file', 'Upload a PDF, or an MP3, M4A, OGG or WAV audio file.', { file: 'Unsupported file type.' });
      const labelRaw = (file.fields.label as { value?: unknown } | undefined)?.value;
      const label = (typeof labelRaw === 'string' && labelRaw.trim()) || file.filename.replace(/\.[^.]+$/, '') || (sniffed.kind === 'pdf' ? 'Sample chapter' : 'Audio sample');
      const fileId = randomUUID();
      const storageKey = `files/${fileId}.${sniffed.ext}`;
      await storage.put(storageKey, buffer, sniffed.mime);
      await db.insert(bookFiles).values({
        id: fileId,
        bookId: id,
        kind: sniffed.kind,
        label: label.slice(0, 120),
        storageKey,
        mime: sniffed.mime,
        bytes: buffer.length,
        originalName: file.filename.replace(/[^\w.\- ]+/g, '_').slice(0, 200),
        position: n,
      });
      await db.update(books).set({ updatedBy: req.admin!.id }).where(eq(books.id, id));
      await audit(req, { action: 'book_file_added', summary: `Added ${sniffed.kind === 'pdf' ? 'a sample chapter' : 'an audio sample'} to “${current.title}”`, entityType: 'book', entityId: id });
      const [book] = await loadBooks([id]);
      return reply.code(201).send(book);
    },
  );

  app.delete('/:id/files/:fileId', { preHandler: requirePermission('books:edit_content') }, async (req, reply) => {
    const { id, fileId } = parse(z.object({ id: idSchema, fileId: idSchema }), req.params);
    const [file] = await db.select().from(bookFiles).where(and(eq(bookFiles.id, fileId), eq(bookFiles.bookId, id))).limit(1);
    if (!file) return reply.code(404).send({ error: 'not_found', message: 'File not found.' });
    await db.delete(bookFiles).where(eq(bookFiles.id, fileId));
    await storage.remove(file.storageKey).catch((err) => req.log.error({ err }, 'file cleanup failed'));
    await audit(req, { action: 'book_file_removed', summary: `Removed “${file.label}” from a book`, entityType: 'book', entityId: id });
    const [book] = await loadBooks([id]);
    return book;
  });
}

/** where a book shows up on the public site right now */
function visibilityOf(b: BookDto) {
  if (b.deletedAt) return 'In the trash: not visible on the site.';
  if (b.status === 'published') return 'Visible on the public site.';
  if (b.status === 'coming_soon') return 'Visible on the public site as “Coming soon”.';
  if (b.status === 'archived') return 'Archived: not visible on the site.';
  return 'Draft: not visible on the site.';
}
