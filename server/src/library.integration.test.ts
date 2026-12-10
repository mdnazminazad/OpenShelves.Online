/**
 * Library management, public library API and homepage visuals, against a real MySQL database.
 * Skipped unless TEST_DATABASE_URL is set (see integration.test.ts).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import { client } from './testkit.js';

const URL_ = process.env.TEST_DATABASE_URL;
if (URL_) process.env.DATABASE_URL = URL_;
process.env.UPLOAD_DIR = './uploads-test';

const multipart = (field: string, name: string, data: Buffer, type: string, extra: Record<string, string> = {}) => {
  const boundary = '----bnlib' + Math.random().toString(36).slice(2);
  const parts = Object.entries(extra).map(([k, v]) => Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`));
  const head = Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${field}"; filename="${name}"\r\nContent-Type: ${type}\r\n\r\n`);
  return { raw: Buffer.concat([...parts, head, data, Buffer.from(`\r\n--${boundary}--\r\n`)]), contentType: `multipart/form-data; boundary=${boundary}` };
};

describe.skipIf(!URL_)('library module and homepage visuals', () => {
  let app: FastifyInstance;
  let pool: typeof import('./db/client.js').pool;
  const sfx = Date.now().toString(36);
  const PASS = 'correct horse battery staple';
  const users = {
    admin: { email: `la-${sfx}@example.com`, name: 'Lib Admin', role: 'super_admin' as const },
    librarian: { email: `ll-${sfx}@example.com`, name: 'Lib Librarian', role: 'librarian' as const },
    editor: { email: `le-${sfx}@example.com`, name: 'Lib Editor', role: 'content_editor' as const },
  };
  const ids: Record<string, string> = {};
  // unique per run so the tests can be repeated on one database
  const ISBN = '978' + String(Math.floor(Math.random() * 1e10)).padStart(10, '0');
  let ip = 0;
  const login = async (who: keyof typeof users) => {
    const c = client(app, `10.9.${Math.floor(++ip / 200)}.${ip % 200}`);
    expect((await c.login(users[who].email, PASS)).status).toBe(200);
    return c;
  };
  const pub = async (url: string) => {
    const res = await app.inject({ method: 'GET', url: `/api/v1${url}`, remoteAddress: `10.8.0.${++ip % 250}` });
    let body: any = null;
    try {
      body = res.json();
    } catch {
      /* not JSON */
    }
    return { status: res.statusCode, body, headers: res.headers, text: res.body };
  };

  beforeAll(async () => {
    const dbm = await import('./db/client.js');
    pool = dbm.pool;
    const { migrate } = await import('drizzle-orm/mysql2/migrator');
    await migrate(dbm.db, { migrationsFolder: fileURLToPath(new URL('../migrations', import.meta.url)) });
    const { hashPassword } = await import('./lib/password.js');
    const hash = await hashPassword(PASS);
    for (const u of Object.values(users)) {
      const [row] = await dbm.db.insert(dbm.schema.users).values({ ...u, passwordHash: hash }).$returningId();
      ids[u.email] = row!.id;
    }
    app = await (await import('./app.js')).buildApp();
  });
  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  // ---------- books ----------
  it('stores every library field and shows the book publicly', async () => {
    const c = await login('librarian');
    const cat = (await c.post('/categories', { name: `Cosy ${sfx}` })).body;
    const tag = (await c.post('/tags', { name: `slow-burn-${sfx}` })).body;
    const tag2 = (await c.post('/tags', { name: `rainy-day-${sfx}` })).body;
    expect((await c.post('/tags', { name: `slow-burn-${sfx}` })).status).toBe(409);
    const a1 = (await c.post('/authors', { name: `Mira Okafor ${sfx}` })).body;
    const a2 = (await c.post('/authors', { name: `Tom Lindqvist ${sfx}` })).body;
    ids.cat = cat.id;
    ids.tag = tag.id;
    ids.tag2 = tag2.id;
    ids.a1 = a1.id;
    ids.a2 = a2.id;
    const authorsList = (await c.get('/authors')).body.items;
    expect(authorsList.find((a: any) => a.id === a1.id).slug).toBe(`mira-okafor-${sfx}`);

    const bad = await c.post('/books', { title: 'X', links: [{ kind: 'buy', label: 'Evil', url: 'javascript:alert(1)' }] });
    expect(bad.status).toBe(400);

    const res = await c.post('/books', {
      title: `The Lantern Season ${sfx}`,
      shortDescription: 'A short card blurb.',
      description: 'A much longer description for the detail page.',
      publisher: 'Harbour Press',
      language: 'French',
      publishedYear: 2025,
      pages: 288,
      isbn: ISBN,
      categoryId: cat.id,
      authorIds: [a1.id, a2.id],
      tagIds: [tag.id, tag2.id],
      readingLevel: 'intermediate',
      formats: ['physical', 'ebook', 'audiobook'],
      price: 18.5,
      currency: 'eur',
      availability: 'preorder',
      status: 'coming_soon',
      links: [
        { kind: 'buy', label: 'Buy from Harbour', url: 'https://example.com/buy' },
        { kind: 'read', label: 'Read online', url: 'https://example.com/read' },
      ],
      metaTitle: 'The Lantern Season, a novel',
      metaDescription: 'Meta description.',
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    ids.book = res.body.id;
    expect(res.body).toMatchObject({ currency: 'EUR', availability: 'preorder', status: 'coming_soon', readingLevel: 'intermediate', publisher: 'Harbour Press', price: 18.5 });
    expect(res.body.formats).toEqual(['physical', 'ebook', 'audiobook']);
    expect(res.body.authors.map((a: any) => a.name)).toEqual([`Mira Okafor ${sfx}`, `Tom Lindqvist ${sfx}`]);
    expect(res.body.tags).toHaveLength(2);
    expect(res.body.links.map((l: any) => l.label)).toEqual(['Buy from Harbour', 'Read online']);

    // visible to the public (as coming soon), with everything a detail page needs
    const detail = await pub(`/books/${res.body.slug}`);
    expect(detail.status).toBe(200);
    expect(detail.body.book).toMatchObject({ title: `The Lantern Season ${sfx}`, status: 'coming_soon', language: 'French', pages: 288 });
    expect(detail.body.book.authors[0].slug).toBe(`mira-okafor-${sfx}`);
    expect(detail.body.book.links).toHaveLength(2);
    expect(detail.headers['cache-control']).toBe('no-store');
    expect(JSON.stringify(detail.body)).not.toMatch(/createdBy|updatedBy|deletedAt|viewCount|storageKey/);
  });

  it('keeps drafts private and lets the public browse, search and filter', async () => {
    const c = await login('librarian');
    const mk = async (title: string, extra: object = {}) =>
      (await c.post('/books', { title: `${title} ${sfx}`, categoryId: ids.cat, authorIds: [ids.a1], tagIds: [ids.tag], ...extra })).body;
    const draft = await mk('Hidden Draft');
    const live1 = await mk('Alpha Tide', { status: 'published', publishedYear: 2020 });
    const live2 = await mk('Beta Harbor', { status: 'published', publishedYear: 2021 });
    const live3 = await mk('Gamma Reef', { status: 'published', publishedYear: 2022 });
    Object.assign(ids, { draft: draft.id, live1: live1.id, live2: live2.id, live3: live3.id });

    expect((await pub(`/books/${draft.slug}`)).status).toBe(404);
    const byCat = await pub(`/books?category=cosy-${sfx}&pageSize=2&sort=title`);
    expect(byCat.status).toBe(200);
    expect(byCat.body.total).toBe(4); // lantern (coming soon) + 3 published, no draft
    expect(byCat.body.pages).toBe(2);
    expect(byCat.body.context).toMatchObject({ type: 'category', name: `Cosy ${sfx}` });
    expect(byCat.body.items.map((b: any) => b.title)).toEqual([`Alpha Tide ${sfx}`, `Beta Harbor ${sfx}`]);
    expect(byCat.body.items[0].description).toBeNull(); // cards don't carry the long text
    const page2 = await pub(`/books?category=cosy-${sfx}&pageSize=2&sort=title&page=2`);
    expect(page2.body.items.map((b: any) => b.title)).toEqual([`Gamma Reef ${sfx}`, `The Lantern Season ${sfx}`]);

    expect((await pub(`/books?tag=slow-burn-${sfx}`)).body.total).toBe(4);
    expect((await pub(`/books?author=mira-okafor-${sfx}`)).body.context.type).toBe('author');
    expect((await pub(`/books?q=${encodeURIComponent(`Okafor ${sfx}`)}`)).body.total).toBe(4);
    expect((await pub(`/books?q=${encodeURIComponent(`Hidden Draft ${sfx}`)}`)).body.total).toBe(0);
    expect((await pub('/books?category=nope-nope')).status).toBe(404);
    expect((await pub('/books?q=%25')).body.total).toBe(0);

    const cats = (await pub('/categories')).body.items;
    expect(cats.find((x: any) => x.slug === `cosy-${sfx}`).books).toBe(4);
    expect((await pub('/tags')).body.items.some((t: any) => t.slug === `slow-burn-${sfx}`)).toBe(true);
    expect((await pub('/authors')).body.items.some((a: any) => a.slug === `mira-okafor-${sfx}`)).toBe(true);

    // related books: same author/category/tag, never itself, never a draft
    const rel = (await pub(`/books/${live1.slug}`)).body.related.map((b: any) => b.slug);
    expect(rel).not.toContain(live1.slug);
    expect(rel).not.toContain(draft.slug);
    expect(rel).toContain(live2.slug);
  });

  it('treats search and sort input as data, never as SQL', async () => {
    const c = await login('librarian');
    const evil = ["' OR '1'='1", "'; DROP TABLE books; --", '" OR 1=1 --', '%', '\\', "1' UNION SELECT password_hash FROM users --"];
    for (const q of evil) {
      const admin = await c.get(`/books?q=${encodeURIComponent(q)}`);
      expect(admin.status, q).toBe(200);
      expect(admin.body.total, q).toBe(0);
      const pubRes = await pub(`/books?q=${encodeURIComponent(q)}`);
      expect(pubRes.status, q).toBe(200);
      expect(pubRes.body.total, q).toBe(0);
    }
    expect((await c.get(`/books?sort=${encodeURIComponent('title; DROP TABLE books')}`)).status).toBe(400); // only known sort keys
    expect((await c.get(`/books?categoryId=${encodeURIComponent("x' OR '1'='1")}`)).status).toBe(400); // ids must be UUIDs
    expect((await pub(`/books?category=${encodeURIComponent("x' OR '1'='1")}`)).status).toBe(400);
    expect((await c.get('/books')).body.total).toBeGreaterThan(0); // the table is still there
  });

  it('counts views for popularity sorting, once per visitor', async () => {
    const hit = (ip: string) => app.inject({ method: 'GET', url: `/api/v1/books/beta-harbor-${sfx}`, remoteAddress: ip });
    await hit('10.7.7.7');
    await hit('10.7.7.7'); // the same visitor again: not counted
    await hit('10.7.7.7');
    await hit('10.7.7.8'); // a second visitor
    const c = await login('librarian');
    const book = (await c.get(`/books/${ids.live2}`)).body;
    expect(book.viewCount).toBe(2);
    const popular = await c.get(`/books?categoryId=${ids.cat}&sort=popularity&dir=desc&pageSize=1`);
    expect(popular.body.items[0].id).toBe(ids.live2);
    const byAuthor = await c.get(`/books?categoryId=${ids.cat}&sort=author&dir=asc`);
    expect(byAuthor.status).toBe(200);
  });

  it('searches and filters in the admin by title, author, ISBN, category, tag and status', async () => {
    const c = await login('librarian');
    const q = async (qs: string) => (await c.get(`/books?${qs}`)).body;
    expect((await q(`q=${encodeURIComponent(`Alpha Tide ${sfx}`)}`)).total).toBe(1);
    expect((await q(`q=${encodeURIComponent(`Tom Lindqvist ${sfx}`)}`)).total).toBe(1);
    expect((await q(`q=${ISBN}`)).total).toBe(1);
    expect((await q(`q=${encodeURIComponent(`Cosy ${sfx}`)}`)).total).toBe(5);
    expect((await q(`q=${encodeURIComponent(`rainy-day-${sfx}`)}`)).total).toBe(1);
    expect((await q(`categoryId=${ids.cat}&status=draft`)).total).toBe(1);
    expect((await q(`categoryId=${ids.cat}&status=coming_soon`)).total).toBe(1);
    expect((await q(`tagId=${ids.tag2}`)).total).toBe(1);
    expect((await q(`authorId=${ids.a2}`)).total).toBe(1);
  });

  it('previews a draft exactly as the public site renders it', async () => {
    const c = await login('librarian');
    const p = await c.get(`/books/${ids.draft}/preview`);
    expect(p.status).toBe(200);
    expect(p.body.visibility).toMatch(/Draft/);
    const publicShape = (await pub(`/books/${(await c.get(`/books/${ids.live1}`)).body.slug}`)).body.book;
    const previewLive = (await c.get(`/books/${ids.live1}/preview`)).body.book;
    expect(Object.keys(p.body.book).sort()).toEqual(Object.keys(publicShape).sort());
    expect(previewLive).toEqual(JSON.parse(JSON.stringify(publicShape))); // same mapping, same output
  });

  it('orders featured books and applies the order everywhere', async () => {
    const c = await login('librarian');
    for (const id of [ids.live1, ids.live2, ids.live3]) expect((await c.patch(`/books/${id}`, { featured: true })).status).toBe(200);
    const feat = (await c.get('/books/featured')).body.items.map((b: any) => b.id).filter((id: string) => [ids.live1, ids.live2, ids.live3].includes(id));
    expect(feat).toEqual([ids.live1, ids.live2, ids.live3]); // newly featured go to the end, in order
    const all = (await c.get('/books/featured')).body.items.map((b: any) => b.id);
    const reordered = [ids.live3, ...all.filter((x: string) => x !== ids.live3)];
    expect((await c.call('PUT', '/books/featured-order', { ids: reordered })).status).toBe(200);
    expect((await c.get('/books/featured')).body.items[0].id).toBe(ids.live3);
    expect((await pub('/featured')).body.items[0].id).toBe(ids.live3);
    expect((await c.call('PUT', '/books/featured-order', { ids: [ids.draft] })).status).toBe(409); // not a featured book
    // an editor holds the feature permission, so may reorder too
    expect((await (await login('editor')).call('PUT', '/books/featured-order', { ids: reordered })).status).toBe(200);
  });

  it('runs bulk actions with the right permissions', async () => {
    const c = await login('librarian');
    const ed = await login('editor');
    const set = [ids.live1, ids.live2];
    expect((await ed.post('/books/bulk', { ids: set, action: 'archive' })).status).toBe(403);
    expect((await ed.post('/books/bulk', { ids: set, action: 'feature' })).status).toBe(200);
    expect((await c.post('/books/bulk', { ids: set, action: 'unpublish' })).body.affected).toBe(2);
    expect((await pub(`/books/alpha-tide-${sfx}`)).status).toBe(404);
    expect((await c.post('/books/bulk', { ids: set, action: 'publish' })).body.affected).toBe(2);
    expect((await pub(`/books/alpha-tide-${sfx}`)).status).toBe(200);
    expect((await c.post('/books/bulk', { ids: set, action: 'archive' })).body.affected).toBe(2);
    expect((await pub(`/books/beta-harbor-${sfx}`)).status).toBe(404);
    expect((await c.post('/books/bulk', { ids: set, action: 'publish' })).body.affected).toBe(2);
    expect((await c.post('/books/bulk', { ids: [ids.live1], action: 'unfeature' })).status).toBe(200);
    expect((await c.post('/books/bulk', { ids: [], action: 'publish' })).status).toBe(400);
  });

  it('moves deleted books to the trash, hides them at once, and restores them', async () => {
    const c = await login('librarian');
    const ed = await login('editor');
    expect((await ed.del(`/books/${ids.live3}`)).status).toBe(403);
    expect((await pub(`/books/gamma-reef-${sfx}`)).status).toBe(200);
    const del = await c.del(`/books/${ids.live3}`);
    expect(del.body).toMatchObject({ ok: true, trashed: true });
    // gone from every public surface immediately
    expect((await pub(`/books/gamma-reef-${sfx}`)).status).toBe(404);
    expect((await pub(`/books?q=${encodeURIComponent(`Gamma Reef ${sfx}`)}`)).body.total).toBe(0);
    expect((await pub('/featured')).body.items.some((b: any) => b.id === ids.live3)).toBe(false);
    expect((await pub('/sitemap.xml')).text).not.toContain(`gamma-reef-${sfx}`);
    // admin: hidden from the normal list, shown in the trash, uneditable until restored
    expect((await c.get(`/books?q=${encodeURIComponent(`Gamma Reef ${sfx}`)}`)).body.total).toBe(0);
    expect((await c.get(`/books?trash=only&q=${encodeURIComponent(`Gamma Reef ${sfx}`)}`)).body.total).toBe(1);
    expect((await c.patch(`/books/${ids.live3}`, { title: 'Nope' })).status).toBe(409);
    expect((await c.del(`/books/${ids.live3}`)).status).toBe(409);
    // restore
    expect((await c.post(`/books/${ids.live3}/restore`)).status).toBe(200);
    expect((await pub(`/books/gamma-reef-${sfx}`)).status).toBe(200);
    expect((await c.post(`/books/${ids.live3}/restore`)).status).toBe(409);

    // permanent delete only from the trash
    expect((await c.del(`/books/${ids.live3}/permanent`)).status).toBe(409);
    await c.del(`/books/${ids.live3}`);
    expect((await c.del(`/books/${ids.live3}/permanent`)).status).toBe(200);
    expect((await c.get(`/books/${ids.live3}`)).status).toBe(404);

    // bulk delete + restore
    expect((await c.post('/books/bulk', { ids: [ids.live1, ids.live2], action: 'delete' })).body.affected).toBe(2);
    expect((await pub(`/books/alpha-tide-${sfx}`)).status).toBe(404);
    expect((await c.post('/books/bulk', { ids: [ids.live1, ids.live2], action: 'restore' })).body.affected).toBe(2);
    expect((await pub(`/books/alpha-tide-${sfx}`)).status).toBe(200);
  });

  it('erases for good when the Super Admin turns soft delete off', async () => {
    const admin = await login('admin');
    const lib = await login('librarian');
    expect((await lib.call('PUT', '/settings', { softDelete: false })).status).toBe(403);
    expect((await lib.get('/settings')).body.softDelete).toBe(true);
    expect((await admin.call('PUT', '/settings', { softDelete: false })).body.softDelete).toBe(false);
    try {
      const b = (await lib.post('/books', { title: `Temporary ${sfx}`, status: 'published' })).body;
      expect((await lib.del(`/books/${b.id}`)).body).toMatchObject({ ok: true, trashed: false });
      expect((await lib.get(`/books/${b.id}`)).status).toBe(404);
    } finally {
      await admin.call('PUT', '/settings', { softDelete: true });
    }
  });

  it('uploads sample chapters and audio, checking the real file type', async () => {
    const c = await login('librarian');
    const pdf = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
    const up = await c.call('POST', `/books/${ids.live1}/files`, undefined, multipart('file', 'chapter-1.pdf', pdf, 'application/pdf', { label: 'Chapter one' }));
    expect(up.status, JSON.stringify(up.body)).toBe(201);
    expect(up.body.files[0]).toMatchObject({ kind: 'pdf', label: 'Chapter one', mime: 'application/pdf' });
    const fileUrl = up.body.files[0].url;
    const got = await app.inject({ method: 'GET', url: fileUrl });
    expect(got.statusCode).toBe(200);
    expect(got.headers['content-type']).toBe('application/pdf');
    expect(got.headers['x-content-type-options']).toBe('nosniff');
    expect((await pub(`/books/alpha-tide-${sfx}`)).body.book.files).toHaveLength(1);

    const mp3 = Buffer.concat([Buffer.from('ID3\x03\x00\x00\x00\x00\x00\x00'), Buffer.alloc(200)]);
    const audio = await c.call('POST', `/books/${ids.live1}/files`, undefined, multipart('file', 'sample.mp3', mp3, 'audio/mpeg'));
    expect(audio.status).toBe(201);
    const range = await app.inject({ method: 'GET', url: audio.body.files[1].url, headers: { range: 'bytes=0-9' } });
    expect(range.statusCode).toBe(206);
    expect(range.rawPayload.length).toBe(10);

    // an executable renamed .pdf is refused
    const fake = await c.call('POST', `/books/${ids.live1}/files`, undefined, multipart('file', 'trust-me.pdf', Buffer.from('MZ\x90\x00 this is not a pdf at all'), 'application/pdf'));
    expect(fake.status).toBe(400);

    // not downloadable once the book is hidden
    await c.post('/books/bulk', { ids: [ids.live1], action: 'unpublish' });
    expect((await app.inject({ method: 'GET', url: fileUrl })).statusCode).toBe(404);
    await c.post('/books/bulk', { ids: [ids.live1], action: 'publish' });
    expect((await app.inject({ method: 'GET', url: fileUrl })).statusCode).toBe(200);

    const removed = await c.del(`/books/${ids.live1}/files/${up.body.files[0].id}`);
    expect(removed.body.files).toHaveLength(1);
  });

  it('gives search engines a sitemap and link previews with Open Graph tags', async () => {
    const sm = await pub('/sitemap.xml');
    expect(sm.headers['content-type']).toContain('application/xml');
    expect(sm.text).toContain(`/books/alpha-tide-${sfx}`);
    expect(sm.text).toContain(`/library/author/mira-okafor-${sfx}`);
    expect(sm.text).not.toContain(`hidden-draft-${sfx}`);
    const share = await pub(`/share/book/alpha-tide-${sfx}`);
    expect(share.status).toBe(200);
    expect(share.text).toContain('property="og:title"');
    expect(share.text).toContain(`/books/alpha-tide-${sfx}`);
    expect((await pub(`/share/book/hidden-draft-${sfx}`)).status).toBe(404);
  });

  it('keeps Content Editors out of fields they may not change', async () => {
    const ed = await login('editor');
    expect((await ed.patch(`/books/${ids.live1}`, { price: 1 })).status).toBe(403);
    expect((await ed.patch(`/books/${ids.live1}`, { tagIds: [] })).status).toBe(403);
    const ok = await ed.patch(`/books/${ids.live1}`, { shortDescription: 'Edited by an editor', links: [{ kind: 'other', label: 'More', url: 'https://example.org' }], metaTitle: 'New title' });
    expect(ok.status).toBe(200);
    expect(ok.body.links).toHaveLength(1);
  });

  // ---------- homepage visuals ----------
  it('serves the default design until something is published', async () => {
    const live = await pub('/visuals');
    expect(live.status).toBe(200);
    expect(live.body.version).toBeTruthy();
    expect(live.body.config.objects.length).toBeGreaterThanOrEqual(10);
    expect(live.body.config.objects[0]).toMatchObject({ kind: 'image', enabled: true });
  });

  it('matches the shipped hero cards', async () => {
    const { defaultConfig } = await import('./lib/visuals.js');
    const cfg = await defaultConfig();
    const heroSrc = (await import('node:fs')).readFileSync(fileURLToPath(new URL('../../src/data/heroCards.ts', import.meta.url)), 'utf8');
    const rows = [...heroSrc.matchAll(/\{ image: '([^']+)', shape: '(\w+)', size: ([\d.]+), path: '(\w+)', speed: ([\d.]+), screens: '(\w+)' \}/g)];
    expect(cfg.objects).toHaveLength(rows.length);
    cfg.objects.forEach((o, i) => {
      const [, image, shape, size, path, speed] = rows[i]!;
      expect([o.src, o.shape, o.size, o.style, o.speed]).toEqual([image, shape, Number(size), path, Number(speed)]);
    });
  });

  it('validates, drafts, previews, publishes and schedules visuals', async () => {
    const admin = await login('admin');
    const ed = await login('editor');
    const lib = await login('librarian');
    expect((await lib.get('/visuals')).status).toBe(403);

    const state = (await admin.get('/visuals')).body;
    expect(state.draft.objects.length).toBe(state.live.config.objects.length);
    const cfg = structuredClone(state.draft);
    cfg.objects[0].opacity = 0.5;
    cfg.objects[0].name = 'Hero one';
    cfg.objects.push({
      ...structuredClone(cfg.objects[0]),
      id: `emoji-${sfx}`,
      name: 'Sparkle',
      kind: 'emoji',
      src: null,
      emoji: '✨',
      color: '#ffd166',
      direction: 'ccw',
      responsive: { mobile: { visible: false }, tablet: { size: 0.8 }, desktop: {} },
    });

    // validation
    const bad = structuredClone(cfg);
    bad.objects[0].opacity = 7;
    expect((await admin.call('PUT', '/visuals/draft', { config: bad })).status).toBe(400);
    const dup = structuredClone(cfg);
    dup.objects[1].id = dup.objects[0].id;
    expect((await admin.call('PUT', '/visuals/draft', { config: dup })).status).toBe(400);
    const noGlyph = structuredClone(cfg);
    noGlyph.objects[cfg.objects.length - 1].emoji = null;
    expect((await admin.call('PUT', '/visuals/draft', { config: noGlyph })).status).toBe(400);
    const evil = structuredClone(cfg);
    evil.objects[0].src = 'https://evil.example/x.svg';
    expect((await admin.call('PUT', '/visuals/draft', { config: evil })).status).toBe(400);
    const tooMany = structuredClone(cfg);
    tooMany.objects = Array.from({ length: 41 }, (_, i) => ({ ...structuredClone(cfg.objects[0]), id: `o${i}` }));
    expect((await admin.call('PUT', '/visuals/draft', { config: tooMany })).status).toBe(400);

    // an editor may save drafts (and publish too, since they run the homepage)
    const saved = await ed.call('PUT', '/visuals/draft', { config: cfg });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect((await lib.post('/visuals/publish', {})).status).toBe(403); // the Librarian has no access to the homepage at all

    // the draft is what the preview shows; the public site is untouched
    expect((await admin.get('/visuals/draft')).body.config.objects.at(-1).emoji).toBe('✨');
    expect((await pub('/visuals')).body.config.objects.some((o: any) => o.id === `emoji-${sfx}`)).toBe(false);
    expect((await admin.get('/visuals')).body.unpublishedChanges).toBe(true);

    // publish now
    expect((await admin.post('/visuals/publish', { note: 'first' })).body).toMatchObject({ ok: true, scheduled: false });
    const live = (await pub('/visuals')).body;
    expect(live.config.objects.some((o: any) => o.id === `emoji-${sfx}`)).toBe(true);
    expect(live.config.objects[0].opacity).toBe(0.5);
    expect((await admin.get('/visuals')).body.unpublishedChanges).toBe(false);

    // schedule a change for later: the public site keeps the current design until then
    const later = structuredClone(cfg);
    later.objects = later.objects.slice(0, 3);
    await admin.call('PUT', '/visuals/draft', { config: later });
    const when = new Date(Date.now() + 3600_000).toISOString();
    const sched = await admin.post('/visuals/publish', { publishAt: when });
    expect(sched.body.scheduled).toBe(true);
    expect((await pub('/visuals')).body.config.objects.length).toBe(cfg.objects.length);
    const listed = (await admin.get('/visuals')).body;
    expect(listed.scheduled).toHaveLength(1);
    expect((await admin.post('/visuals/publish', { publishAt: new Date(Date.now() + 400 * 86400_000).toISOString() })).status).toBe(400);

    // ...and cancel it
    expect((await admin.del(`/visuals/scheduled/${listed.scheduled[0].id}`)).status).toBe(200);
    expect((await admin.get('/visuals')).body.scheduled).toHaveLength(0);

    // a scheduled version whose time has passed goes live without any job running
    const dbm = await import('./db/client.js');
    // (it must be newer than the version published earlier in this test, so let a few milliseconds pass first: a fast database made "one second ago" older than that publish)
    await new Promise((r) => setTimeout(r, 30));
    await dbm.db.insert(dbm.schema.visualVersions).values({ state: 'scheduled', payload: later, publishAt: new Date(Date.now() - 5), createdBy: ids[users.admin.email]! });
    expect((await pub('/visuals')).body.config.objects).toHaveLength(3);

    // reset to the default design (and put it live)
    const reset = await admin.post('/visuals/reset', { publish: true });
    expect(reset.body.published).toBe(true);
    const { defaultConfig } = await import('./lib/visuals.js');
    expect((await pub('/visuals')).body.config.objects).toHaveLength((await defaultConfig()).objects.length);
    expect((await lib.post('/visuals/reset', { publish: true })).status).toBe(403);
  });

  it('accepts safe SVG and images for visuals and refuses unsafe ones', async () => {
    const admin = await login('admin');
    const svg = (body: string) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="120" height="120" viewBox="0 0 120 120">${body}</svg>`);
    const ok = await admin.call('POST', '/visuals/assets', undefined, multipart('file', 'blob.svg', svg('<circle cx="60" cy="60" r="50" fill="#ff6b5d"/>'), 'image/svg+xml'));
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    expect(ok.body.src).toMatch(/^media:[0-9a-f-]{36}$/);
    const served = await app.inject({ method: 'GET', url: ok.body.url });
    expect(served.headers['content-type']).toBe('image/webp'); // never served as SVG

    for (const evil of [
      '<script>alert(1)</script><circle r="5"/>',
      '<image href="http://169.254.169.254/latest" width="10" height="10"/>',
      '<image xlink:href="file:///etc/passwd" width="10" height="10"/>',
      '<circle r="5" onload="alert(1)"/>',
      '<foreignObject><div>hi</div></foreignObject>',
      '<style>@import url(http://evil.example/x.css);</style>',
    ]) {
      const r = await admin.call('POST', '/visuals/assets', undefined, multipart('file', 'evil.svg', svg(evil), 'image/svg+xml'));
      expect(r.status, evil).toBe(400);
    }
    expect((await admin.call('POST', '/visuals/assets', undefined, multipart('file', 'x.png', Buffer.from('not an image'), 'image/png'))).status).toBe(400);
  });

  it('accepts a cover upload larger than the JSON body limit', async () => {
    const lib = await login('librarian');
    const sharp = (await import('sharp')).default;
    const { randomBytes } = await import('node:crypto');
    // incompressible pixels: a PNG of about 4 MB, well over the 1 MB JSON limit but under the 5 MB upload limit
    const big = await sharp(randomBytes(1200 * 1200 * 3), { raw: { width: 1200, height: 1200, channels: 3 } }).png({ compressionLevel: 0 }).toBuffer();
    expect(big.length).toBeGreaterThan(2 * 1024 * 1024);
    const res = await lib.call('POST', '/media', undefined, multipart('file', 'big.png', big, 'image/png'));
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const tooBig = Buffer.concat([big, Buffer.alloc(3 * 1024 * 1024)]); // pushes it past MAX_UPLOAD_MB
    expect((await lib.call('POST', '/media', undefined, multipart('file', 'huge.png', tooBig, 'image/png'))).status).toBe(413);
  });
});
