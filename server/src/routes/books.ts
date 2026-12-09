import type { FastifyInstance } from 'fastify';
import { and, asc, desc, eq, inArray, like, or, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema } from '../db/client.js';
import { BOOK_STATUSES } from '../db/schema.js';
import { audit } from '../lib/audit.js';
import { HttpError, idSchema, pageSchema, parse } from '../lib/http.js';
import { likeEscape, slugify } from '../lib/slug.js';
import { storage } from '../storage/index.js';
import { requirePermission } from '../plugins/auth.js';
import { can, type Permission } from '../rbac.js';

const { books, authors, bookAuthors, categories, media, users } = schema;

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

const fields = {
  title: z.string().trim().min(1, 'Title is required.').max(255),
  isbn: isbnSchema,
  description: optionalText(5000),
  pages: z.number().int().min(1).max(20000).nullable(),
  publishedYear: z.number().int().min(1000).max(new Date().getFullYear() + 2).nullable(),
  language: z.string().trim().min(2).max(40),
  rating: z.number().min(0).max(5).nullable(),
  categoryId: idSchema.nullable(),
  authorIds: z.array(idSchema).max(10),
  coverMediaId: idSchema.nullable(),
  status: z.enum(BOOK_STATUSES),
  featured: z.boolean(),
};

const createBody = z.object({
  title: fields.title,
  isbn: fields.isbn.default(null),
  description: fields.description.default(null),
  pages: fields.pages.default(null),
  publishedYear: fields.publishedYear.default(null),
  language: fields.language.default('English'),
  rating: fields.rating.default(null),
  categoryId: fields.categoryId.default(null),
  authorIds: fields.authorIds.default([]),
  coverMediaId: fields.coverMediaId.default(null),
  status: fields.status.default('draft'),
  featured: fields.featured.default(false),
});
const updateBody = z.object(fields).partial();

/** which permission each editable field needs */
const FIELD_PERMISSION: Record<keyof typeof fields, Permission> = {
  title: 'books:update',
  isbn: 'books:update',
  description: 'books:edit_content',
  pages: 'books:update',
  publishedYear: 'books:update',
  language: 'books:update',
  rating: 'books:update',
  categoryId: 'books:update',
  authorIds: 'books:update',
  coverMediaId: 'books:edit_content',
  status: 'books:update',
  featured: 'books:feature',
};

const listQuery = pageSchema.extend({
  q: z.string().trim().max(120).optional(),
  status: z.enum(BOOK_STATUSES).optional(),
  categoryId: idSchema.optional(),
  authorId: idSchema.optional(),
  featured: z.enum(['true', 'false']).optional(),
  sort: z.enum(['updatedAt', 'createdAt', 'title', 'publishedYear']).default('updatedAt'),
  dir: z.enum(['asc', 'desc']).default('desc'),
});

export const mediaUrl = (id: string | null, variant: 'full' | 'thumb' = 'full') => (id ? `/api/v1/media/${id}/${variant}` : null);

export type BookDto = Awaited<ReturnType<typeof loadBooks>>[number];

/** Books by id (in the given order) with their authors, category, cover and editor */
export async function loadBooks(ids: string[]) {
  if (ids.length === 0) return [];
  const rows = await db
    .select({ book: books, category: { id: categories.id, name: categories.name }, updater: { name: users.name } })
    .from(books)
    .leftJoin(categories, eq(categories.id, books.categoryId))
    .leftJoin(users, eq(users.id, books.updatedBy))
    .where(inArray(books.id, ids));
  const links = await db
    .select({ bookId: bookAuthors.bookId, id: authors.id, name: authors.name, position: bookAuthors.position })
    .from(bookAuthors)
    .innerJoin(authors, eq(authors.id, bookAuthors.authorId))
    .where(inArray(bookAuthors.bookId, ids))
    .orderBy(asc(bookAuthors.position));
  const byId = new Map(rows.map((r) => [r.book.id, r]));
  return ids.flatMap((id) => {
    const r = byId.get(id);
    if (!r) return [];
    return [
      {
        ...r.book,
        category: r.category?.id ? r.category : null,
        authors: links.filter((l) => l.bookId === id).map((l) => ({ id: l.id, name: l.name })),
        coverUrl: mediaUrl(r.book.coverMediaId),
        thumbUrl: mediaUrl(r.book.coverMediaId, 'thumb'),
        updatedByName: r.updater?.name ?? null,
      },
    ];
  });
}

async function uniqueSlug(title: string, ignoreId?: string) {
  const base = slugify(title);
  for (let n = 0; n < 50; n++) {
    const candidate = n === 0 ? base : `${base}-${n + 1}`;
    const [hit] = await db.select({ id: books.id }).from(books).where(eq(books.slug, candidate)).limit(1);
    if (!hit || hit.id === ignoreId) return candidate;
  }
  return `${base}-${Date.now()}`;
}

async function assertRefs(input: { categoryId?: string | null; authorIds?: string[]; coverMediaId?: string | null }) {
  if (input.categoryId) {
    const [c] = await db.select({ id: categories.id }).from(categories).where(eq(categories.id, input.categoryId)).limit(1);
    if (!c) throw new HttpError(400, 'invalid_input', 'That category no longer exists.', { categoryId: 'Not found.' });
  }
  if (input.authorIds?.length) {
    const found = await db.select({ id: authors.id }).from(authors).where(inArray(authors.id, input.authorIds));
    if (found.length !== new Set(input.authorIds).size) throw new HttpError(400, 'invalid_input', 'One of the authors no longer exists.', { authorIds: 'Not found.' });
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

export async function bookRoutes(app: FastifyInstance) {
  app.get('/', { preHandler: requirePermission('books:read') }, async (req) => {
    const q = parse(listQuery, req.query);
    const conds: SQL[] = [];
    if (q.q) {
      const pattern = `%${likeEscape(q.q)}%`;
      conds.push(
        or(
          like(books.title, pattern),
          like(books.isbn, pattern),
          like(books.description, pattern),
          sql`EXISTS (SELECT 1 FROM ${bookAuthors} ba INNER JOIN ${authors} a ON a.id = ba.author_id WHERE ba.book_id = ${books.id} AND a.name LIKE ${pattern})`,
        )!,
      );
    }
    if (q.status) conds.push(eq(books.status, q.status));
    if (q.categoryId) conds.push(eq(books.categoryId, q.categoryId));
    if (q.featured) conds.push(eq(books.featured, q.featured === 'true'));
    if (q.authorId) conds.push(sql`EXISTS (SELECT 1 FROM ${bookAuthors} ba WHERE ba.book_id = ${books.id} AND ba.author_id = ${q.authorId})`);
    const where = conds.length ? and(...conds) : undefined;

    const column = { updatedAt: books.updatedAt, createdAt: books.createdAt, title: books.title, publishedYear: books.publishedYear }[q.sort];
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

  app.get('/:id', { preHandler: requirePermission('books:read') }, async (req, reply) => {
    const { id } = parse(z.object({ id: idSchema }), req.params);
    const [book] = await loadBooks([id]);
    if (!book) return reply.code(404).send({ error: 'not_found', message: 'Book not found.' });
    return book;
  });

  app.post('/', { preHandler: requirePermission('books:create') }, async (req, reply) => {
    const body = parse(createBody, req.body);
    // creating a book also fixes its featured flag; those need the matching permission
    if (body.featured && !can(req.admin!.role, 'books:feature')) throw new HttpError(403, 'forbidden', 'You cannot feature books.');
    await assertRefs(body);
    await assertIsbnFree(body.isbn);
    const { authorIds, ...values } = body;
    const slug = await uniqueSlug(body.title);
    const [created] = await db.insert(books).values({ ...values, slug, createdBy: req.admin!.id, updatedBy: req.admin!.id }).$returningId();
    const insertId = created!.id;
    await setAuthors(insertId, authorIds);
    await audit(req, { action: 'book_created', summary: `Added “${body.title}”`, entityType: 'book', entityId: insertId });
    const [book] = await loadBooks([insertId]);
    return reply.code(201).send(book);
  });

  app.patch('/:id', { preHandler: requirePermission('books:read') }, async (req, reply) => {
    const { id } = parse(z.object({ id: idSchema }), req.params);
    const body = parse(updateBody, req.body);
    const keys = Object.keys(body) as Array<keyof typeof fields>;
    const denied = keys.filter((k) => !can(req.admin!.role, FIELD_PERMISSION[k]));
    if (denied.length) {
      throw new HttpError(403, 'forbidden', `You are not allowed to change: ${denied.join(', ')}.`, Object.fromEntries(denied.map((k) => [k, 'Not allowed for your role.'])));
    }
    const [current] = await db.select().from(books).where(eq(books.id, id)).limit(1);
    if (!current) return reply.code(404).send({ error: 'not_found', message: 'Book not found.' });

    await assertRefs(body);
    if (body.isbn !== undefined) await assertIsbnFree(body.isbn, id);
    const { authorIds, ...values } = body;
    const slug = body.title && body.title !== current.title ? await uniqueSlug(body.title, id) : undefined;
    if (Object.keys(values).length) await db.update(books).set({ ...values, ...(slug ? { slug } : {}), updatedBy: req.admin!.id }).where(eq(books.id, id));
    if (authorIds) {
      await setAuthors(id, authorIds);
      await db.update(books).set({ updatedBy: req.admin!.id }).where(eq(books.id, id));
    }
    const changed = keys.join(', ') || 'nothing';
    await audit(req, { action: 'book_updated', summary: `Edited “${body.title ?? current.title}” (${changed})`, entityType: 'book', entityId: id });
    const [book] = await loadBooks([id]);
    return book;
  });

  app.delete('/:id', { preHandler: requirePermission('books:delete') }, async (req, reply) => {
    const { id } = parse(z.object({ id: idSchema }), req.params);
    const [current] = await db.select().from(books).where(eq(books.id, id)).limit(1);
    if (!current) return reply.code(404).send({ error: 'not_found', message: 'Book not found.' });
    await db.delete(books).where(eq(books.id, id));
    // remove the cover too if nothing else uses it
    if (current.coverMediaId) {
      const [still] = await db.select({ id: books.id }).from(books).where(eq(books.coverMediaId, current.coverMediaId)).limit(1);
      if (!still) {
        const [m] = await db.select().from(media).where(eq(media.id, current.coverMediaId)).limit(1);
        if (m) {
          await db.delete(media).where(eq(media.id, m.id));
          await Promise.all([storage.remove(m.storageKey), storage.remove(m.thumbKey)]).catch((err) => req.log.error({ err }, 'cover cleanup failed'));
        }
      }
    }
    await audit(req, { action: 'book_deleted', summary: `Deleted “${current.title}”`, entityType: 'book', entityId: id });
    return { ok: true };
  });
}
