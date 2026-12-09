import type { FastifyInstance } from 'fastify';
import { asc, eq, like, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema } from '../db/client.js';
import { audit } from '../lib/audit.js';
import { HttpError, idSchema, parse } from '../lib/http.js';
import { likeEscape, slugify } from '../lib/slug.js';
import { uniqueAuthorSlug } from '../lib/slugs.js';
import { requirePermission } from '../plugins/auth.js';

const { authors, categories, bookAuthors, books, tags, bookTags } = schema;

const authorBody = z.object({ name: z.string().trim().min(1, 'Name is required.').max(160), bio: z.string().trim().max(2000).nullable().optional() });
const categoryBody = z.object({ name: z.string().trim().min(1, 'Name is required.').max(100), description: z.string().trim().max(500).nullable().optional() });
const idParam = z.object({ id: idSchema });
const listQuery = z.object({ q: z.string().trim().max(120).optional() });

// drizzle wraps driver errors; the MySQL error sits in `cause`
const isDuplicate = (err: unknown): boolean => {
  const e = err as { code?: string; errno?: number; cause?: unknown } | null;
  return e?.code === 'ER_DUP_ENTRY' || e?.errno === 1062 || (e?.cause ? isDuplicate(e.cause) : false);
};

export async function taxonomyRoutes(app: FastifyInstance) {
  // ---- authors ----
  app.get('/authors', { preHandler: requirePermission('taxonomy:read') }, async (req) => {
    const { q } = parse(listQuery, req.query);
    const rows = await db
      .select({ id: authors.id, name: authors.name, slug: authors.slug, bio: authors.bio, books: sql<number>`count(${bookAuthors.bookId})`.mapWith(Number) })
      .from(authors)
      .leftJoin(bookAuthors, eq(bookAuthors.authorId, authors.id))
      .where(q ? like(authors.name, `%${likeEscape(q)}%`) : undefined)
      .groupBy(authors.id)
      .orderBy(asc(authors.name))
      .limit(500);
    return { items: rows };
  });

  app.post('/authors', { preHandler: requirePermission('taxonomy:manage') }, async (req, reply) => {
    const body = parse(authorBody, req.body);
    try {
      const [row] = await db.insert(authors).values({ name: body.name, slug: await uniqueAuthorSlug(body.name), bio: body.bio ?? null }).$returningId();
      await audit(req, { action: 'author_created', summary: `Added author ${body.name}`, entityType: 'author', entityId: row!.id });
      return reply.code(201).send({ id: row!.id, name: body.name, bio: body.bio ?? null, books: 0 });
    } catch (err) {
      if (isDuplicate(err)) throw new HttpError(409, 'duplicate', 'An author with that name already exists.', { name: 'Already exists.' });
      throw err;
    }
  });

  app.patch('/authors/:id', { preHandler: requirePermission('taxonomy:manage') }, async (req, reply) => {
    const { id } = parse(idParam, req.params);
    const body = parse(authorBody, req.body);
    try {
      const [existing] = await db.select({ slug: authors.slug }).from(authors).where(eq(authors.id, id)).limit(1);
      const [res] = await db.update(authors).set({ name: body.name, bio: body.bio ?? null, ...(existing && !existing.slug ? { slug: await uniqueAuthorSlug(body.name, id) } : {}) }).where(eq(authors.id, id));
      if (res.affectedRows === 0 && !(await db.select({ id: authors.id }).from(authors).where(eq(authors.id, id)).limit(1)).length) {
        return reply.code(404).send({ error: 'not_found', message: 'Author not found.' });
      }
    } catch (err) {
      if (isDuplicate(err)) throw new HttpError(409, 'duplicate', 'An author with that name already exists.', { name: 'Already exists.' });
      throw err;
    }
    await audit(req, { action: 'author_updated', summary: `Edited author ${body.name}`, entityType: 'author', entityId: id });
    return { ok: true };
  });

  app.delete('/authors/:id', { preHandler: requirePermission('taxonomy:manage') }, async (req, reply) => {
    const { id } = parse(idParam, req.params);
    const [author] = await db.select().from(authors).where(eq(authors.id, id)).limit(1);
    if (!author) return reply.code(404).send({ error: 'not_found', message: 'Author not found.' });
    const [{ n = 0 } = {}] = await db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(bookAuthors).where(eq(bookAuthors.authorId, id));
    if (n > 0) throw new HttpError(409, 'in_use', `${author.name} is credited on ${n} book${n === 1 ? '' : 's'}. Remove them from those books first.`);
    await db.delete(authors).where(eq(authors.id, id));
    await audit(req, { action: 'author_deleted', summary: `Deleted author ${author.name}`, entityType: 'author', entityId: id });
    return { ok: true };
  });

  // ---- categories ----
  app.get('/categories', { preHandler: requirePermission('taxonomy:read') }, async () => {
    const rows = await db
      .select({ id: categories.id, name: categories.name, slug: categories.slug, description: categories.description, books: sql<number>`count(${books.id})`.mapWith(Number) })
      .from(categories)
      .leftJoin(books, eq(books.categoryId, categories.id))
      .groupBy(categories.id)
      .orderBy(asc(categories.name));
    return { items: rows };
  });

  app.post('/categories', { preHandler: requirePermission('taxonomy:manage') }, async (req, reply) => {
    const body = parse(categoryBody, req.body);
    const slug = slugify(body.name);
    try {
      const [row] = await db.insert(categories).values({ name: body.name, slug, description: body.description ?? null }).$returningId();
      await audit(req, { action: 'category_created', summary: `Added category ${body.name}`, entityType: 'category', entityId: row!.id });
      return reply.code(201).send({ id: row!.id, name: body.name, slug, description: body.description ?? null, books: 0 });
    } catch (err) {
      if (isDuplicate(err)) throw new HttpError(409, 'duplicate', 'A category with that name already exists.', { name: 'Already exists.' });
      throw err;
    }
  });

  app.patch('/categories/:id', { preHandler: requirePermission('taxonomy:manage') }, async (req, reply) => {
    const { id } = parse(idParam, req.params);
    const body = parse(categoryBody, req.body);
    const [existing] = await db.select({ id: categories.id }).from(categories).where(eq(categories.id, id)).limit(1);
    if (!existing) return reply.code(404).send({ error: 'not_found', message: 'Category not found.' });
    try {
      await db.update(categories).set({ name: body.name, slug: slugify(body.name), description: body.description ?? null }).where(eq(categories.id, id));
    } catch (err) {
      if (isDuplicate(err)) throw new HttpError(409, 'duplicate', 'A category with that name already exists.', { name: 'Already exists.' });
      throw err;
    }
    await audit(req, { action: 'category_updated', summary: `Edited category ${body.name}`, entityType: 'category', entityId: id });
    return { ok: true };
  });

  app.delete('/categories/:id', { preHandler: requirePermission('taxonomy:manage') }, async (req, reply) => {
    const { id } = parse(idParam, req.params);
    const [cat] = await db.select().from(categories).where(eq(categories.id, id)).limit(1);
    if (!cat) return reply.code(404).send({ error: 'not_found', message: 'Category not found.' });
    const [{ n = 0 } = {}] = await db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(books).where(eq(books.categoryId, id));
    if (n > 0) throw new HttpError(409, 'in_use', `${cat.name} has ${n} book${n === 1 ? '' : 's'}. Move them to another category first.`);
    await db.delete(categories).where(eq(categories.id, id));
    await audit(req, { action: 'category_deleted', summary: `Deleted category ${cat.name}`, entityType: 'category', entityId: id });
    return { ok: true };
  });

  // ---- tags: free-form labels on top of the single category ----
  const tagBody = z.object({ name: z.string().trim().min(1, 'Name is required.').max(60) });

  app.get('/tags', { preHandler: requirePermission('taxonomy:read') }, async () => {
    const rows = await db
      .select({ id: tags.id, name: tags.name, slug: tags.slug, books: sql<number>`count(${bookTags.bookId})`.mapWith(Number) })
      .from(tags)
      .leftJoin(bookTags, eq(bookTags.tagId, tags.id))
      .groupBy(tags.id)
      .orderBy(asc(tags.name));
    return { items: rows };
  });

  app.post('/tags', { preHandler: requirePermission('taxonomy:manage') }, async (req, reply) => {
    const body = parse(tagBody, req.body);
    const slug = slugify(body.name);
    try {
      const [row] = await db.insert(tags).values({ name: body.name, slug }).$returningId();
      await audit(req, { action: 'tag_created', summary: `Added tag ${body.name}`, entityType: 'tag', entityId: row!.id });
      return reply.code(201).send({ id: row!.id, name: body.name, slug, books: 0 });
    } catch (err) {
      if (isDuplicate(err)) throw new HttpError(409, 'duplicate', 'A tag with that name already exists.', { name: 'Already exists.' });
      throw err;
    }
  });

  app.patch('/tags/:id', { preHandler: requirePermission('taxonomy:manage') }, async (req, reply) => {
    const { id } = parse(idParam, req.params);
    const body = parse(tagBody, req.body);
    const [existing] = await db.select({ id: tags.id }).from(tags).where(eq(tags.id, id)).limit(1);
    if (!existing) return reply.code(404).send({ error: 'not_found', message: 'Tag not found.' });
    try {
      await db.update(tags).set({ name: body.name, slug: slugify(body.name) }).where(eq(tags.id, id));
    } catch (err) {
      if (isDuplicate(err)) throw new HttpError(409, 'duplicate', 'A tag with that name already exists.', { name: 'Already exists.' });
      throw err;
    }
    await audit(req, { action: 'tag_updated', summary: `Renamed tag to ${body.name}`, entityType: 'tag', entityId: id });
    return { ok: true };
  });

  // removing a tag just unlinks it from its books
  app.delete('/tags/:id', { preHandler: requirePermission('taxonomy:manage') }, async (req, reply) => {
    const { id } = parse(idParam, req.params);
    const [tag] = await db.select().from(tags).where(eq(tags.id, id)).limit(1);
    if (!tag) return reply.code(404).send({ error: 'not_found', message: 'Tag not found.' });
    await db.delete(tags).where(eq(tags.id, id));
    await audit(req, { action: 'tag_deleted', summary: `Deleted tag ${tag.name}`, entityType: 'tag', entityId: id });
    return { ok: true };
  });
}
