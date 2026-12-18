import { sql } from 'drizzle-orm';
import { db, schema } from '../db/client.js';

const today = () => new Date().toISOString().slice(0, 10);

/** adds one to today's view count for a book or comic; never lets a counting problem break the page */
export async function recordView(kind: 'book' | 'comic', itemId: string) {
  try {
    await db
      .insert(schema.dailyViews)
      .values({ day: today(), kind, itemId, views: 1 })
      .onDuplicateKeyUpdate({ set: { views: sql`${schema.dailyViews.views} + 1` } });
  } catch {
    /* analytics only */
  }
}

const recentSearch = new Map<string, number>();

/** remembers a search (once a minute per visitor and words) with how many results it found */
export async function recordSearch(scope: 'books' | 'comics', ip: string, query: string, results: number) {
  const q = query.trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 160);
  if (q.length < 2) return;
  const key = `${ip}|${scope}|${q}`;
  const now = Date.now();
  if ((recentSearch.get(key) ?? 0) > now - 60_000) return;
  if (recentSearch.size > 5000) recentSearch.clear();
  recentSearch.set(key, now);
  try {
    await db.insert(schema.searchQueries).values({ scope, query: q, results });
  } catch {
    /* analytics only */
  }
}
