import { createHash } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { and, asc, desc, eq, inArray, like, or, sql, type SQL } from 'drizzle-orm';
import { zipSync } from 'fflate';
import { z } from 'zod';
import { config } from '../config.js';
import { db, schema } from '../db/client.js';
import { CREDIT_ROLES, type CreditRole } from '../db/schema.js';
import { HttpError, pageSchema, parse } from '../lib/http.js';
import { loadComics, publicComicWhere, type ComicDto } from '../lib/comics.js';
import { signPageToken, verifyPageToken } from '../lib/pageToken.js';
import { likeEscape, slugify } from '../lib/slug.js';
import { applyWatermark } from '../lib/watermark.js';
import { can } from '../rbac.js';
import { storage } from '../storage/index.js';
import { recordSearch, recordView } from '../lib/analytics.js';

const { comics, comicSeries, creators, comicCredits, comicTags, comicPages, comicReads, readerProgress, readerBookmarks, tags } = schema;

const slugRe = /^[a-z0-9-]{1,300}$/;
const slugParam = z.object({ slug: z.string().regex(slugRe) });
const ARTIST_ROLES: CreditRole[] = ['artist', 'penciler', 'inker', 'colorist', 'letterer', 'cover_artist'];
const TOKEN_MS = 45 * 60_000;

const listQuery = pageSchema.extend({
  pageSize: z.coerce.number().int().min(1).max(48).default(12),
  q: z.string().trim().max(120).optional(),
  series: z.string().regex(slugRe).optional(),
  writer: z.string().regex(slugRe).optional(),
  artist: z.string().regex(slugRe).optional(),
  creator: z.string().regex(slugRe).optional(),
  publisher: z.string().trim().max(160).optional(),
  genre: z.string().regex(slugRe).optional(),
  tag: z.string().regex(slugRe).optional(),
  direction: z.enum(['ltr', 'rtl']).optional(),
  language: z.string().trim().max(40).optional(),
  minPages: z.coerce.number().int().min(0).max(100000).optional(),
  maxPages: z.coerce.number().int().min(0).max(100000).optional(),
  sort: z.enum(['newest', 'title', 'popular', 'issue', 'relevance']).optional(),
});

/** a signed-in staff member who may see comics that are not published (to preview them) */
export const isStaff = (req: FastifyRequest) => Boolean(req.admin && !req.admin.pending && can(req.admin.role, 'comics:read'));

const credits = (d: ComicDto) => Object.fromEntries(CREDIT_ROLES.map((r) => [r, d.credits[r].map((p) => ({ name: p.name, slug: p.slug }))])) as Record<CreditRole, Array<{ name: string; slug: string }>>;

const baseOf = (d: ComicDto) => ({
  id: d.comic.id,
  slug: d.comic.slug,
  title: d.comic.title,
  issueNumber: d.comic.issueNumber,
  volume: d.comic.volume,
  storyArc: d.comic.storyArc,
  publisher: d.comic.publisher,
  publishedYear: d.comic.publishedYear,
  publishedMonth: d.comic.publishedMonth,
  genre: d.comic.genre,
  genreSlug: d.comic.genre ? slugify(d.comic.genre) : null,
  language: d.comic.language,
  ageRating: d.comic.ageRating,
  pageCount: d.comic.pageCount,
  readingDirection: d.comic.readingDirection,
  readingMode: d.comic.readingMode,
  access: d.comic.access,
  featured: d.comic.featured,
  coverUrl: d.coverUrl,
  coverThumbUrl: d.coverThumbUrl,
  series: d.series ? { name: d.series.name, slug: d.series.slug } : null,
});
const cardOf = (d: ComicDto) => ({ ...baseOf(d), writers: d.credits.writer.map((p) => ({ name: p.name, slug: p.slug })) });

// one view per visitor per comic per half hour
const seen = new Map<string, number>();
const countView = (ip: string, id: string) => {
  const key = `${ip}|${id}`;
  const now = Date.now();
  if ((seen.get(key) ?? 0) > now - 30 * 60_000) return false;
  if (seen.size > 5000) seen.clear();
  seen.set(key, now);
  return true;
};

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const plain = (s: string | null | undefined, max: number) => (s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const hostOf = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return null;
  }
};

/** may this request read this comic's pages? Staff may read any; others only published comics their access level allows. */
function gate(req: FastifyRequest, comic: typeof comics.$inferSelect | undefined) {
  if (!comic) throw new HttpError(404, 'not_found', 'Comic not found.');
  if (isStaff(req)) return { viewer: 'staff', staff: true, label: `staff ${req.admin!.email}` };
  if (comic.deletedAt || comic.status !== 'published' || comic.access === 'private') throw new HttpError(404, 'not_found', 'Comic not found.');
  if (comic.access === 'registered' && !req.reader) throw new HttpError(401, 'login_required', 'Sign in to read this comic.');
  const guest = createHash('sha256').update(`${req.ip}|${req.headers['user-agent'] ?? ''}`).digest('hex').slice(0, 8);
  return { viewer: req.reader?.id ?? 'guest', staff: false, label: req.reader ? req.reader.email : `guest ${guest}` };
}

const viewerKey = (req: FastifyRequest) => (req.reader ? `r:${req.reader.id}` : `g:${createHash('sha256').update(`${req.ip}|${req.headers['user-agent'] ?? ''}`).digest('hex').slice(0, 32)}`);

export async function comicPublicRoutes(app: FastifyInstance) {
  // comics change the moment an admin edits them: never let a browser or CDN keep an old copy of the data
  app.addHook('onSend', async (_req, reply) => {
    if (!reply.hasHeader('cache-control')) reply.header('Cache-Control', 'no-store');
  });

  const bySlug = async (slug: string) => (await db.select().from(comics).where(eq(comics.slug, slug)).limit(1))[0];

  // ───────────── catalog and filters ─────────────
  app.get('/', async (req, reply) => {
    const q = parse(listQuery, req.query);
    const conds: SQL[] = [publicComicWhere()!];
    let context: { type: string; name: string; slug: string; description: string | null } | null = null;
    const hasCredit = (creatorId: string, roles?: CreditRole[]) =>
      sql`EXISTS (SELECT 1 FROM ${comicCredits} cc WHERE cc.comic_id = ${comics.id} AND cc.creator_id = ${creatorId}${roles ? sql` AND cc.role IN (${sql.join(roles.map((r) => sql`${r}`), sql`, `)})` : sql``})`;

    if (q.series) {
      const [s] = await db.select().from(comicSeries).where(eq(comicSeries.slug, q.series)).limit(1);
      if (!s) return reply.code(404).send({ error: 'not_found', message: 'Series not found.' });
      conds.push(eq(comics.seriesId, s.id));
      context = { type: 'series', name: s.name, slug: s.slug, description: s.description };
    }
    for (const [param, roles, type] of [['writer', ['writer'] as CreditRole[], 'writer'], ['artist', ARTIST_ROLES, 'artist'], ['creator', undefined, 'creator']] as const) {
      const slug = q[param];
      if (!slug) continue;
      const [c] = await db.select().from(creators).where(eq(creators.slug, slug)).limit(1);
      if (!c) return reply.code(404).send({ error: 'not_found', message: 'Person not found.' });
      conds.push(hasCredit(c.id, roles ? [...roles] : undefined));
      context = { type, name: c.name, slug: c.slug, description: c.bio };
    }
    if (q.genre) {
      const rows = await db.selectDistinct({ genre: comics.genre }).from(comics).where(publicComicWhere());
      const name = rows.map((r) => r.genre).find((g): g is string => Boolean(g) && slugify(g!) === q.genre);
      if (!name) return reply.code(404).send({ error: 'not_found', message: 'Genre not found.' });
      conds.push(eq(comics.genre, name));
      context = { type: 'genre', name, slug: q.genre, description: null };
    }
    if (q.tag) {
      const [t] = await db.select().from(tags).where(eq(tags.slug, q.tag)).limit(1);
      if (!t) return reply.code(404).send({ error: 'not_found', message: 'Tag not found.' });
      conds.push(sql`EXISTS (SELECT 1 FROM ${comicTags} ct WHERE ct.comic_id = ${comics.id} AND ct.tag_id = ${t.id})`);
      context = { type: 'tag', name: t.name, slug: t.slug, description: null };
    }
    if (q.publisher) {
      conds.push(eq(comics.publisher, q.publisher));
      context = { type: 'publisher', name: q.publisher, slug: slugify(q.publisher), description: null };
    }
    if (q.direction) conds.push(eq(comics.readingDirection, q.direction));
    if (q.language) conds.push(eq(comics.language, q.language));
    if (q.minPages !== undefined) conds.push(sql`${comics.pageCount} >= ${q.minPages}`);
    if (q.maxPages !== undefined) conds.push(sql`${comics.pageCount} <= ${q.maxPages}`);
    if (q.q) {
      const p = `%${likeEscape(q.q)}%`;
      conds.push(
        or(
          like(comics.title, p),
          like(comics.publisher, p),
          sql`EXISTS (SELECT 1 FROM ${comicSeries} s WHERE s.id = ${comics.seriesId} AND s.name LIKE ${p})`,
          sql`EXISTS (SELECT 1 FROM ${comicCredits} cc JOIN ${creators} c ON c.id = cc.creator_id WHERE cc.comic_id = ${comics.id} AND c.name LIKE ${p})`,
        )!,
      );
    }
    const where = and(...conds);
    const [{ total = 0 } = {}] = await db.select({ total: sql<number>`count(*)`.mapWith(Number) }).from(comics).where(where);
    const sort = q.sort ?? (q.q ? 'relevance' : 'newest');
    const order = sort === 'relevance' && q.q ? [desc(sql`(${comics.title} LIKE ${`${likeEscape(q.q)}%`})`), desc(sql`(${comics.title} LIKE ${`%${likeEscape(q.q)}%`})`), desc(comics.viewCount), asc(comics.id)] : sort === 'title' ? [asc(comics.title)] : sort === 'popular' ? [desc(comics.viewCount), asc(comics.title)] : sort === 'issue' ? [asc(comics.seriesId), asc(comics.issueSort), asc(comics.title)] : [desc(comics.createdAt), asc(comics.id)];
    const rows = await db.select({ id: comics.id }).from(comics).where(where).orderBy(...order).limit(q.pageSize).offset((q.page - 1) * q.pageSize);
    const items = (await loadComics(rows.map((r) => r.id))).map(cardOf);
    if (q.q && q.page === 1) await recordSearch('comics', req.ip, q.q, total);
    const featured = q.page === 1 && !context && !q.q ? (await loadComics((await db.select({ id: comics.id }).from(comics).where(and(publicComicWhere(), eq(comics.featured, true))).orderBy(desc(comics.updatedAt)).limit(6)).map((r) => r.id))).map(cardOf) : [];
    return { items, total, page: q.page, pageSize: q.pageSize, context, featured };
  });

  app.get('/filters', async () => {
    const where = publicComicWhere()!;
    const series = await db.select({ name: comicSeries.name, slug: comicSeries.slug, count: sql<number>`count(${comics.id})`.mapWith(Number) }).from(comics).innerJoin(comicSeries, eq(comicSeries.id, comics.seriesId)).where(where).groupBy(comicSeries.id).orderBy(asc(comicSeries.name));
    const people = (roles: CreditRole[]) =>
      db
        .select({ name: creators.name, slug: creators.slug, count: sql<number>`count(distinct ${comics.id})`.mapWith(Number) })
        .from(comicCredits)
        .innerJoin(comics, eq(comics.id, comicCredits.comicId))
        .innerJoin(creators, eq(creators.id, comicCredits.creatorId))
        .where(and(where, inArray(comicCredits.role, roles)))
        .groupBy(creators.id)
        .orderBy(asc(creators.name));
    const publishers = await db.select({ name: comics.publisher, count: sql<number>`count(*)`.mapWith(Number) }).from(comics).where(and(where, sql`${comics.publisher} is not null`)).groupBy(comics.publisher).orderBy(asc(comics.publisher));
    const genres = await db.select({ name: comics.genre, count: sql<number>`count(*)`.mapWith(Number) }).from(comics).where(and(where, sql`${comics.genre} is not null`)).groupBy(comics.genre).orderBy(asc(comics.genre));
    const languages = await db.select({ name: comics.language }).from(comics).where(where).groupBy(comics.language).orderBy(asc(comics.language));
    return {
      languages: languages.map((l) => l.name),
      series,
      writers: await people(['writer']),
      artists: await people(ARTIST_ROLES),
      publishers: publishers.map((p) => ({ name: p.name!, count: p.count })),
      genres: genres.map((g) => ({ name: g.name!, slug: slugify(g.name!), count: g.count })),
    };
  });

  // ───────────── series and people ─────────────
  app.get('/series/:slug', async (req, reply) => {
    const { slug } = parse(slugParam, req.params);
    const [s] = await db.select().from(comicSeries).where(eq(comicSeries.slug, slug)).limit(1);
    if (!s) return reply.code(404).send({ error: 'not_found', message: 'Series not found.' });
    const ids = await db.select({ id: comics.id }).from(comics).where(and(publicComicWhere(), eq(comics.seriesId, s.id))).orderBy(asc(comics.issueSort), asc(comics.title));
    if (ids.length === 0) return reply.code(404).send({ error: 'not_found', message: 'Series not found.' });
    return { series: { name: s.name, slug: s.slug, description: s.description, issueCount: ids.length }, items: (await loadComics(ids.map((r) => r.id))).map(cardOf) };
  });

  app.get('/creators/:slug', async (req, reply) => {
    const { slug } = parse(slugParam, req.params);
    const [c] = await db.select().from(creators).where(eq(creators.slug, slug)).limit(1);
    if (!c) return reply.code(404).send({ error: 'not_found', message: 'Person not found.' });
    const rows = await db
      .select({ id: comics.id, role: comicCredits.role })
      .from(comicCredits)
      .innerJoin(comics, eq(comics.id, comicCredits.comicId))
      .where(and(publicComicWhere(), eq(comicCredits.creatorId, c.id)))
      .orderBy(desc(comics.createdAt));
    if (rows.length === 0) return reply.code(404).send({ error: 'not_found', message: 'Person not found.' });
    const ids = [...new Set(rows.map((r) => r.id))];
    const roles = new Map<string, CreditRole[]>();
    for (const r of rows) roles.set(r.id, [...(roles.get(r.id) ?? []), r.role]);
    return { creator: { name: c.name, slug: c.slug, bio: c.bio }, items: (await loadComics(ids)).map((d) => ({ ...cardOf(d), roles: roles.get(d.comic.id) ?? [] })) };
  });

  // ───────────── one comic ─────────────
  app.get('/:slug', async (req, reply) => {
    const { slug } = parse(slugParam, req.params);
    const comic = await bySlug(slug);
    const staff = isStaff(req);
    if (!comic || (!staff && (comic.deletedAt || comic.status !== 'published' || comic.access === 'private'))) return reply.code(404).send({ error: 'not_found', message: 'Comic not found.' });
    const [d] = await loadComics([comic.id]);
    if (!d) return reply.code(404).send({ error: 'not_found', message: 'Comic not found.' });
    if (!staff && countView(req.ip, comic.id)) {
      await db.update(comics).set({ viewCount: sql`${comics.viewCount} + 1` }).where(eq(comics.id, comic.id));
      await recordView('comic', comic.id);
    }

    let siblings: { previous: ReturnType<typeof cardOf> | null; next: ReturnType<typeof cardOf> | null } = { previous: null, next: null };
    if (comic.seriesId) {
      const issues = await db.select({ id: comics.id }).from(comics).where(and(publicComicWhere(), eq(comics.seriesId, comic.seriesId))).orderBy(asc(comics.issueSort), asc(comics.title));
      const i = issues.findIndex((r) => r.id === comic.id);
      const near = [issues[i - 1]?.id, issues[i + 1]?.id].filter((x): x is string => Boolean(x));
      const loaded = new Map((await loadComics(near)).map((x) => [x.comic.id, cardOf(x)]));
      siblings = { previous: i > 0 ? (loaded.get(issues[i - 1]!.id) ?? null) : null, next: i >= 0 && i < issues.length - 1 ? (loaded.get(issues[i + 1]!.id) ?? null) : null };
    }
    const preview = comic.status !== 'published' || Boolean(comic.deletedAt) || comic.access === 'private';
    return {
      ...baseOf(d),
      synopsis: d.comic.synopsis,
      characters: d.comic.characters ?? [],
      credits: credits(d),
      tags: d.tags.map((t) => ({ name: t.name, slug: t.slug })),
      copyrightHolder: d.comic.copyrightHolder,
      metaTitle: d.comic.metaTitle,
      metaDescription: d.comic.metaDescription,
      allowDownload: d.comic.allowDownload,
      requiresLogin: d.comic.access === 'registered' && !req.reader,
      canRead: d.comic.pageCount > 0 && (staff || (d.comic.status === 'published' && (d.comic.access === 'public' || (d.comic.access === 'registered' && Boolean(req.reader))))),
      preview,
      status: staff ? d.comic.status : undefined,
      updatedAt: d.comic.updatedAt,
      siblings,
    };
  });

  // ───────────── reading ─────────────
  /** everything the reader needs to start: page sizes (never the images), a signed token for them, and where this reader left off */
  app.get('/:slug/read', async (req) => {
    const { slug } = parse(slugParam, req.params);
    const comic = await bySlug(slug);
    const who = gate(req, comic);
    const c = comic!;
    const pages = await db.select({ n: comicPages.pageNo, w: comicPages.width, h: comicPages.height, spread: comicPages.spread }).from(comicPages).where(eq(comicPages.comicId, c.id)).orderBy(asc(comicPages.pageNo));
    if (pages.length === 0) throw new HttpError(409, 'no_pages', 'This comic has no pages yet.');
    const exp = Date.now() + TOKEN_MS;
    const [d] = await loadComics([c.id]);
    let progress: number | null = null;
    let bookmarks: number[] = [];
    if (req.reader) {
      const [p] = await db.select().from(readerProgress).where(and(eq(readerProgress.readerId, req.reader.id), eq(readerProgress.comicId, c.id))).limit(1);
      progress = p?.page ?? null;
      bookmarks = (await db.select({ page: readerBookmarks.page }).from(readerBookmarks).where(and(eq(readerBookmarks.readerId, req.reader.id), eq(readerBookmarks.comicId, c.id))).orderBy(asc(readerBookmarks.page))).map((b) => b.page);
    }
    return {
      comic: { id: c.id, slug: c.slug, title: c.title, issueNumber: c.issueNumber, volume: c.volume, writers: d ? d.credits.writer.map((p) => p.name) : [], readingDirection: c.readingDirection, readingMode: c.readingMode, pageCount: pages.length, allowDownload: c.allowDownload, watermark: c.watermark, coverUrl: d?.coverUrl ?? null },
      pages,
      token: signPageToken({ c: c.id, v: who.viewer, exp }),
      expiresAt: new Date(exp).toISOString(),
      progress,
      bookmarks,
      signedIn: Boolean(req.reader),
      preview: who.staff && (c.status !== 'published' || Boolean(c.deletedAt)),
    };
  });

  /** a page image. Needs the signed token from /read, is refused when embedded from another site, and is watermarked when the comic says so. */
  app.get('/:slug/pages/:n/:size', { config: { rateLimit: { max: 300, timeWindow: '1 minute' } } }, async (req, reply) => {
    const { slug, n, size } = parse(z.object({ slug: z.string().regex(slugRe), n: z.coerce.number().int().min(1).max(5000), size: z.enum(['thumb', 'std', 'zoom']) }), req.params);
    // hotlinking: another site's page, or a script on another site, cannot pull these
    if (req.headers['sec-fetch-site'] === 'cross-site') throw new HttpError(403, 'forbidden', 'These pages cannot be embedded in other sites.');
    const referer = req.headers.referer;
    if (referer) {
      const allowed = new Set([...config.allowedOrigins.map(hostOf), hostOf(config.APP_URL), req.headers.host ?? null]);
      if (!allowed.has(hostOf(referer))) throw new HttpError(403, 'forbidden', 'These pages cannot be embedded in other sites.');
    }
    const comic = await bySlug(slug);
    const who = gate(req, comic);
    const c = comic!;
    if (!who.staff) {
      const t = verifyPageToken((req.query as { t?: unknown }).t);
      if (!t || t.c !== c.id || t.v !== who.viewer) throw new HttpError(403, 'session_expired', 'The reading session expired. Reload the page.');
    }
    const [page] = await db.select().from(comicPages).where(and(eq(comicPages.comicId, c.id), eq(comicPages.pageNo, n))).limit(1);
    if (!page) throw new HttpError(404, 'not_found', 'Page not found.');
    let body = await storage.get(size === 'thumb' ? page.thumbKey : size === 'zoom' ? page.zoomKey : page.stdKey);
    if (!body) throw new HttpError(404, 'not_found', 'Page not found.');
    const mark = c.watermark && size !== 'thumb';
    if (mark) body = await applyWatermark(body, who.label);
    return reply
      .header('Content-Type', 'image/webp')
      .header('Content-Disposition', `inline; filename="page-${n}.webp"`)
      .header('Cache-Control', mark || c.access !== 'public' ? 'private, no-store' : 'private, max-age=900')
      .header('X-Content-Type-Options', 'nosniff')
      .header('X-Robots-Tag', 'noindex, noimageindex, noarchive')
      .header('Cross-Origin-Resource-Policy', 'same-origin')
      .send(body);
  });

  /** how far this visitor got: saved for a signed-in reader, and counted (anonymously) for the statistics */
  app.post('/:slug/progress', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (req) => {
    const { slug } = parse(slugParam, req.params);
    const { page } = parse(z.object({ page: z.coerce.number().int().min(1).max(5000) }), req.body);
    const comic = await bySlug(slug);
    const who = gate(req, comic);
    const c = comic!;
    const pageNo = Math.min(page, Math.max(1, c.pageCount));
    if (req.reader) {
      await db.insert(readerProgress).values({ readerId: req.reader.id, comicId: c.id, page: pageNo }).onDuplicateKeyUpdate({ set: { page: pageNo, updatedAt: new Date() } });
    }
    if (!who.staff && c.status === 'published') {
      const done = pageNo >= c.pageCount;
      await db
        .insert(comicReads)
        .values({ comicId: c.id, viewerKey: viewerKey(req), maxPage: pageNo, completed: done })
        .onDuplicateKeyUpdate({ set: { maxPage: sql`GREATEST(${comicReads.maxPage}, ${pageNo})`, completed: sql`(${comicReads.completed} OR ${done})`, lastAt: new Date() } });
    }
    return { ok: true };
  });

  const needReader = (req: FastifyRequest) => {
    if (!req.reader) throw new HttpError(401, 'login_required', 'Sign in to save bookmarks.');
    return req.reader;
  };
  app.put('/:slug/bookmarks', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (req) => {
    const reader = needReader(req);
    const { slug } = parse(slugParam, req.params);
    const { page } = parse(z.object({ page: z.coerce.number().int().min(1).max(5000) }), req.body);
    const comic = await bySlug(slug);
    gate(req, comic);
    await db.insert(readerBookmarks).values({ readerId: reader.id, comicId: comic!.id, page }).onDuplicateKeyUpdate({ set: { page } });
    return { ok: true };
  });
  app.delete('/:slug/bookmarks/:page', async (req) => {
    const reader = needReader(req);
    const { slug, page } = parse(z.object({ slug: z.string().regex(slugRe), page: z.coerce.number().int().min(1).max(5000) }), req.params);
    const comic = await bySlug(slug);
    if (comic) await db.delete(readerBookmarks).where(and(eq(readerBookmarks.readerId, reader.id), eq(readerBookmarks.comicId, comic.id), eq(readerBookmarks.page, page)));
    return { ok: true };
  });

  /** only when the admin has switched downloads on for this title: a CBZ made from the reading-size pages (never the original file) */
  app.get('/:slug/download', { config: { rateLimit: { max: 6, timeWindow: '1 hour' } } }, async (req, reply) => {
    const { slug } = parse(slugParam, req.params);
    const comic = await bySlug(slug);
    const who = gate(req, comic);
    const c = comic!;
    if (!c.allowDownload) throw new HttpError(403, 'download_disabled', 'Downloading is not available for this comic.');
    const pages = await db.select().from(comicPages).where(eq(comicPages.comicId, c.id)).orderBy(asc(comicPages.pageNo));
    const files: Record<string, Uint8Array> = {};
    for (const p of pages) {
      let img = await storage.get(p.stdKey);
      if (!img) continue;
      if (c.watermark) img = await applyWatermark(img, who.label);
      files[`${String(p.pageNo).padStart(4, '0')}.webp`] = new Uint8Array(img);
    }
    const zip = Buffer.from(zipSync(files, { level: 0 }));
    return reply
      .header('Content-Type', 'application/vnd.comicbook+zip')
      .header('Content-Disposition', `attachment; filename="${c.slug}.cbz"`)
      .header('Cache-Control', 'private, no-store')
      .header('X-Robots-Tag', 'noindex')
      .send(zip);
  });

  // ───────────── for social previews ─────────────
  app.get('/share/:slug', async (req, reply) => {
    const { slug } = parse(slugParam, req.params);
    const comic = await bySlug(slug);
    if (!comic || comic.deletedAt || comic.status !== 'published' || comic.access === 'private') throw new HttpError(404, 'not_found', 'Comic not found.');
    const [d] = await loadComics([comic.id]);
    const url = `${config.APP_URL}/comics/${comic.slug}`;
    const title = esc(comic.metaTitle || `${comic.title}${d && d.credits.writer.length ? ` by ${d.credits.writer.map((p) => p.name).join(', ')}` : ''} · OpenShelves`);
    const desc = esc(plain(comic.metaDescription || comic.synopsis, 200));
    const image = d?.coverUrl ? esc(`${req.protocol}://${req.headers.host ?? 'localhost'}${d.coverUrl}`) : '';
    reply.header('Content-Type', 'text/html; charset=utf-8').header('Cache-Control', 'public, max-age=300');
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title>
<meta name="description" content="${desc}"><link rel="canonical" href="${esc(url)}">
<meta property="og:type" content="book"><meta property="og:title" content="${title}"><meta property="og:description" content="${desc}"><meta property="og:url" content="${esc(url)}">${image ? `<meta property="og:image" content="${image}">` : ''}
<meta name="twitter:card" content="${image ? 'summary_large_image' : 'summary'}"><meta http-equiv="refresh" content="0; url=${esc(url)}"></head><body><a href="${esc(url)}">${title}</a></body></html>`;
  });
}
