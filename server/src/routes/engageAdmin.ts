import type { FastifyInstance } from 'fastify';
import { and, asc, desc, eq, gte, inArray, like, or, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema } from '../db/client.js';
import { audit } from '../lib/audit.js';
import { HttpError, idSchema, pageSchema, parse } from '../lib/http.js';
import { likeEscape, slugify } from '../lib/slug.js';
import { requirePermission } from '../plugins/auth.js';

const { books, comics, collections, collectionItems, reviews, readers, waitlist, comicSeries, searchQueries, dailyViews, comicReads } = schema;

const idParam = z.object({ id: idSchema });
const csv = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""').replace(/^([=+\-@])/, "'$1")}"`;

async function uniqueSlug(title: string, ignoreId?: string) {
  const base = slugify(title);
  for (let n = 0; n < 100; n++) {
    const candidate = n === 0 ? base : `${base}-${n + 1}`;
    const [hit] = await db.select({ id: collections.id }).from(collections).where(eq(collections.slug, candidate)).limit(1);
    if (!hit || hit.id === ignoreId) return candidate;
  }
  return `${base}-${Date.now()}`;
}

const itemsBody = z
  .array(z.object({ bookId: idSchema.nullable().optional(), comicId: idSchema.nullable().optional(), note: z.string().trim().max(300).nullable().optional() }).refine((i) => Boolean(i.bookId) !== Boolean(i.comicId), 'Each item is one book or one comic.'))
  .max(100);

const collectionBody = z.object({
  title: z.string().trim().min(1, 'Give the collection a name.').max(160),
  intro: z.string().trim().max(4000).nullable(),
  status: z.enum(['draft', 'published', 'hidden']),
  items: itemsBody,
});

/** Admin side of collections, reviews, the waitlist and the analytics */
export async function engageAdminRoutes(app: FastifyInstance) {
  const manage = requirePermission('books:update');

  // ───────────── collections ─────────────
  async function describe(id: string) {
    const [c] = await db.select().from(collections).where(eq(collections.id, id)).limit(1);
    if (!c) throw new HttpError(404, 'not_found', 'Collection not found.');
    const items = await db
      .select({ id: collectionItems.id, bookId: collectionItems.bookId, comicId: collectionItems.comicId, note: collectionItems.note, bookTitle: books.title, comicTitle: comics.title })
      .from(collectionItems)
      .leftJoin(books, eq(books.id, collectionItems.bookId))
      .leftJoin(comics, eq(comics.id, collectionItems.comicId))
      .where(eq(collectionItems.collectionId, id))
      .orderBy(asc(collectionItems.position));
    const [owner] = c.ownerReaderId ? await db.select({ name: readers.name, email: readers.email }).from(readers).where(eq(readers.id, c.ownerReaderId)).limit(1) : [];
    return { id: c.id, slug: c.slug, title: c.title, intro: c.intro, status: c.status, owner: owner ?? null, updatedAt: c.updatedAt, items: items.map((i) => ({ id: i.id, kind: i.bookId ? ('book' as const) : ('comic' as const), itemId: (i.bookId ?? i.comicId)!, title: i.bookTitle ?? i.comicTitle ?? 'Removed title', note: i.note })) };
  }

  app.get('/collections', { preHandler: requirePermission('books:read') }, async () => {
    const rows = await db
      .select({ c: collections, items: sql<number>`(SELECT count(*) FROM ${collectionItems} ci WHERE ci.collection_id = ${collections.id})`.mapWith(Number), owner: readers.name })
      .from(collections)
      .leftJoin(readers, eq(readers.id, collections.ownerReaderId))
      .orderBy(desc(collections.updatedAt))
      .limit(300);
    return { items: rows.map((r) => ({ id: r.c.id, slug: r.c.slug, title: r.c.title, status: r.c.status, items: r.items, owner: r.owner, updatedAt: r.c.updatedAt })) };
  });

  app.get('/collections/:id', { preHandler: requirePermission('books:read') }, async (req) => describe(parse(idParam, req.params).id));

  async function save(id: string, body: z.infer<typeof collectionBody>) {
    await db.update(collections).set({ title: body.title, intro: body.intro, status: body.status, slug: await uniqueSlug(body.title, id) }).where(eq(collections.id, id));
    await db.delete(collectionItems).where(eq(collectionItems.collectionId, id));
    const seen = new Set<string>();
    const rows = body.items.filter((i) => {
      const key = `${i.bookId ?? ''}|${i.comicId ?? ''}`;
      return !seen.has(key) && seen.add(key);
    });
    if (rows.length) await db.insert(collectionItems).values(rows.map((i, position) => ({ collectionId: id, bookId: i.bookId ?? null, comicId: i.comicId ?? null, note: i.note || null, position })));
  }

  app.post('/collections', { preHandler: manage }, async (req, reply) => {
    const body = parse(collectionBody, req.body);
    const id = crypto.randomUUID();
    await db.insert(collections).values({ id, slug: await uniqueSlug(body.title), title: body.title, intro: body.intro, status: body.status, createdBy: req.admin!.id });
    await save(id, body).catch(async (err) => {
      await db.delete(collections).where(eq(collections.id, id));
      throw err;
    });
    await audit(req, { action: 'collection_created', summary: `Created the collection “${body.title}”`, entityType: 'collection', entityId: id });
    return reply.code(201).send(await describe(id));
  });

  app.patch('/collections/:id', { preHandler: manage }, async (req) => {
    const { id } = parse(idParam, req.params);
    await describe(id);
    const body = parse(collectionBody, req.body);
    await save(id, body);
    await audit(req, { action: 'collection_updated', summary: `Edited the collection “${body.title}”`, entityType: 'collection', entityId: id });
    return describe(id);
  });

  app.delete('/collections/:id', { preHandler: requirePermission('books:delete') }, async (req) => {
    const { id } = parse(idParam, req.params);
    const c = await describe(id);
    await db.delete(collections).where(eq(collections.id, id));
    await audit(req, { action: 'collection_deleted', summary: `Deleted the collection “${c.title}”`, entityType: 'collection', entityId: id });
    return { ok: true };
  });

  /** books and comics to pick from when building a collection */
  app.get('/collections-picker', { preHandler: requirePermission('books:read') }, async (req) => {
    const { q } = parse(z.object({ q: z.string().trim().min(1).max(80) }), req.query);
    const p = `%${likeEscape(q)}%`;
    const [b, c] = await Promise.all([
      db.select({ id: books.id, title: books.title }).from(books).where(and(sql`${books.deletedAt} IS NULL`, inArray(books.status, ['published', 'coming_soon']), like(books.title, p))).orderBy(asc(books.title)).limit(8),
      db.select({ id: comics.id, title: comics.title }).from(comics).where(and(sql`${comics.deletedAt} IS NULL`, eq(comics.status, 'published'), like(comics.title, p))).orderBy(asc(comics.title)).limit(8),
    ]);
    return { items: [...b.map((x) => ({ kind: 'book' as const, ...x })), ...c.map((x) => ({ kind: 'comic' as const, ...x }))] };
  });

  // ───────────── reviews ─────────────
  app.get('/reviews', { preHandler: requirePermission('books:read') }, async (req) => {
    const q = parse(pageSchema.extend({ status: z.enum(['all', 'published', 'hidden', 'reported']).default('all'), q: z.string().trim().max(120).optional() }), req.query);
    const conds: SQL[] = [];
    if (q.status === 'published' || q.status === 'hidden') conds.push(eq(reviews.status, q.status));
    if (q.status === 'reported') conds.push(sql`${reviews.reports} > 0`);
    if (q.q) {
      const p = `%${likeEscape(q.q)}%`;
      conds.push(or(like(reviews.body, p), like(reviews.title, p), like(readers.name, p), like(books.title, p), like(comics.title, p))!);
    }
    const where = conds.length ? and(...conds) : undefined;
    const base = db.select({ r: reviews, name: readers.name, email: readers.email, bookTitle: books.title, comicTitle: comics.title }).from(reviews).innerJoin(readers, eq(readers.id, reviews.readerId)).leftJoin(books, eq(books.id, reviews.bookId)).leftJoin(comics, eq(comics.id, reviews.comicId));
    const [{ total = 0 } = {}] = await db.select({ total: sql<number>`count(*)`.mapWith(Number) }).from(reviews).innerJoin(readers, eq(readers.id, reviews.readerId)).leftJoin(books, eq(books.id, reviews.bookId)).leftJoin(comics, eq(comics.id, reviews.comicId)).where(where);
    const rows = await base.where(where).orderBy(desc(sql`${reviews.reports} > 0`), desc(reviews.createdAt)).limit(q.pageSize).offset((q.page - 1) * q.pageSize);
    return {
      items: rows.map(({ r, name, email, bookTitle, comicTitle }) => ({ id: r.id, rating: r.rating, title: r.title, body: r.body, status: r.status, reports: r.reports, reader: name, email, subject: bookTitle ?? comicTitle ?? 'Removed title', kind: r.bookId ? 'book' : 'comic', createdAt: r.createdAt })),
      total,
      page: q.page,
      pageSize: q.pageSize,
    };
  });

  app.patch('/reviews/:id', { preHandler: manage }, async (req) => {
    const { id } = parse(idParam, req.params);
    const body = parse(z.object({ status: z.enum(['published', 'hidden']) }), req.body);
    await db.update(reviews).set({ status: body.status, ...(body.status === 'published' ? { reports: 0 } : {}) }).where(eq(reviews.id, id));
    await audit(req, { action: body.status === 'hidden' ? 'review_hidden' : 'review_restored', summary: `${body.status === 'hidden' ? 'Hid' : 'Restored'} a review`, entityType: 'review', entityId: id });
    return { ok: true };
  });

  app.delete('/reviews/:id', { preHandler: manage }, async (req) => {
    const { id } = parse(idParam, req.params);
    await db.delete(reviews).where(eq(reviews.id, id));
    await audit(req, { action: 'review_deleted', summary: 'Deleted a review', entityType: 'review', entityId: id });
    return { ok: true };
  });

  /** hide or restore a reader's collection from the public pages */
  app.patch('/collections/:id/moderate', { preHandler: manage }, async (req) => {
    const { id } = parse(idParam, req.params);
    const body = parse(z.object({ status: z.enum(['published', 'hidden']) }), req.body);
    await db.update(collections).set({ status: body.status }).where(eq(collections.id, id));
    return { ok: true };
  });

  // ───────────── waitlist ─────────────
  const waitQuery = pageSchema.extend({ kind: z.enum(['all', 'book', 'series', 'newsletter']).default('all') });
  const waitRows = (kind: string, limit: number, offset: number) =>
    db
      .select({ w: waitlist, book: books.title, series: comicSeries.name })
      .from(waitlist)
      .leftJoin(books, eq(books.id, waitlist.bookId))
      .leftJoin(comicSeries, eq(comicSeries.id, waitlist.seriesId))
      .where(kind === 'all' ? undefined : eq(waitlist.kind, kind as 'book'))
      .orderBy(desc(waitlist.createdAt))
      .limit(limit)
      .offset(offset);

  app.get('/waitlist', { preHandler: manage }, async (req) => {
    const q = parse(waitQuery, req.query);
    const [{ total = 0 } = {}] = await db.select({ total: sql<number>`count(*)`.mapWith(Number) }).from(waitlist).where(q.kind === 'all' ? undefined : eq(waitlist.kind, q.kind));
    const rows = await waitRows(q.kind, q.pageSize, (q.page - 1) * q.pageSize);
    const counts = await db.select({ kind: waitlist.kind, n: sql<number>`count(*)`.mapWith(Number) }).from(waitlist).groupBy(waitlist.kind);
    return {
      items: rows.map(({ w, book, series }) => ({ id: w.id, email: w.email, kind: w.kind, what: w.kind === 'book' ? (book ?? 'Removed book') : w.kind === 'series' ? (series ?? 'Removed series') : 'Newsletter', notifiedAt: w.notifiedAt, createdAt: w.createdAt })),
      total,
      page: q.page,
      pageSize: q.pageSize,
      counts: Object.fromEntries(counts.map((c) => [c.kind, c.n])),
    };
  });

  app.get('/waitlist/export', { preHandler: manage }, async (req, reply) => {
    const q = parse(z.object({ kind: waitQuery.shape.kind }), req.query);
    const rows = await waitRows(q.kind, 50_000, 0);
    reply.header('Content-Type', 'text/csv; charset=utf-8').header('Content-Disposition', 'attachment; filename="waitlist.csv"');
    return ['email,kind,waiting for,signed up,notified', ...rows.map(({ w, book, series }) => [w.email, w.kind, w.kind === 'book' ? book : w.kind === 'series' ? series : 'newsletter', w.createdAt.toISOString(), w.notifiedAt?.toISOString() ?? ''].map(csv).join(','))].join('\n');
  });

  app.delete('/waitlist/:id', { preHandler: manage }, async (req) => {
    const { id } = parse(idParam, req.params);
    await db.delete(waitlist).where(eq(waitlist.id, id));
    return { ok: true };
  });

  // ───────────── analytics ─────────────
  app.get('/analytics', { preHandler: requirePermission('activity:view') }, async (req) => {
    const { days } = parse(z.object({ days: z.coerce.number().int().refine((d) => d === 7 || d === 30, 'Choose 7 or 30 days.').default(7) }), req.query);
    const since = new Date(Date.now() - days * 86_400_000);
    const sinceDay = since.toISOString().slice(0, 10);

    const topOf = async (kind: 'book' | 'comic') =>
      db
        .select({ id: dailyViews.itemId, views: sql<number>`sum(${dailyViews.views})`.mapWith(Number) })
        .from(dailyViews)
        .where(and(eq(dailyViews.kind, kind), gte(dailyViews.day, sinceDay)))
        .groupBy(dailyViews.itemId)
        .orderBy(desc(sql`sum(${dailyViews.views})`))
        .limit(10);
    const [topBooks, topComics] = await Promise.all([topOf('book'), topOf('comic')]);
    const titles = new Map<string, string>();
    for (const r of topBooks.length ? await db.select({ id: books.id, title: books.title }).from(books).where(inArray(books.id, topBooks.map((t) => t.id))) : []) titles.set(r.id, r.title);
    for (const r of topComics.length ? await db.select({ id: comics.id, title: comics.title }).from(comics).where(inArray(comics.id, topComics.map((t) => t.id))) : []) titles.set(r.id, r.title);

    const searches = await db
      .select({ query: searchQueries.query, scope: searchQueries.scope, times: sql<number>`count(*)`.mapWith(Number), results: sql<number>`max(${searchQueries.results})`.mapWith(Number) })
      .from(searchQueries)
      .where(gte(searchQueries.createdAt, since))
      .groupBy(searchQueries.query, searchQueries.scope)
      .orderBy(desc(sql`count(*)`))
      .limit(15);
    const zero = await db
      .select({ query: searchQueries.query, scope: searchQueries.scope, times: sql<number>`count(*)`.mapWith(Number) })
      .from(searchQueries)
      .where(and(gte(searchQueries.createdAt, since), eq(searchQueries.results, 0)))
      .groupBy(searchQueries.query, searchQueries.scope)
      .orderBy(desc(sql`count(*)`))
      .limit(15);
    const [{ total = 0 } = {}] = await db.select({ total: sql<number>`count(*)`.mapWith(Number) }).from(searchQueries).where(gte(searchQueries.createdAt, since));
    const [{ zeroTotal = 0 } = {}] = await db.select({ zeroTotal: sql<number>`count(*)`.mapWith(Number) }).from(searchQueries).where(and(gte(searchQueries.createdAt, since), eq(searchQueries.results, 0)));

    const completion = await db
      .select({ id: comics.id, title: comics.title, issue: comics.issueNumber, series: comicSeries.name, pages: comics.pageCount, readers: sql<number>`count(*)`.mapWith(Number), completed: sql<number>`coalesce(sum(${comicReads.completed}), 0)`.mapWith(Number), avgMax: sql<number>`coalesce(avg(${comicReads.maxPage}), 0)`.mapWith(Number) })
      .from(comicReads)
      .innerJoin(comics, eq(comics.id, comicReads.comicId))
      .leftJoin(comicSeries, eq(comicSeries.id, comics.seriesId))
      .where(gte(comicReads.lastAt, since))
      .groupBy(comics.id)
      .orderBy(desc(sql`count(*)`))
      .limit(30);

    const [{ views = 0 } = {}] = await db.select({ views: sql<number>`coalesce(sum(${dailyViews.views}), 0)`.mapWith(Number) }).from(dailyViews).where(gte(dailyViews.day, sinceDay));
    return {
      days,
      totals: { views, searches: total, zeroResultSearches: zeroTotal },
      topBooks: topBooks.map((t) => ({ id: t.id, title: titles.get(t.id) ?? 'Removed book', views: t.views })),
      topComics: topComics.map((t) => ({ id: t.id, title: titles.get(t.id) ?? 'Removed comic', views: t.views })),
      searches,
      zeroResults: zero,
      completion: completion.map((c) => ({ id: c.id, title: c.title, issue: c.issue, series: c.series, pages: c.pages, readers: c.readers, completed: c.completed, rate: c.readers ? c.completed / c.readers : 0, avgPage: Math.round(c.avgMax * 10) / 10 })),
    };
  });
}
