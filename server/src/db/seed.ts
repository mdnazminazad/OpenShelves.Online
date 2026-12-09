import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { eq } from 'drizzle-orm';
import sharp from 'sharp';
import { processImage } from '../lib/images.js';
import { slugify } from '../lib/slug.js';
import { uniqueAuthorSlug } from '../lib/slugs.js';
import { storage } from '../storage/index.js';
import { db, pool, schema } from './client.js';

/**
 * Loads the site's current catalogue (the mock books in src/api/books.ts) into the database, with
 * their covers, so the admin starts with real records. Safe to run twice: books already there are skipped.
 * Run with: npm run db:seed
 */
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const mod = (await import(pathToFileURL(path.join(root, 'src/api/books.ts')).href)) as {
  MOCK_BOOKS: Array<{ title: string; author: string; genre: string; blurb: string; coverImage: string; rating: number; pages: number; publishYear: number; badge?: string }>;
};

const categoryIds = new Map<string, string>();
const authorIds = new Map<string, string>();

async function categoryId(name: string) {
  const cached = categoryIds.get(name);
  if (cached) return cached;
  const [hit] = await db.select().from(schema.categories).where(eq(schema.categories.name, name)).limit(1);
  const id = hit?.id ?? (await db.insert(schema.categories).values({ name, slug: slugify(name) }).$returningId())[0]!.id;
  categoryIds.set(name, id);
  return id;
}

async function authorId(name: string) {
  const cached = authorIds.get(name);
  if (cached) return cached;
  const [hit] = await db.select().from(schema.authors).where(eq(schema.authors.name, name)).limit(1);
  const id = hit?.id ?? (await db.insert(schema.authors).values({ name, slug: await uniqueAuthorSlug(name) }).$returningId())[0]!.id;
  authorIds.set(name, id);
  return id;
}

let added = 0;
let featuredCount = 0;
for (const b of mod.MOCK_BOOKS) {
  const slug = slugify(b.title);
  const [exists] = await db.select({ id: schema.books.id }).from(schema.books).where(eq(schema.books.slug, slug)).limit(1);
  if (exists) continue;

  let coverMediaId: string | null = null;
  try {
    const svg = await readFile(path.join(root, 'public', b.coverImage.replace(/^\//, '')));
    const png = await sharp(svg, { density: 144 }).resize({ width: 900 }).png().toBuffer();
    const img = await processImage(png);
    coverMediaId = randomUUID();
    await storage.put(`covers/${coverMediaId}.webp`, img.full, 'image/webp');
    await storage.put(`covers/${coverMediaId}-thumb.webp`, img.thumb, 'image/webp');
    await db.insert(schema.media).values({
      id: coverMediaId,
      storageKey: `covers/${coverMediaId}.webp`,
      thumbKey: `covers/${coverMediaId}-thumb.webp`,
      mime: 'image/webp',
      bytes: img.full.length,
      width: img.width,
      height: img.height,
      originalName: path.basename(b.coverImage),
      altText: `Cover of ${b.title}`,
    });
  } catch (err) {
    console.warn(`  cover skipped for "${b.title}":`, (err as Error).message);
  }

  const [created] = await db
    .insert(schema.books)
    .values({
      title: b.title,
      slug,
      shortDescription: b.blurb.length > 160 ? b.blurb.slice(0, 157).trimEnd() + '…' : b.blurb,
      description: b.blurb,
      formats: ['physical'],
      pages: b.pages,
      publishedYear: b.publishYear,
      rating: b.rating,
      categoryId: await categoryId(b.genre),
      coverMediaId,
      status: 'published',
      featured: Boolean(b.badge),
      featuredPosition: b.badge ? featuredCount++ : null,
    })
    .$returningId();
  await db.insert(schema.bookAuthors).values({ bookId: created!.id, authorId: await authorId(b.author), position: 0 });
  added++;
  console.log(`  + ${b.title}`);
}

console.log(`Seed finished: ${added} book(s) added, ${mod.MOCK_BOOKS.length - added} already present.`);
await pool.end();
