import { eq, sql } from 'drizzle-orm';
import { config } from '../config.js';
import { db, schema } from '../db/client.js';
import { publicWhere } from './books.js';
import { publicComicWhere } from './comics.js';

const { books, authors, bookAuthors, categories, tags, bookTags, comics, comicSeries, comicCredits, creators, collections } = schema;

export interface SitemapEntry {
  loc: string;
  lastmod?: string;
  /** cover images on the page, for image search */
  images?: Array<{ loc: string; title: string }>;
}

const MAX_URLS = 45_000; // a sitemap file may hold 50,000; stay well under

export const xmlEscape = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!);

export function renderSitemap(entries: SitemapEntry[]): string {
  const withImages = entries.some((e) => e.images?.length);
  const rows = entries.slice(0, MAX_URLS).map((e) => {
    const images = (e.images ?? []).slice(0, 10).map((i) => `<image:image><image:loc>${xmlEscape(i.loc)}</image:loc><image:title>${xmlEscape(i.title)}</image:title></image:image>`).join('');
    return `  <url><loc>${xmlEscape(e.loc)}</loc>${e.lastmod ? `<lastmod>${e.lastmod}</lastmod>` : ''}${images}</url>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"${withImages ? ' xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"' : ''}>\n${rows.join('\n')}\n</urlset>\n`;
}

/**
 * Every page worth indexing, and nothing else: the home page and the two catalogues, each published book and comic (with its
 * cover), and the category, tag, author, series and creator pages that actually have something on them (an empty list page
 * is a "soft 404" that only hurts). Covers are listed only when the API and the site share one address, because an image
 * must be on the same site as the page that shows it.
 */
export async function loadSitemapEntries(): Promise<SitemapEntry[]> {
  const base = config.APP_URL.replace(/\/$/, '');
  const sameOrigin = Boolean(config.SITE_DIR);
  const cover = (mediaId: string | null, title: string) => (sameOrigin && mediaId ? [{ loc: `${base}/api/v1/media/${mediaId}/full`, title: `Cover of ${title}` }] : []);

  const bookRows = await db.select({ slug: books.slug, title: books.title, updatedAt: books.updatedAt, media: books.coverMediaId }).from(books).where(publicWhere());
  // a parent's page lists its sub-categories' books, so it counts as having something on it
  const cats = await db
    .selectDistinct({ slug: categories.slug })
    .from(categories)
    .innerJoin(books, sql`${books.categoryId} = ${categories.id} OR ${books.categoryId} IN (SELECT c.id FROM ${categories} c WHERE c.parent_id = ${categories.id})`)
    .where(publicWhere());
  const tagRows = await db.selectDistinct({ slug: tags.slug }).from(tags).innerJoin(bookTags, eq(bookTags.tagId, tags.id)).innerJoin(books, eq(books.id, bookTags.bookId)).where(publicWhere());
  const authorRows = await db.selectDistinct({ slug: authors.slug }).from(authors).innerJoin(bookAuthors, eq(bookAuthors.authorId, authors.id)).innerJoin(books, eq(books.id, bookAuthors.bookId)).where(publicWhere());

  const comicWhere = publicComicWhere();
  const comicRows = await db.select({ slug: comics.slug, title: comics.title, updatedAt: comics.updatedAt, media: comics.coverMediaId }).from(comics).where(comicWhere);
  const seriesRows = await db.selectDistinct({ slug: comicSeries.slug }).from(comics).innerJoin(comicSeries, eq(comicSeries.id, comics.seriesId)).where(comicWhere);
  const creatorRows = await db.selectDistinct({ slug: creators.slug }).from(comicCredits).innerJoin(comics, eq(comics.id, comicCredits.comicId)).innerJoin(creators, eq(creators.id, comicCredits.creatorId)).where(comicWhere);

  const shelves = await db
    .select({ slug: collections.slug, updatedAt: collections.updatedAt })
    .from(collections)
    .where(sql`${collections.status} = 'published' AND EXISTS (SELECT 1 FROM collection_items ci WHERE ci.collection_id = ${collections.id})`);

  const newest = [...bookRows.map((b) => b.updatedAt), ...comicRows.map((c) => c.updatedAt)].sort((a, b) => b.getTime() - a.getTime())[0];
  const day = (d: Date) => d.toISOString().slice(0, 10);

  return [
    { loc: `${base}/`, ...(newest ? { lastmod: day(newest) } : {}) },
    { loc: `${base}/library`, ...(newest ? { lastmod: day(newest) } : {}) },
    ...(comicRows.length ? [{ loc: `${base}/comics` }] : []),
    ...bookRows.map((b) => ({ loc: `${base}/books/${b.slug}`, lastmod: day(b.updatedAt), images: cover(b.media, b.title) })),
    ...cats.map((c) => ({ loc: `${base}/library/category/${c.slug}` })),
    ...tagRows.map((t) => ({ loc: `${base}/library/tag/${t.slug}` })),
    ...authorRows.filter((a) => a.slug).map((a) => ({ loc: `${base}/library/author/${a.slug}` })),
    ...(shelves.length ? [{ loc: `${base}/collections` }] : []),
    ...shelves.map((c) => ({ loc: `${base}/collections/${c.slug}`, lastmod: day(c.updatedAt) })),
    ...comicRows.map((c) => ({ loc: `${base}/comics/${c.slug}`, lastmod: day(c.updatedAt), images: cover(c.media, c.title) })),
    ...seriesRows.map((s) => ({ loc: `${base}/comics/series/${s.slug}` })),
    ...creatorRows.map((s) => ({ loc: `${base}/comics/creator/${s.slug}` })),
  ];
}

export const sitemapXml = async () => renderSitemap(await loadSitemapEntries());
