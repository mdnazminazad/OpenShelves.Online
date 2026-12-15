import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { db, schema } from '../db/client.js';
import { CREDIT_ROLES, type CreditRole } from '../db/schema.js';
import { mediaUrl } from './books.js';
import { slugify } from './slug.js';

const { comics, comicSeries, creators, comicCredits, comicTags, tags } = schema;

/** comics a visitor may see listed: published, not in the trash, and not private */
export const publicComicWhere = () => and(eq(comics.status, 'published'), isNull(comics.deletedAt), inArray(comics.access, ['public', 'registered']));

/** the numeric part of an issue number, for sorting ("12" → 12, "Annual 2" → 2, "" → null) */
export function issueSortOf(issue: string | null | undefined): number | null {
  const m = (issue ?? '').match(/\d+(?:\.\d+)?/);
  return m ? Math.min(99_999_999, Number(m[0])) : null;
}

async function uniqueSlug(table: 'comics' | 'series' | 'creators', base: string, ignoreId?: string) {
  const col = table === 'comics' ? comics : table === 'series' ? comicSeries : creators;
  for (let n = 0; n < 200; n++) {
    const candidate = (n === 0 ? base : `${base}-${n + 1}`).slice(0, table === 'comics' ? 270 : 170);
    const [hit] = await db.select({ id: col.id }).from(col).where(eq(col.slug, candidate)).limit(1);
    if (!hit || hit.id === ignoreId) return candidate;
  }
  return `${base}-${Date.now()}`;
}

/** URL slug for a comic: its title, made unique */
export const uniqueComicSlug = (title: string, ignoreId?: string) => uniqueSlug('comics', slugify(title), ignoreId);

export async function findOrCreateSeries(name: string): Promise<string> {
  const clean = name.replace(/\s+/g, ' ').trim().slice(0, 200);
  const [hit] = await db.select({ id: comicSeries.id }).from(comicSeries).where(eq(comicSeries.name, clean)).limit(1);
  if (hit) return hit.id;
  const id = crypto.randomUUID();
  await db.insert(comicSeries).values({ id, name: clean, slug: await uniqueSlug('series', slugify(clean)) });
  return id;
}

export async function findOrCreateCreator(name: string): Promise<string> {
  const clean = name.replace(/\s+/g, ' ').trim().slice(0, 160);
  const [hit] = await db.select({ id: creators.id }).from(creators).where(eq(creators.name, clean)).limit(1);
  if (hit) return hit.id;
  const id = crypto.randomUUID();
  await db.insert(creators).values({ id, name: clean, slug: await uniqueSlug('creators', slugify(clean)) });
  return id;
}

/** replaces one role's credits on a comic (an empty list clears the role) */
export async function setCredits(comicId: string, role: CreditRole, names: string[]) {
  await db.delete(comicCredits).where(and(eq(comicCredits.comicId, comicId), eq(comicCredits.role, role)));
  const seen = new Set<string>();
  let position = 0;
  for (const raw of names) {
    const name = raw.replace(/\s+/g, ' ').trim();
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    await db.insert(comicCredits).values({ comicId, creatorId: await findOrCreateCreator(name), role, position: position++ });
  }
}

/** replaces a comic's tags */
export async function setTags(comicId: string, names: string[]) {
  await db.delete(comicTags).where(eq(comicTags.comicId, comicId));
  const seen = new Set<string>();
  for (const raw of names) {
    const name = raw.replace(/\s+/g, ' ').trim().slice(0, 60);
    const slug = slugify(name);
    if (!name || seen.has(slug)) continue;
    seen.add(slug);
    let [t] = await db.select({ id: tags.id }).from(tags).where(eq(tags.slug, slug)).limit(1);
    if (!t) {
      const id = crypto.randomUUID();
      await db.insert(tags).values({ id, name, slug }).onDuplicateKeyUpdate({ set: { name } });
      [t] = await db.select({ id: tags.id }).from(tags).where(eq(tags.slug, slug)).limit(1);
    }
    if (t) await db.insert(comicTags).values({ comicId, tagId: t.id }).onDuplicateKeyUpdate({ set: { comicId } });
  }
}

export type ComicRow = typeof comics.$inferSelect;

export interface CreditDto {
  id: string;
  name: string;
  slug: string;
}

/** comics by id (in the given order) with series, people, tags and cover; what both the admin and the public API build on */
export async function loadComics(ids: string[]) {
  if (ids.length === 0) return [];
  const rows = await db
    .select({ comic: comics, series: { id: comicSeries.id, name: comicSeries.name, slug: comicSeries.slug } })
    .from(comics)
    .leftJoin(comicSeries, eq(comicSeries.id, comics.seriesId))
    .where(inArray(comics.id, ids));
  const credits = await db
    .select({ comicId: comicCredits.comicId, role: comicCredits.role, position: comicCredits.position, id: creators.id, name: creators.name, slug: creators.slug })
    .from(comicCredits)
    .innerJoin(creators, eq(creators.id, comicCredits.creatorId))
    .where(inArray(comicCredits.comicId, ids))
    .orderBy(asc(comicCredits.position));
  const tagRows = await db
    .select({ comicId: comicTags.comicId, id: tags.id, name: tags.name, slug: tags.slug })
    .from(comicTags)
    .innerJoin(tags, eq(tags.id, comicTags.tagId))
    .where(inArray(comicTags.comicId, ids))
    .orderBy(asc(tags.name));
  const byId = new Map(rows.map((r) => [r.comic.id, r]));
  return ids
    .map((id) => byId.get(id))
    .filter((r): r is NonNullable<typeof r> => Boolean(r))
    .map(({ comic, series }) => {
      const people = {} as Record<CreditRole, CreditDto[]>;
      for (const role of CREDIT_ROLES) people[role] = credits.filter((c) => c.comicId === comic.id && c.role === role).map((c) => ({ id: c.id, name: c.name, slug: c.slug }));
      return {
        comic,
        series: series?.id ? series : null,
        credits: people,
        tags: tagRows.filter((t) => t.comicId === comic.id).map((t) => ({ id: t.id, name: t.name, slug: t.slug })),
        coverUrl: mediaUrl(comic.coverMediaId),
        coverThumbUrl: mediaUrl(comic.coverMediaId, 'thumb'),
      };
    });
}
export type ComicDto = Awaited<ReturnType<typeof loadComics>>[number];

/**
 * Recomputes which fields still need a person's eyes: anything empty that a comic normally has, and anything read with low
 * confidence that nobody has confirmed. Called after a file is read and after every edit, so the "Needs review" filter is always true.
 */
export async function refreshNeedsReview(comicId: string) {
  const [c] = await db.select().from(comics).where(eq(comics.id, comicId)).limit(1);
  if (!c) return [];
  const rows = await db.select({ role: comicCredits.role }).from(comicCredits).where(eq(comicCredits.comicId, comicId));
  const has = (role: CreditRole) => rows.some((r) => r.role === role);
  const needs: string[] = [];
  if (!has('writer')) needs.push('writer');
  if (!has('artist') && !has('penciler')) needs.push('artist');
  if (!c.publisher) needs.push('publisher');
  if (!c.issueNumber) needs.push('issueNumber');
  if (!c.publishedYear) needs.push('publishedYear');
  if (!c.genre) needs.push('genre');
  if (!c.synopsis) needs.push('synopsis');
  if (!c.coverMediaId) needs.push('cover');
  if (!c.licenseType || !c.rightsConfirmed) needs.push('rights');
  for (const [key, m] of Object.entries(c.fieldMeta ?? {})) if (m.confidence === 'low' && !needs.includes(key)) needs.push(key);
  await db.update(comics).set({ needsReview: needs }).where(eq(comics.id, comicId));
  return needs;
}

/** every distinct person credited as writer, for a one-line display */
export const namesOf = (people: CreditDto[]) => people.map((p) => p.name);
