import type { FastifyInstance, FastifyRequest } from 'fastify';
import { and, asc, desc, eq, inArray, like, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema } from '../db/client.js';
import { loadBooks, publicWhere, toPublic } from '../lib/books.js';
import { loadComics, publicComicWhere } from '../lib/comics.js';
import { HttpError, emailSchema, idSchema, parse } from '../lib/http.js';
import { likeEscape, slugify } from '../lib/slug.js';
import { newToken, sendConfirmation } from '../lib/waitlist.js';
import { escapeHtml } from '../lib/mailer.js';

const { books, authors, bookAuthors, categories, tags, bookTags, comics, comicSeries, creators, comicCredits, collections, collectionItems, reviews, waitlist, readers } = schema;

const slugRe = /^[a-z0-9-]{1,300}$/;
const slugParam = z.object({ slug: z.string().regex(slugRe) });

const firstName = (name: string) => name.trim().split(/\s+/)[0]?.slice(0, 40) || 'A reader';

function requireReader(req: FastifyRequest) {
  if (!req.reader) throw new HttpError(401, 'login_required', 'Sign in to do that.');
  return req.reader;
}

async function uniqueCollectionSlug(title: string) {
  const base = slugify(title);
  for (let n = 0; n < 100; n++) {
    const candidate = n === 0 ? base : `${base}-${n + 1}`;
    const [hit] = await db.select({ id: collections.id }).from(collections).where(eq(collections.slug, candidate)).limit(1);
    if (!hit) return candidate;
  }
  return `${base}-${Date.now()}`;
}

/** what one collection holds, ready for the public pages */
export async function collectionContents(collectionId: string) {
  const items = await db.select().from(collectionItems).where(eq(collectionItems.collectionId, collectionId)).orderBy(asc(collectionItems.position));
  const bookIds = items.map((i) => i.bookId).filter((x): x is string => Boolean(x));
  const comicIds = items.map((i) => i.comicId).filter((x): x is string => Boolean(x));
  const liveBooks = new Map((await loadBooks(bookIds)).filter((b) => b.deletedAt === null && (b.status === 'published' || b.status === 'coming_soon')).map((b) => [b.id, { ...toPublic(b), description: null }]));
  const liveComics = new Map(

    (await loadComics(comicIds))
      .filter((c) => c.comic.status === 'published' && !c.comic.deletedAt && c.comic.access !== 'private')
      .map((c) => [c.comic.id, { id: c.comic.id, slug: c.comic.slug, title: c.comic.title, issueNumber: c.comic.issueNumber, coverThumbUrl: c.coverThumbUrl, series: c.series ? { name: c.series.name, slug: c.series.slug } : null }]),
  );
  type Entry = { id: string; note: string | null } & ({ kind: 'book'; book: NonNullable<ReturnType<typeof liveBooks.get>> } | { kind: 'comic'; comic: NonNullable<ReturnType<typeof liveComics.get>> });
  return items.flatMap((i): Entry[] => {
    if (i.bookId && liveBooks.has(i.bookId)) return [{ id: i.id, kind: 'book' as const, note: i.note, book: liveBooks.get(i.bookId)! }];
    if (i.comicId && liveComics.has(i.comicId)) return [{ id: i.id, kind: 'comic' as const, note: i.note, comic: liveComics.get(i.comicId)! }];
    return [];
  });
}

const collectionBody = z.object({
  title: z.string().trim().min(1, 'Give the collection a name.').max(160),
  intro: z.string().trim().max(4000).nullable().optional(),
  status: z.enum(['draft', 'published']).optional(),
});

async function ownCollection(req: FastifyRequest, id: string) {
  const reader = requireReader(req);
  const [c] = await db.select().from(collections).where(and(eq(collections.id, id), eq(collections.ownerReaderId, reader.id))).limit(1);
  if (!c) throw new HttpError(404, 'not_found', 'Collection not found.');
  return c;
}

const reviewBody = z.object({
  rating: z.number().int().min(1, 'Choose 1 to 5 stars.').max(5, 'Choose 1 to 5 stars.'),
  title: z.string().trim().max(120).nullable().optional(),
  body: z.string().trim().max(4000).nullable().optional(),
});

/** Public engagement: search suggestions, filters, collections, reviews and the waitlist */
export async function engageRoutes(app: FastifyInstance) {
  app.addHook('onSend', async (_req, reply) => {
    reply.header('Cache-Control', 'no-store');
  });

  // ───────────── instant suggestions ─────────────
  app.get('/search/suggest', { config: { rateLimit: { max: 90, timeWindow: '1 minute' } } }, async (req) => {
    const { q, scope } = parse(z.object({ q: z.string().trim().min(2).max(80), scope: z.enum(['books', 'comics']).default('books') }), req.query);
    const p = `%${likeEscape(q)}%`;
    const starts = `${likeEscape(q)}%`;
    type Item = { text: string; href: string; hint?: string };
    const groups: Array<{ label: string; items: Item[] }> = [];
    const add = (label: string, items: Item[]) => items.length && groups.push({ label, items });

    if (scope === 'books') {
      const bookRows = await db.select({ id: books.id, title: books.title, slug: books.slug }).from(books).where(and(publicWhere(), like(books.title, p))).orderBy(desc(sql`(${books.title} LIKE ${starts})`), desc(books.viewCount)).limit(5);
      const by = new Map((await loadBooks(bookRows.map((b) => b.id))).map((b) => [b.id, b.authors.map((a) => a.name).join(', ')]));
      add('Books', bookRows.map((b) => ({ text: b.title, href: `/books/${b.slug}`, hint: by.get(b.id) || undefined })));
      const authorRows = await db
        .select({ name: authors.name, slug: authors.slug })
        .from(authors)
        .innerJoin(bookAuthors, eq(bookAuthors.authorId, authors.id))
        .innerJoin(books, and(eq(books.id, bookAuthors.bookId), publicWhere()))
        .where(like(authors.name, p))
        .groupBy(authors.id)
        .limit(4);
      add('Authors', authorRows.filter((a) => a.slug).map((a) => ({ text: a.name, href: `/library/author/${a.slug}` })));
      const catRows = await db.select({ name: categories.name, slug: categories.slug, parentId: categories.parentId }).from(categories).where(like(categories.name, p)).orderBy(asc(categories.name)).limit(5);
      const parents = new Map((await db.select({ id: categories.id, name: categories.name }).from(categories)).map((c) => [c.id, c.name]));
      add('Categories', catRows.filter((c) => !c.parentId).map((c) => ({ text: c.name, href: `/library/category/${c.slug}` })));
      add('Subcategories', catRows.filter((c) => c.parentId).map((c) => ({ text: c.name, href: `/library/category/${c.slug}`, hint: parents.get(c.parentId!) })));
      const tagRows = await db.select({ name: tags.name, slug: tags.slug }).from(tags).innerJoin(bookTags, eq(bookTags.tagId, tags.id)).innerJoin(books, and(eq(books.id, bookTags.bookId), publicWhere())).where(like(tags.name, p)).groupBy(tags.id).limit(4);
      add('Tags', tagRows.map((t) => ({ text: `#${t.name}`, href: `/library/tag/${t.slug}` })));
    } else {
      const comicRows = await db.select({ title: comics.title, slug: comics.slug, issue: comics.issueNumber }).from(comics).where(and(publicComicWhere(), like(comics.title, p))).orderBy(desc(sql`(${comics.title} LIKE ${starts})`), desc(comics.viewCount)).limit(5);
      add('Comics', comicRows.map((c) => ({ text: c.title, href: `/comics/${c.slug}`, hint: c.issue ? `Issue ${c.issue}` : undefined })));
      const seriesRows = await db.select({ name: comicSeries.name, slug: comicSeries.slug }).from(comics).innerJoin(comicSeries, eq(comicSeries.id, comics.seriesId)).where(and(publicComicWhere(), like(comicSeries.name, p))).groupBy(comicSeries.id).limit(4);
      add('Series', seriesRows.map((s) => ({ text: s.name, href: `/comics/series/${s.slug}` })));
      const people = await db.select({ name: creators.name, slug: creators.slug }).from(comicCredits).innerJoin(comics, and(eq(comics.id, comicCredits.comicId), publicComicWhere())).innerJoin(creators, eq(creators.id, comicCredits.creatorId)).where(like(creators.name, p)).groupBy(creators.id).limit(4);
      add('Creators', people.map((c) => ({ text: c.name, href: `/comics/creator/${c.slug}` })));
      const genreRows = await db.selectDistinct({ genre: comics.genre }).from(comics).where(and(publicComicWhere(), like(comics.genre, p))).limit(4);
      add('Genres', genreRows.filter((g): g is { genre: string } => Boolean(g.genre)).map((g) => ({ text: g.genre, href: `/comics/genre/${slugify(g.genre)}` })));
    }
    return { groups };
  });

  /** what the library's filters can offer: only things that exist */
  app.get('/books/facets', async () => {
    const where = publicWhere()!;
    const languages = await db.select({ name: books.language }).from(books).where(where).groupBy(books.language).orderBy(asc(books.language));
    const formatRows = await db.select({ formats: books.formats, level: books.readingLevel }).from(books).where(where);
    const formats = new Set<string>();
    const levels = new Set<string>();
    for (const r of formatRows) {
      for (const f of r.formats ?? []) formats.add(f);
      if (r.level) levels.add(r.level);
    }
    const [{ maxPages = 0 } = {}] = await db.select({ maxPages: sql<number>`coalesce(max(${books.pages}), 0)`.mapWith(Number) }).from(books).where(where);
    return { languages: languages.map((l) => l.name), formats: [...formats], levels: [...levels], maxPages };
  });

  // ───────────── collections ─────────────
  app.get('/collections', async () => {
    const rows = await db.select().from(collections).where(eq(collections.status, 'published')).orderBy(desc(collections.updatedAt)).limit(60);
    const owners = new Map((await db.select({ id: readers.id, name: readers.name }).from(readers).where(inArray(readers.id, rows.map((r) => r.ownerReaderId).filter((x): x is string => Boolean(x))))).map((r) => [r.id, firstName(r.name)]));
    const out = [];
    for (const c of rows) {
      const contents = await collectionContents(c.id);
      if (contents.length === 0) continue; // an empty shelf is not worth a page
      out.push({
        slug: c.slug,
        title: c.title,
        intro: c.intro,
        by: c.ownerReaderId ? (owners.get(c.ownerReaderId) ?? 'A reader') : 'OpenShelves',
        count: contents.length,
        covers: contents.slice(0, 4).map((i) => (i.kind === 'book' ? i.book.thumbUrl : i.comic.coverThumbUrl)),
      });
    }
    return { items: out };
  });

  app.get('/collections/:slug', async (req, reply) => {
    const { slug } = parse(slugParam, req.params);
    const [c] = await db.select().from(collections).where(eq(collections.slug, slug)).limit(1);
    // an owner may preview their own draft; everyone else only sees a published one
    const mine = Boolean(c?.ownerReaderId && req.reader?.id === c.ownerReaderId);
    if (!c || (c.status !== 'published' && !mine)) return reply.code(404).send({ error: 'not_found', message: 'Collection not found.' });
    const [owner] = c.ownerReaderId ? await db.select({ name: readers.name }).from(readers).where(eq(readers.id, c.ownerReaderId)).limit(1) : [];
    return { collection: { id: c.id, slug: c.slug, title: c.title, intro: c.intro, status: c.status, by: owner ? firstName(owner.name) : 'OpenShelves', mine, updatedAt: c.updatedAt }, items: await collectionContents(c.id) };
  });

  // a signed-in reader's own collections
  app.get('/account/collections', async (req) => {
    const reader = requireReader(req);
    const rows = await db.select().from(collections).where(eq(collections.ownerReaderId, reader.id)).orderBy(desc(collections.updatedAt));
    const items = rows.length ? await db.select().from(collectionItems).where(inArray(collectionItems.collectionId, rows.map((r) => r.id))) : [];
    return {
      items: rows.map((c) => ({
        id: c.id,
        slug: c.slug,
        title: c.title,
        intro: c.intro,
        status: c.status,
        bookIds: items.filter((i) => i.collectionId === c.id && i.bookId).map((i) => i.bookId!),
        comicIds: items.filter((i) => i.collectionId === c.id && i.comicId).map((i) => i.comicId!),
      })),
    };
  });

  app.post('/account/collections', { config: { rateLimit: { max: 20, timeWindow: '1 hour' } } }, async (req, reply) => {
    const reader = requireReader(req);
    const body = parse(collectionBody, req.body);
    const [{ n = 0 } = {}] = await db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(collections).where(eq(collections.ownerReaderId, reader.id));
    if (n >= 30) throw new HttpError(409, 'too_many', 'You can keep up to 30 collections.');
    const id = crypto.randomUUID();
    await db.insert(collections).values({ id, slug: await uniqueCollectionSlug(body.title), title: body.title, intro: body.intro ?? null, status: body.status ?? 'draft', ownerReaderId: reader.id });
    return reply.code(201).send({ id });
  });

  app.patch('/account/collections/:id', async (req) => {
    const { id } = parse(z.object({ id: idSchema }), req.params);
    const c = await ownCollection(req, id);
    const body = parse(collectionBody.partial(), req.body);
    if (c.status === 'hidden' && body.status === 'published') throw new HttpError(403, 'hidden', 'A moderator hid this collection, so it cannot be published again.');
    await db.update(collections).set({ ...(body.title ? { title: body.title } : {}), ...(body.intro !== undefined ? { intro: body.intro } : {}), ...(body.status && c.status !== 'hidden' ? { status: body.status } : {}) }).where(eq(collections.id, id));
    return { ok: true };
  });

  app.delete('/account/collections/:id', async (req) => {
    const { id } = parse(z.object({ id: idSchema }), req.params);
    await ownCollection(req, id);
    await db.delete(collections).where(eq(collections.id, id));
    return { ok: true };
  });

  app.put('/account/collections/:id/items', async (req) => {
    const { id } = parse(z.object({ id: idSchema }), req.params);
    await ownCollection(req, id);
    const body = parse(z.object({ bookId: idSchema.optional(), comicId: idSchema.optional(), note: z.string().trim().max(300).nullable().optional() }).refine((b) => Boolean(b.bookId) !== Boolean(b.comicId), 'Choose one book or one comic.'), req.body);
    const [{ n = 0 } = {}] = await db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(collectionItems).where(eq(collectionItems.collectionId, id));
    if (n >= 100) throw new HttpError(409, 'too_many', 'A collection holds up to 100 items.');
    const exists = body.bookId
      ? await db.select({ id: books.id }).from(books).where(and(eq(books.id, body.bookId), publicWhere())).limit(1)
      : await db.select({ id: comics.id }).from(comics).where(and(eq(comics.id, body.comicId!), publicComicWhere())).limit(1);
    if (!exists.length) throw new HttpError(404, 'not_found', 'That title is not in the library.');
    await db.insert(collectionItems).ignore().values({ collectionId: id, bookId: body.bookId ?? null, comicId: body.comicId ?? null, note: body.note ?? null, position: n });
    await db.update(collections).set({ updatedAt: new Date() }).where(eq(collections.id, id));
    return { ok: true };
  });

  app.delete('/account/collections/:id/items/:itemId', async (req) => {
    const { id, itemId } = parse(z.object({ id: idSchema, itemId: idSchema }), req.params);
    await ownCollection(req, id);
    await db.delete(collectionItems).where(and(eq(collectionItems.id, itemId), eq(collectionItems.collectionId, id)));
    return { ok: true };
  });

  // ───────────── ratings and reviews ─────────────
  async function target(kind: 'books' | 'comics', slug: string) {
    if (kind === 'books') {
      const [b] = await db.select({ id: books.id }).from(books).where(and(publicWhere(), eq(books.slug, slug))).limit(1);
      if (!b) throw new HttpError(404, 'not_found', 'Book not found.');
      return { col: reviews.bookId, id: b.id, key: { bookId: b.id } };
    }
    const [c] = await db.select({ id: comics.id }).from(comics).where(and(publicComicWhere(), eq(comics.slug, slug))).limit(1);
    if (!c) throw new HttpError(404, 'not_found', 'Comic not found.');
    return { col: reviews.comicId, id: c.id, key: { comicId: c.id } };
  }

  for (const kind of ['books', 'comics'] as const) {
    app.get(`/${kind}/:slug/reviews`, async (req) => {
      const { slug } = parse(slugParam, req.params);
      const t = await target(kind, slug);
      const rows = await db
        .select({ r: reviews, name: readers.name })
        .from(reviews)
        .innerJoin(readers, eq(readers.id, reviews.readerId))
        .where(and(eq(t.col, t.id), eq(reviews.status, 'published')))
        .orderBy(desc(reviews.createdAt))
        .limit(100);
      const distribution = [0, 0, 0, 0, 0];
      for (const { r } of rows) distribution[r.rating - 1]!++;
      const count = rows.length;
      const average = count ? Math.round((rows.reduce((n, { r }) => n + r.rating, 0) / count) * 10) / 10 : null;
      const [mine] = req.reader ? await db.select().from(reviews).where(and(eq(t.col, t.id), eq(reviews.readerId, req.reader.id))).limit(1) : [];
      return {
        summary: { average, count, distribution },
        items: rows.filter(({ r }) => Boolean(r.title || r.body)).map(({ r, name }) => ({ id: r.id, rating: r.rating, title: r.title, body: r.body, by: firstName(name), createdAt: r.createdAt, mine: r.readerId === req.reader?.id })),
        mine: mine ? { rating: mine.rating, title: mine.title, body: mine.body, status: mine.status } : null,
      };
    });

    app.put(`/${kind}/:slug/reviews/mine`, { config: { rateLimit: { max: 20, timeWindow: '1 hour' } } }, async (req) => {
      const reader = requireReader(req);
      const { slug } = parse(slugParam, req.params);
      const body = parse(reviewBody, req.body);
      const t = await target(kind, slug);
      const [existing] = await db.select().from(reviews).where(and(eq(t.col, t.id), eq(reviews.readerId, reader.id))).limit(1);
      const values = { rating: body.rating, title: body.title || null, body: body.body || null };
      if (existing) await db.update(reviews).set(values).where(eq(reviews.id, existing.id));
      else await db.insert(reviews).values({ ...values, ...t.key, readerId: reader.id });
      return { ok: true, status: existing?.status ?? 'published' };
    });

    app.delete(`/${kind}/:slug/reviews/mine`, async (req) => {
      const reader = requireReader(req);
      const { slug } = parse(slugParam, req.params);
      const t = await target(kind, slug);
      await db.delete(reviews).where(and(eq(t.col, t.id), eq(reviews.readerId, reader.id)));
      return { ok: true };
    });
  }

  app.post('/reviews/:id/report', { config: { rateLimit: { max: 20, timeWindow: '1 hour' } } }, async (req) => {
    requireReader(req);
    const { id } = parse(z.object({ id: idSchema }), req.params);
    await db.update(reviews).set({ reports: sql`${reviews.reports} + 1`, updatedAt: sql`${reviews.updatedAt}` }).where(and(eq(reviews.id, id), eq(reviews.status, 'published')));
    return { ok: true };
  });

  // ───────────── "tell me when" ─────────────
  app.post('/notify', { config: { rateLimit: { max: 10, timeWindow: '1 hour' } } }, async (req, reply) => {
    const body = parse(
      z
        .object({
          email: emailSchema,
          bookSlug: z.string().regex(slugRe).optional(),
          seriesSlug: z.string().regex(slugRe).optional(),
          newsletter: z.boolean().optional(),
          /** a hidden field real visitors never fill in */
          website: z.string().max(200).optional(),
        })
        .refine((b) => [b.bookSlug, b.seriesSlug, b.newsletter].filter(Boolean).length === 1, 'Choose what to be told about.'),
      req.body,
    );
    if (body.website) return { ok: true }; // a bot filled the trap field: pretend it worked
    let row: { kind: 'book' | 'series' | 'newsletter'; scopeKey: string; bookId: string | null; seriesId: string | null; what: string };
    if (body.bookSlug) {
      const [b] = await db.select({ id: books.id, title: books.title }).from(books).where(and(publicWhere(), eq(books.slug, body.bookSlug))).limit(1);
      if (!b) throw new HttpError(404, 'not_found', 'Book not found.');
      row = { kind: 'book', scopeKey: b.id, bookId: b.id, seriesId: null, what: `“${b.title}”` };
    } else if (body.seriesSlug) {
      const [s] = await db.select({ id: comicSeries.id, name: comicSeries.name }).from(comicSeries).where(eq(comicSeries.slug, body.seriesSlug)).limit(1);
      if (!s) throw new HttpError(404, 'not_found', 'Series not found.');
      row = { kind: 'series', scopeKey: s.id, bookId: null, seriesId: s.id, what: `the next issue of ${s.name}` };
    } else row = { kind: 'newsletter', scopeKey: 'newsletter', bookId: null, seriesId: null, what: 'OpenShelves news' };

    const [dupe] = await db.select({ id: waitlist.id }).from(waitlist).where(and(eq(waitlist.email, body.email), eq(waitlist.scopeKey, row.scopeKey))).limit(1);
    if (!dupe) {
      const token = newToken();
      await db.insert(waitlist).values({ email: body.email, kind: row.kind, scopeKey: row.scopeKey, bookId: row.bookId, seriesId: row.seriesId, token });
      void sendConfirmation({ email: body.email, token, kind: row.kind }, row.what, req.log);
    }
    // the same answer whether or not the address was already on the list, so nobody can probe who has signed up
    return reply.code(201).send({ ok: true });
  });

  app.get('/notify/unsubscribe', async (req, reply) => {
    const { token } = parse(z.object({ token: z.string().regex(/^[a-f0-9]{48}$/) }), req.query);
    await db.delete(waitlist).where(eq(waitlist.token, token));
    reply.header('Content-Type', 'text/html; charset=utf-8').header('X-Robots-Tag', 'noindex');
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Unsubscribed · OpenShelves</title></head><body style="font-family:system-ui,sans-serif;max-width:32rem;margin:15vh auto;padding:0 1rem;text-align:center"><h1>You are unsubscribed</h1><p>We will not email you about this again.</p><p><a href="/">${escapeHtml('Back to OpenShelves')}</a></p></body></html>`;
  });
}
