/**
 * Search-engine facing output, against a real MySQL database and the site served from the API server (SITE_DIR):
 * the page head written into the HTML, real 404s, noindex where it belongs, and the sitemap.
 * Skipped unless TEST_DATABASE_URL is set (see integration.test.ts).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { client } from './testkit.js';

const URL_ = process.env.TEST_DATABASE_URL;
if (URL_) process.env.DATABASE_URL = URL_;
process.env.UPLOAD_DIR = './uploads-test';
process.env.APP_URL = 'https://shelves.example.test';

const INDEX = `<!doctype html><html><head><title>Home</title>
<meta name="description" content="home description" />
<meta name="robots" content="index, follow" />
<meta property="og:title" content="Home" />
<meta property="og:image" content="https://shelves.example.test/og-image.png" />
</head><body><div id="root"></div></body></html>`;

describe.skipIf(!URL_)('page head, 404s and sitemap for search engines', () => {
  let app: FastifyInstance;
  let pool: typeof import('./db/client.js').pool;
  let dir: string;
  const sfx = Date.now().toString(36);
  const PASS = 'correct horse battery staple';
  const email = `seo-${sfx}@example.com`;
  const ids: Record<string, string> = {};
  const html = async (url: string) => app.inject({ method: 'GET', url, remoteAddress: '10.7.0.1' });

  beforeAll(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openshelves-seo-'));
    fs.writeFileSync(path.join(dir, 'index.html'), INDEX);
    process.env.SITE_DIR = dir;
    const dbm = await import('./db/client.js');
    pool = dbm.pool;
    const { migrate } = await import('drizzle-orm/mysql2/migrator');
    await migrate(dbm.db, { migrationsFolder: fileURLToPath(new URL('../migrations', import.meta.url)) });
    const { hashPassword } = await import('./lib/password.js');
    await dbm.db.insert(dbm.schema.users).values({ email, name: 'Seo Tester', role: 'librarian', passwordHash: await hashPassword(PASS) });
    app = await (await import('./app.js')).buildApp();
    const c = client(app, '10.7.1.1');
    expect((await c.login(email, PASS)).status).toBe(200);
    const cat = (await c.post('/categories', { name: `Seo Cat ${sfx}` })).body;
    const author = (await c.post('/authors', { name: `Ana Seo ${sfx}` })).body;
    const mk = async (title: string, extra: object = {}) => (await c.post('/books', { title, categoryId: cat.id, authorIds: [author.id], ...extra })).body;
    const live = await mk(`Indexed Book ${sfx}`, { status: 'published', description: 'A long enough description of the book that search engines can use.', shortDescription: 'Short blurb.', publishedYear: 2024 });
    const draft = await mk(`Draft Book ${sfx}`);
    const evil = await mk(`</script><script>alert(1)</script> ${sfx}`, { status: 'published', shortDescription: 'x "quoted" <b>bold</b>' });
    Object.assign(ids, { cat: cat.slug, author: `ana-seo-${sfx}`, live: live.slug, draft: draft.slug, evil: evil.slug });
  });
  afterAll(async () => {
    await app?.close();
    await pool?.end();
    fs.rmSync(dir, { recursive: true, force: true });
    delete process.env.SITE_DIR;
  });

  it('writes the book’s own head into the HTML: title, description, canonical, social tags and structured data', async () => {
    const res = await html(`/books/${ids.live}`);
    expect(res.statusCode).toBe(200);
    const b = res.body;
    expect(b).toContain(`<title>Indexed Book ${sfx} by Ana Seo ${sfx} · OpenShelves</title>`);
    expect(b).toContain(`<link rel="canonical" href="https://shelves.example.test/books/${ids.live}" />`);
    expect(b).toContain('<meta name="description" content="Short blurb." />'); // same order as the admin's preview: meta, short, long
    expect(b).toContain('property="og:type" content="book"');
    expect(b).toContain('name="twitter:card" content="summary_large_image"');
    expect(b).toContain('content="https://shelves.example.test/og-image.png"'); // no cover: the site card
    expect(b.match(/<title>/g)).toHaveLength(1); // the shell's own head was replaced, not doubled
    expect(b.match(/name="description"/g)).toHaveLength(1);
    expect(b).not.toContain('home description');
    const ld = [...b.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]!));
    expect(ld.find((x) => x['@type'] === 'Book')).toMatchObject({ name: `Indexed Book ${sfx}`, url: `https://shelves.example.test/books/${ids.live}`, author: [{ name: `Ana Seo ${sfx}` }] });
    expect(ld.find((x) => x['@type'] === 'BreadcrumbList').itemListElement).toHaveLength(3);
    // real text and links for crawlers that do not run scripts, inside the app's root so React replaces them
    expect(b).toMatch(/<div id="root"><div data-seo-fallback[^>]*><article><h1>Indexed Book/);
    expect(b).toContain(`href="https://shelves.example.test/library/author/${ids.author}"`);
  });

  it('cannot be broken out of by a hostile title or description', async () => {
    const b = (await html(`/books/${ids.evil}`)).body;
    expect(b).not.toContain('<script>alert(1)');
    expect(b).not.toMatch(/<b>bold<\/b>/);
    expect((b.match(/<script/g) ?? []).length).toBe((b.match(/<\/script>/g) ?? []).length); // every script tag is closed once
    for (const m of b.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) expect(() => JSON.parse(m[1]!)).not.toThrow();
  });

  it('answers a missing, draft or unknown page with a real 404 and noindex, and a good page with 200', async () => {
    for (const url of [`/books/${ids.draft}`, '/books/does-not-exist', '/library/category/nope-nope', '/library/author/nope-nope', '/comics/does-not-exist']) {
      const res = await html(url);
      expect(res.statusCode, url).toBe(404);
      expect(res.body, url).toContain('noindex');
      expect(res.headers['content-type'], url).toContain('text/html'); // the app still opens and shows its own "not found"
    }
    expect((await html(`/library/category/${ids.cat}`)).statusCode).toBe(200);
  });

  it('gives list pages a canonical without tracking or filter noise, and noindexes filtered views', async () => {
    const list = (await html(`/library/category/${ids.cat}?utm_source=x`)).body;
    expect(list).toContain(`<link rel="canonical" href="https://shelves.example.test/library/category/${ids.cat}" />`);
    expect(list).toContain('index, follow');
    expect((await html('/library?q=something')).body).toContain('noindex, follow');
    expect((await html('/library?sort=title')).body).toContain('noindex, follow');
    const p2 = (await html(`/library/category/${ids.cat}?page=2`)).body;
    expect(p2).toContain(`href="https://shelves.example.test/library/category/${ids.cat}?page=2"`);
  });

  it('keeps private pages out of the index', async () => {
    for (const url of ['/admin/books', '/account/sign-in', '/comics/anything/read']) {
      const res = await html(url);
      expect(res.statusCode, url).toBe(200);
      expect(res.body, url).toContain('content="noindex, follow"');
    }
  });

  it('lists the pages worth indexing in the sitemap, and nothing else', async () => {
    const res = await html('/sitemap.xml');
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('application/xml');
    const x = res.body;
    expect(x).toContain('<loc>https://shelves.example.test/</loc>');
    expect(x).toContain('<loc>https://shelves.example.test/library</loc>');
    expect(x).toContain(`<loc>https://shelves.example.test/books/${ids.live}</loc>`);
    expect(x).toContain(`<loc>https://shelves.example.test/library/category/${ids.cat}</loc>`);
    expect(x).toContain(`<loc>https://shelves.example.test/library/author/${ids.author}</loc>`);
    expect(x).not.toContain(ids.draft!); // drafts are never listed
    expect(x).toMatch(new RegExp(`/books/${ids.live}</loc><lastmod>\\d{4}-\\d{2}-\\d{2}</lastmod>`));
    expect(x).not.toContain('</script>'); // hostile titles are escaped in the image titles
    expect(() => new URL(x.match(/<loc>(.*?)<\/loc>/)![1]!)).not.toThrow();
  });

  it('answers every address with one canonical host', async () => {
    const res = await app.inject({ method: 'GET', url: `/books/${ids.live}?x=1`, headers: { host: 'www.shelves.example.test' } });
    expect(res.statusCode).toBe(301);
    expect(res.headers.location).toBe(`https://shelves.example.test/books/${ids.live}?x=1`);
  });
});
