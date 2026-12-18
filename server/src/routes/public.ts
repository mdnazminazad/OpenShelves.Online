import type { FastifyInstance } from 'fastify';
import { and, asc, desc, eq, like, or, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { config } from '../config.js';
import { db, schema } from '../db/client.js';
import { loadBooks, publicWhere, relatedBookIds, toPublic } from '../lib/books.js';
import { sitemapXml } from '../lib/sitemap.js';
import { HttpError, pageSchema, parse } from '../lib/http.js';
import { likeEscape } from '../lib/slug.js';
import { liveVisuals } from '../lib/visualStore.js';
import { inCategory } from '../lib/categories.js';
import { storage } from '../storage/index.js';
import { recordSearch, recordView } from '../lib/analytics.js';

const { books, authors, bookAuthors, categories, tags, bookTags, bookFiles } = schema;

/** The public site's read-only API: only published (or coming-soon) books that are not in the trash. */

const listQuery = pageSchema.extend({
  pageSize: z.coerce.number().int().min(1).max(48).default(12),
  q: z.string().trim().max(120).optional(),
  category: z.string().regex(/^[a-z0-9-]{1,120}$/).optional(),
  tag: z.string().regex(/^[a-z0-9-]{1,120}$/).optional(),
  author: z.string().regex(/^[a-z0-9-]{1,200}$/).optional(),
  format: z.enum(['physical', 'ebook', 'audiobook']).optional(),
  level: z.enum(['beginner', 'intermediate', 'advanced']).optional(),
  language: z.string().trim().max(40).optional(),
  minPages: z.coerce.number().int().min(0).max(100000).optional(),
  maxPages: z.coerce.number().int().min(0).max(100000).optional(),
  sort: z.enum(['newest', 'title', 'popular', 'author', 'relevance']).optional(),
});

// one view per visitor per book per half hour
const seen = new Map<string, number>();
const countView = (ip: string, bookId: string) => {
  const key = `${ip}|${bookId}`;
  const now = Date.now();
  if ((seen.get(key) ?? 0) > now - 30 * 60_000) return false;
  if (seen.size > 5000) seen.clear();
  seen.set(key, now);
  return true;
};

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const plain = (s: string | null | undefined, max: number) => (s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

export async function publicRoutes(app: FastifyInstance) {
  // book data changes the moment an admin edits it: never let a browser or CDN keep an old copy
  app.addHook('onSend', async (_req, reply) => {
    if (!reply.hasHeader('cache-control')) reply.header('Cache-Control', 'no-store');
  });

  app.get('/books', async (req, reply) => {
    const q = parse(listQuery, req.query);
    const conds: SQL[] = [publicWhere()!];
    let context: { type: 'category' | 'tag' | 'author'; name: string; slug: string; description: string | null } | null = null;

    if (q.category) {
      const [c] = await db.select().from(categories).where(eq(categories.slug, q.category)).limit(1);
      if (!c) return reply.code(404).send({ error: 'not_found', message: 'Category not found.' });
      conds.push(inCategory(c.id));
      context = { type: 'category', name: c.name, slug: c.slug, description: c.description };
    }
    if (q.tag) {
      const [t] = await db.select().from(tags).where(eq(tags.slug, q.tag)).limit(1);
      if (!t) return reply.code(404).send({ error: 'not_found', message: 'Tag not found.' });
      conds.push(sql`EXISTS (SELECT 1 FROM ${bookTags} bt WHERE bt.book_id = ${books.id} AND bt.tag_id = ${t.id})`);
      context = { type: 'tag', name: t.name, slug: t.slug, description: null };
    }
    if (q.author) {
      const [a] = await db.select().from(authors).where(eq(authors.slug, q.author)).limit(1);
      if (!a) return reply.code(404).send({ error: 'not_found', message: 'Author not found.' });
      conds.push(sql`EXISTS (SELECT 1 FROM ${bookAuthors} ba WHERE ba.book_id = ${books.id} AND ba.author_id = ${a.id})`);
      context = { type: 'author', name: a.name, slug: a.slug ?? '', description: a.bio };
    }
    if (q.q) {
      const pattern = `%${likeEscape(q.q)}%`;
      conds.push(
        or(
          like(books.title, pattern),
          like(books.shortDescription, pattern),
          like(books.isbn, pattern),
          like(books.publisher, pattern),
          sql`EXISTS (SELECT 1 FROM ${bookAuthors} ba INNER JOIN ${authors} a ON a.id = ba.author_id WHERE ba.book_id = ${books.id} AND a.name LIKE ${pattern})`,
          sql`EXISTS (SELECT 1 FROM ${categories} c WHERE c.id = ${books.categoryId} AND c.name LIKE ${pattern})`,
          sql`EXISTS (SELECT 1 FROM ${bookTags} bt INNER JOIN ${tags} t ON t.id = bt.tag_id WHERE bt.book_id = ${books.id} AND t.name LIKE ${pattern})`,
        )!,
      );
    }
    if (q.format) conds.push(sql`JSON_CONTAINS(${books.formats}, JSON_QUOTE(${q.format}))`);
    if (q.level) conds.push(eq(books.readingLevel, q.level));
    if (q.language) conds.push(eq(books.language, q.language));
    if (q.minPages !== undefined) conds.push(sql`${books.pages} >= ${q.minPages}`);
    if (q.maxPages !== undefined) conds.push(sql`${books.pages} <= ${q.maxPages}`);
    const where = and(...conds);
    const sort = q.sort ?? (q.q ? 'relevance' : 'newest'); // a search with no chosen order lists the best matches first
    const order = {
      relevance: q.q
        ? [desc(sql`(${books.title} LIKE ${`${likeEscape(q.q)}%`})`), desc(sql`(${books.title} LIKE ${`%${likeEscape(q.q)}%`})`), desc(books.viewCount), asc(books.id)]
        : [desc(books.createdAt), asc(books.id)],
      newest: [desc(books.createdAt), asc(books.id)],
      title: [asc(books.title), asc(books.id)],
      popular: [desc(books.viewCount), desc(books.createdAt)],
      author: [asc(sql`(SELECT MIN(a.name) FROM ${bookAuthors} ba INNER JOIN ${authors} a ON a.id = ba.author_id WHERE ba.book_id = ${books.id})`), asc(books.id)],
    }[sort];
    const [{ total = 0 } = {}] = await db.select({ total: sql<number>`count(*)`.mapWith(Number) }).from(books).where(where);
    const rows = await db
      .select({ id: books.id })
      .from(books)
      .where(where)
      .orderBy(...order)
      .limit(q.pageSize)
      .offset((q.page - 1) * q.pageSize);
    const items = (await loadBooks(rows.map((r) => r.id))).map((b) => ({ ...toPublic(b), description: null })); // cards don't need the long text
    if (q.q && q.page === 1) await recordSearch('books', req.ip, q.q, total);
    return { items, total, page: q.page, pageSize: q.pageSize, pages: Math.max(1, Math.ceil(total / q.pageSize)), context };
  });

  app.get('/featured', async () => {
    const rows = await db
      .select({ id: books.id })
      .from(books)
      .where(and(publicWhere(), eq(books.featured, true)))
      .orderBy(asc(sql`${books.featuredPosition} IS NULL`), asc(books.featuredPosition), asc(books.createdAt))
      .limit(24);
    return { items: (await loadBooks(rows.map((r) => r.id))).map((b) => ({ ...toPublic(b), description: null })) };
  });

  app.get('/books/:slug', async (req, reply) => {
    const { slug } = parse(z.object({ slug: z.string().regex(/^[a-z0-9-]{1,300}$/) }), req.params);
    const [row] = await db.select({ id: books.id }).from(books).where(and(publicWhere(), eq(books.slug, slug))).limit(1);
    if (!row) return reply.code(404).send({ error: 'not_found', message: 'Book not found.' });
    const [book] = await loadBooks([row.id]);
    if (countView(req.ip, row.id)) {
      await db.update(books).set({ viewCount: sql`${books.viewCount} + 1`, updatedAt: sql`${books.updatedAt}` }).where(eq(books.id, row.id));
      await recordView('book', row.id);
    }
    const related = await loadBooks(await relatedBookIds(book!));
    return { book: toPublic(book!), related: related.map((b) => ({ ...toPublic(b), description: null })) };
  });

  // ---- browse by taxonomy ----
  app.get('/categories', async (req) => {
    // the home page lists every top-level category, even one with no books yet (?all=1); browsing lists only the stocked ones
    const all = (req.query as { all?: string }).all === '1';
    const rows = await db
      .select({ id: categories.id, parentId: categories.parentId, name: categories.name, slug: categories.slug, description: categories.description, books: sql<number>`count(${books.id})`.mapWith(Number) })
      .from(categories)
      .leftJoin(books, and(eq(books.categoryId, categories.id), publicWhere()))
      .groupBy(categories.id)
      .orderBy(asc(categories.name));
    // a parent counts its sub-categories' books too, and is followed by the ones that have any
    const items = rows
      .filter((r) => !r.parentId)
      .flatMap(({ id, parentId: _, ...top }) => {
        const children = rows.filter((r) => r.parentId === id && r.books > 0);
        const books = top.books + children.reduce((n, c) => n + c.books, 0);
        const parent = { name: top.name, slug: top.slug };
        return books || all ? [{ ...top, books, parent: null }, ...children.map(({ id: _id, parentId: _p, ...c }) => ({ ...c, parent }))] : [];
      });
    return { items };
  });

  app.get('/tags', async () => {
    const rows = await db
      .select({ name: tags.name, slug: tags.slug, books: sql<number>`count(${books.id})`.mapWith(Number) })
      .from(tags)
      .innerJoin(bookTags, eq(bookTags.tagId, tags.id))
      .innerJoin(books, and(eq(books.id, bookTags.bookId), publicWhere()))
      .groupBy(tags.id)
      .orderBy(desc(sql`count(${books.id})`), asc(tags.name))
      .limit(100);
    return { items: rows };
  });

  app.get('/authors', async () => {
    const rows = await db
      .select({ name: authors.name, slug: authors.slug, books: sql<number>`count(${books.id})`.mapWith(Number) })
      .from(authors)
      .innerJoin(bookAuthors, eq(bookAuthors.authorId, authors.id))
      .innerJoin(books, and(eq(books.id, bookAuthors.bookId), publicWhere()))
      .groupBy(authors.id)
      .orderBy(asc(authors.name))
      .limit(500);
    return { items: rows };
  });

  // ---- sample chapters and audio ----
  app.get('/files/:id', async (req, reply) => {
    const { id } = parse(z.object({ id: z.string().uuid() }), req.params);
    const [row] = await db
      .select({ file: bookFiles })
      .from(bookFiles)
      .innerJoin(books, eq(books.id, bookFiles.bookId))
      .where(and(eq(bookFiles.id, id), publicWhere()))
      .limit(1);
    const body = row ? await storage.get(row.file.storageKey) : null;
    if (!row || !body) return reply.code(404).send({ error: 'not_found', message: 'Not found.' });
    const name = (row.file.originalName ?? `${row.file.label}.${row.file.mime === 'application/pdf' ? 'pdf' : 'audio'}`).replace(/[^\w.\- ]+/g, '_');
    reply
      .header('Content-Type', row.file.mime)
      .header('Content-Disposition', `inline; filename="${name}"`)
      .header('X-Content-Type-Options', 'nosniff')
      .header('Cross-Origin-Resource-Policy', 'cross-origin')
      .header('Accept-Ranges', 'bytes')
      .header('Cache-Control', 'public, max-age=300');
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
    if (range && (range[1] || range[2])) {
      const start = range[1] ? Number(range[1]) : Math.max(0, body.length - Number(range[2]));
      const end = range[1] && range[2] ? Math.min(Number(range[2]), body.length - 1) : body.length - 1;
      if (start > end || start >= body.length) return reply.code(416).header('Content-Range', `bytes */${body.length}`).send();
      return reply.code(206).header('Content-Range', `bytes ${start}-${end}/${body.length}`).send(body.subarray(start, end + 1));
    }
    return reply.send(body);
  });

  // ---- homepage visuals ----
  app.get('/visuals', async (_req, reply) => {
    reply.header('Cache-Control', 'public, max-age=10');
    return liveVisuals();
  });

  // ---- for search engines and social previews ----
  /** Link previews (Facebook, X, WhatsApp, Slack…) don't run JavaScript, so share this URL: it carries the book's tags and sends people on to the site */
  app.get('/share/book/:slug', async (req, reply) => {
    const { slug } = parse(z.object({ slug: z.string().regex(/^[a-z0-9-]{1,300}$/) }), req.params);
    const [row] = await db.select({ id: books.id }).from(books).where(and(publicWhere(), eq(books.slug, slug))).limit(1);
    if (!row) throw new HttpError(404, 'not_found', 'Book not found.');
    const [b] = await loadBooks([row.id]);
    const book = toPublic(b!);
    const url = `${config.APP_URL}/books/${book.slug}`;
    const title = esc(book.metaTitle || `${book.title}${book.authors.length ? ` by ${book.authors.map((a) => a.name).join(', ')}` : ''} · OpenShelves`);
    const desc = esc(plain(book.metaDescription || book.shortDescription || book.description, 200));
    const image = book.coverUrl ? esc(`${requestOrigin(req.headers['x-forwarded-proto'], req.headers.host)}${book.coverUrl}`) : '';
    reply.header('Content-Type', 'text/html; charset=utf-8').header('Cache-Control', 'public, max-age=300');
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title>
<meta name="description" content="${desc}"><link rel="canonical" href="${esc(url)}">
<meta property="og:type" content="book"><meta property="og:title" content="${title}"><meta property="og:description" content="${desc}"><meta property="og:url" content="${esc(url)}">${image ? `<meta property="og:image" content="${image}">` : ''}
<meta name="twitter:card" content="${image ? 'summary_large_image' : 'summary'}"><meta http-equiv="refresh" content="0; url=${esc(url)}"></head><body><a href="${esc(url)}">${title}</a></body></html>`;
  });

  app.get('/sitemap.xml', async (_req, reply) => {
    reply.header('Content-Type', 'application/xml; charset=utf-8').header('Cache-Control', 'public, max-age=900');
    return sitemapXml();
  });
}

function requestOrigin(proto: string | string[] | undefined, host: string | undefined) {
  const p = (Array.isArray(proto) ? proto[0] : proto) ?? (config.isProd ? 'https' : 'http');
  return `${p}://${host ?? 'localhost'}`;
}
