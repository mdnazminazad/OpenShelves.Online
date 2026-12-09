import { eq, isNull } from 'drizzle-orm';
import { db, schema } from '../db/client.js';
import { slugify } from './slug.js';

/** a free author slug for `name` (ignoring the author being renamed) */
export async function uniqueAuthorSlug(name: string, ignoreId?: string) {
  const base = slugify(name);
  for (let n = 0; n < 100; n++) {
    const candidate = n === 0 ? base : `${base}-${n + 1}`;
    const [hit] = await db.select({ id: schema.authors.id }).from(schema.authors).where(eq(schema.authors.slug, candidate)).limit(1);
    if (!hit || hit.id === ignoreId) return candidate;
  }
  return `${base}-${Date.now()}`;
}

/** Authors created before slugs existed get theirs. Safe to run repeatedly. */
export async function ensureAuthorSlugs() {
  const rows = await db.select({ id: schema.authors.id, name: schema.authors.name }).from(schema.authors).where(isNull(schema.authors.slug));
  for (const r of rows) await db.update(schema.authors).set({ slug: await uniqueAuthorSlug(r.name, r.id) }).where(eq(schema.authors.id, r.id));
  return rows.length;
}
