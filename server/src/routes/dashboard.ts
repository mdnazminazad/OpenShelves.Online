import type { FastifyInstance } from 'fastify';
import { and, desc, eq, gte, isNotNull, isNull, like, or, sql, type SQL } from 'drizzle-orm';
import type { MySqlTable } from 'drizzle-orm/mysql-core';
import { z } from 'zod';
import { db, schema } from '../db/client.js';
import { parse } from '../lib/http.js';
import { likeEscape } from '../lib/slug.js';
import { requireAuth, requirePermission } from '../plugins/auth.js';
import { can } from '../rbac.js';
import { loadBooks } from './books.js';

const { books, authors, categories, users, activityLog } = schema;

const count = (table: MySqlTable, where?: SQL) =>
  db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(table).where(where).then((r) => r[0]?.n ?? 0);

const activityQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  entityType: z.string().max(40).optional(),
  userId: z.string().uuid().optional(),
});

const activityRows = (where: SQL | undefined, limit: number, offset = 0) =>
  db
    .select({
      id: activityLog.id,
      action: activityLog.action,
      summary: activityLog.summary,
      entityType: activityLog.entityType,
      entityId: activityLog.entityId,
      createdAt: activityLog.createdAt,
      userName: users.name,
    })
    .from(activityLog)
    .leftJoin(users, eq(users.id, activityLog.userId))
    .where(where)
    .orderBy(desc(activityLog.id))
    .limit(limit)
    .offset(offset);

export async function dashboardRoutes(app: FastifyInstance) {
  app.get('/dashboard', { preHandler: requireAuth }, async (req) => {
    const role = req.admin!.role;
    const startOfMonth = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1));
    const live = isNull(books.deletedAt);
    const thirtyDaysAgo = new Date(Date.now() - 30 * 86_400_000);

    const [totalBooks, booksThisMonth, featuredBooks, publishedBooks, draftBooks, trashedBooks, comingSoonBooks, categoryCount, authorCount, activeUsers] = await Promise.all([
      count(books, live),
      count(books, and(live, gte(books.createdAt, startOfMonth))),
      count(books, and(live, eq(books.featured, true))),
      count(books, and(live, eq(books.status, 'published'))),
      count(books, and(live, eq(books.status, 'draft'))),
      count(books, isNotNull(books.deletedAt)),
      count(books, and(live, eq(books.status, 'coming_soon'))),
      count(categories),
      count(authors),
      count(users, and(eq(users.status, 'active'), gte(users.lastLoginAt, thirtyDaysAgo))),
    ]);

    const additions = await db.select({ id: books.id }).from(books).where(live).orderBy(desc(books.createdAt)).limit(5);
    const edits = await db
      .select({ id: books.id })
      .from(books)
      .where(and(live, sql`${books.updatedAt} > ${books.createdAt} + INTERVAL 1 MINUTE`))
      .orderBy(desc(books.updatedAt))
      .limit(5);
    const activity = can(role, 'activity:view') ? await activityRows(undefined, 8) : [];

    return {
      stats: { totalBooks, booksThisMonth, featuredBooks, publishedBooks, draftBooks, trashedBooks, comingSoonBooks, categories: categoryCount, authors: authorCount, activeUsers },
      recentAdditions: await loadBooks(additions.map((r) => r.id)),
      recentEdits: await loadBooks(edits.map((r) => r.id)),
      recentActivity: activity,
    };
  });

  /** one box that searches every library record: books, authors and categories */
  app.get('/search', { preHandler: requirePermission('books:read') }, async (req) => {
    const { q } = parse(z.object({ q: z.string().trim().min(1).max(120) }), req.query);
    const pattern = `%${likeEscape(q)}%`;
    const bookRows = await db
      .select({ id: books.id })
      .from(books)
      .where(and(isNull(books.deletedAt), or(like(books.title, pattern), like(books.isbn, pattern), sql`EXISTS (SELECT 1 FROM ${schema.bookAuthors} ba INNER JOIN ${authors} a ON a.id = ba.author_id WHERE ba.book_id = ${books.id} AND a.name LIKE ${pattern})`)))
      .orderBy(desc(books.updatedAt))
      .limit(6);
    const [authorRows, categoryRows] = await Promise.all([
      db.select({ id: authors.id, name: authors.name }).from(authors).where(like(authors.name, pattern)).limit(5),
      db.select({ id: categories.id, name: categories.name }).from(categories).where(like(categories.name, pattern)).limit(5),
    ]);
    return { books: await loadBooks(bookRows.map((r) => r.id)), authors: authorRows, categories: categoryRows };
  });

  app.get('/activity', { preHandler: requirePermission('activity:view') }, async (req) => {
    const q = parse(activityQuery, req.query);
    const where = and(q.entityType ? eq(activityLog.entityType, q.entityType) : undefined, q.userId ? eq(activityLog.userId, q.userId) : undefined);
    const total = await count(activityLog, where);
    return { items: await activityRows(where, q.pageSize, (q.page - 1) * q.pageSize), total, page: q.page, pageSize: q.pageSize };
  });
}
