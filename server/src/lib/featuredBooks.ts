import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { db, schema } from '../db/client.js';
import { loadBooks, publicWhere, toPublic } from './books.js';
import { inCategory } from './categories.js';
import type { HomepageContent } from './homepage.js';

const { books, categories } = schema;

/**
 * The books for the homepage's featured section, as public cards: chosen by hand, or by a rule
 * (the library's Featured list, newest, most viewed, highest rated, or a category). Only books the
 * public can see are returned, so a draft or deleted book never leaks into the homepage.
 */
export async function resolveFeaturedBooks(featured: HomepageContent['featured']) {
  const cfg = featured ?? { mode: 'newest' as const, ids: [], categorySlug: null, limit: 6 };
  let ids: string[] = [];

  if (cfg.mode === 'manual') {
    if (cfg.ids.length) {
      const visible = await db.select({ id: books.id }).from(books).where(and(publicWhere(), inArray(books.id, cfg.ids)));
      const ok = new Set(visible.map((v) => v.id));
      ids = cfg.ids.filter((i) => ok.has(i)).slice(0, cfg.limit);
    }
  } else {
    const base = [publicWhere()!];
    if (cfg.mode === 'category') {
      if (!cfg.categorySlug) return [];
      const [c] = await db.select({ id: categories.id }).from(categories).where(eq(categories.slug, cfg.categorySlug)).limit(1);
      if (!c) return [];
      base.push(inCategory(c.id));
    }
    if (cfg.mode === 'featured') base.push(eq(books.featured, true));
    const order = {
      featured: [asc(sql`${books.featuredPosition} IS NULL`), asc(books.featuredPosition), desc(books.createdAt)],
      newest: [desc(books.createdAt)],
      category: [desc(books.createdAt)],
      most_viewed: [desc(books.viewCount), desc(books.createdAt)],
      top_rated: [desc(sql`${books.rating} IS NOT NULL`), desc(books.rating), desc(books.viewCount)],
    }[cfg.mode];
    const rows = await db.select({ id: books.id }).from(books).where(and(...base)).orderBy(...order, asc(books.id)).limit(cfg.limit);
    ids = rows.map((r) => r.id);
  }
  return (await loadBooks(ids)).map((b) => ({ ...toPublic(b), description: null }));
}
