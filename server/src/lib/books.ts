import { and, asc, desc, eq, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/mysql-core';
import { db, schema } from '../db/client.js';

const { books, authors, bookAuthors, categories, users, tags, bookTags, bookLinks, bookFiles, bookDocuments } = schema;
const parents = alias(categories, 'parent_category');

export const mediaUrl = (id: string | null, variant: 'full' | 'thumb' = 'full') => (id ? `/api/v1/media/${id}/${variant}` : null);
export const fileUrl = (id: string) => `/api/v1/files/${id}`;

/** books the public can see: published or coming soon, and not in the trash */
export const publicWhere = () => and(inArray(books.status, ['published', 'coming_soon']), isNull(books.deletedAt));

export type BookDto = Awaited<ReturnType<typeof loadBooks>>[number];

/** Books by id (in the given order) with authors, tags, category, cover, links, files and editor */
export async function loadBooks(ids: string[]) {
  if (ids.length === 0) return [];
  const rows = await db
    .select({ book: books, category: { id: categories.id, name: categories.name, slug: categories.slug }, parent: { name: parents.name, slug: parents.slug }, updater: { name: users.name } })
    .from(books)
    .leftJoin(categories, eq(categories.id, books.categoryId))
    .leftJoin(parents, eq(parents.id, categories.parentId))
    .leftJoin(users, eq(users.id, books.updatedBy))
    .where(inArray(books.id, ids));
  const [authorLinks, tagLinks, links, files, sources] = await Promise.all([
    db
      .select({ bookId: bookAuthors.bookId, id: authors.id, name: authors.name, slug: authors.slug, position: bookAuthors.position })
      .from(bookAuthors)
      .innerJoin(authors, eq(authors.id, bookAuthors.authorId))
      .where(inArray(bookAuthors.bookId, ids))
      .orderBy(asc(bookAuthors.position)),
    db
      .select({ bookId: bookTags.bookId, id: tags.id, name: tags.name, slug: tags.slug })
      .from(bookTags)
      .innerJoin(tags, eq(tags.id, bookTags.tagId))
      .where(inArray(bookTags.bookId, ids))
      .orderBy(asc(tags.name)),
    db.select().from(bookLinks).where(inArray(bookLinks.bookId, ids)).orderBy(asc(bookLinks.position)),
    db.select().from(bookFiles).where(inArray(bookFiles.bookId, ids)).orderBy(asc(bookFiles.position), asc(bookFiles.createdAt)),
    db.select({ id: bookDocuments.id, bookId: bookDocuments.bookId, status: bookDocuments.status, name: bookDocuments.originalName, bytes: bookDocuments.bytes, hasSource: sql<number>`(${bookDocuments.storageKey} IS NOT NULL)`.mapWith(Number), result: bookDocuments.result }).from(bookDocuments).where(inArray(bookDocuments.bookId, ids)),
  ]);
  const byId = new Map(rows.map((r) => [r.book.id, r]));
  return ids.flatMap((id) => {
    const r = byId.get(id);
    if (!r) return [];
    return [
      {
        ...r.book,
        formats: r.book.formats ?? [],
        category: r.category?.id ? { ...r.category, parent: r.parent?.slug ? { name: r.parent.name!, slug: r.parent.slug } : null } : null,
        authors: authorLinks.filter((l) => l.bookId === id).map((l) => ({ id: l.id, name: l.name, slug: l.slug })),
        tags: tagLinks.filter((l) => l.bookId === id).map((l) => ({ id: l.id, name: l.name, slug: l.slug })),
        links: links.filter((l) => l.bookId === id).map((l) => ({ id: l.id, kind: l.kind, label: l.label, url: l.url })),
        files: files
          .filter((f) => f.bookId === id)
          .map((f) => ({ id: f.id, kind: f.kind, label: f.label, mime: f.mime, bytes: f.bytes, originalName: f.originalName, url: fileUrl(f.id) })),
        sourceDocument: ((s) => (s ? { id: s.id, name: s.name, bytes: s.bytes, hasSource: Boolean(s.hasSource), needsReview: ((s.result as { lowConfidence?: string[]; missing?: string[] } | null)?.lowConfidence?.length ?? 0) + ((s.result as { missing?: string[] } | null)?.missing?.length ?? 0) > 0 } : null))(sources.find((x) => x.bookId === id)),
        coverUrl: mediaUrl(r.book.coverMediaId),
        thumbUrl: mediaUrl(r.book.coverMediaId, 'thumb'),
        updatedByName: r.updater?.name ?? null,
      },
    ];
  });
}

/**
 * What the public site gets for a book. The public API and the admin's "preview" both use this one
 * function, so a preview shows exactly what visitors will see.
 */
export function toPublic(b: BookDto) {
  return {
    id: b.id,
    slug: b.slug,
    title: b.title,
    shortDescription: b.shortDescription,
    description: b.description,
    authors: b.authors.map((a) => ({ name: a.name, slug: a.slug })),
    category: b.category ? { name: b.category.name, slug: b.category.slug, parent: b.category.parent } : null,
    tags: b.tags.map((t) => ({ name: t.name, slug: t.slug })),
    language: b.language,
    publisher: b.publisher,
    publishedYear: b.publishedYear,
    isbn: b.isbn,
    pages: b.pages,
    readingLevel: b.readingLevel,
    formats: b.formats,
    price: b.price,
    currency: b.currency,
    availability: b.availability,
    status: b.status === 'coming_soon' ? ('coming_soon' as const) : ('published' as const),
    featured: b.featured,
    rating: b.rating,
    coverUrl: b.coverUrl,
    thumbUrl: b.thumbUrl,
    links: b.links.map((l) => ({ kind: l.kind, label: l.label, url: l.url })),
    files: b.files.map((f) => ({ id: f.id, kind: f.kind, label: f.label, url: f.url })),
    metaTitle: b.metaTitle,
    metaDescription: b.metaDescription,
    createdAt: b.createdAt,
    updatedAt: b.updatedAt,
  };
}

export type PublicBook = ReturnType<typeof toPublic>;

/** up to `limit` public books like this one: sharing an author, a tag or the category, best match first */
export async function relatedBookIds(book: BookDto, limit = 6) {
  const authorIds = book.authors.map((a) => a.id);
  const tagIds = book.tags.map((t) => t.id);
  const conds = [];
  if (book.categoryId) conds.push(eq(books.categoryId, book.categoryId));
  if (authorIds.length) conds.push(sql`EXISTS (SELECT 1 FROM ${bookAuthors} ba WHERE ba.book_id = ${books.id} AND ba.author_id IN (${sql.join(authorIds.map((i) => sql`${i}`), sql`, `)}))`);
  if (tagIds.length) conds.push(sql`EXISTS (SELECT 1 FROM ${bookTags} bt WHERE bt.book_id = ${books.id} AND bt.tag_id IN (${sql.join(tagIds.map((i) => sql`${i}`), sql`, `)}))`);
  if (conds.length === 0) return [];
  const candidates = await db
    .select({ id: books.id })
    .from(books)
    .where(and(publicWhere(), ne(books.id, book.id), or(...conds)))
    .orderBy(desc(books.viewCount))
    .limit(40);
  const loaded = await loadBooks(candidates.map((c) => c.id));
  const score = (c: BookDto) =>
    (c.authors.some((a) => authorIds.includes(a.id)) ? 4 : 0) + c.tags.filter((t) => tagIds.includes(t.id)).length + (c.categoryId && c.categoryId === book.categoryId ? 2 : 0);
  return loaded
    .map((c) => ({ c, s: score(c) }))
    .sort((a, b) => b.s - a.s)
    .slice(0, limit)
    .map((x) => x.c.id);
}
