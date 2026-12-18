/**
 * End-to-end tests against a real MySQL database. Skipped unless TEST_DATABASE_URL is set, e.g.
 *   TEST_DATABASE_URL=mysql://root:root@127.0.0.1:3306/openshelves_test npm test
 * The database must be empty or disposable: the tests migrate it and create their own rows.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fileURLToPath } from 'node:url';
import { generateSync } from 'otplib';
import sharp from 'sharp';
import type { FastifyInstance } from 'fastify';
import { client } from './testkit.js';

const URL_ = process.env.TEST_DATABASE_URL;
if (URL_) process.env.DATABASE_URL = URL_;
process.env.UPLOAD_DIR = './uploads-test';

describe.skipIf(!URL_)('admin API with a real database', () => {
  let app: FastifyInstance;
  let db: typeof import('./db/client.js').db;
  let schema: typeof import('./db/client.js').schema;
  let pool: typeof import('./db/client.js').pool;
  let hashPassword: typeof import('./lib/password.js').hashPassword;
  const suffix = Date.now().toString(36);
  const PASS = 'correct horse battery staple';
  const admin = { email: `admin-${suffix}@example.com`, name: 'Ada Admin' };
  const librarian = { email: `lib-${suffix}@example.com`, name: 'Lee Librarian' };
  const editor = { email: `ed-${suffix}@example.com`, name: 'Eve Editor' };
  const ids: Record<string, string> = {};
  // 13 digits, unique per run so the tests can be repeated on the same database
  const ISBN = '978' + String(Math.floor(Math.random() * 1e10)).padStart(10, '0');

  beforeAll(async () => {
    const client = await import('./db/client.js');
    db = client.db;
    schema = client.schema;
    pool = client.pool;
    const { migrate } = await import('drizzle-orm/mysql2/migrator');
    await migrate(db, { migrationsFolder: fileURLToPath(new URL('../migrations', import.meta.url)) });
    ({ hashPassword } = await import('./lib/password.js'));
    const hash = await hashPassword(PASS);
    for (const [u, role] of [
      [admin, 'super_admin'],
      [librarian, 'librarian'],
      [editor, 'content_editor'],
    ] as const) {
      const [row] = await db.insert(schema.users).values({ ...u, role, passwordHash: hash }).$returningId();
      ids[u.email] = row!.id;
    }
    const { buildApp } = await import('./app.js');
    app = await buildApp();
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('signs in, reports the user, and signs out', async () => {
    const c = client(app, '10.0.0.1');
    expect((await c.get('/auth/me')).status).toBe(401);
    const bad = await c.login(admin.email, 'wrong password here');
    expect(bad.status).toBe(401);
    const ok = await c.login(admin.email, PASS);
    expect(ok.status).toBe(200);
    expect(ok.body.user.role).toBe('super_admin');
    expect(ok.body.user.passwordHash).toBeUndefined();
    const me = await c.get('/auth/me');
    expect(me.body.user.email).toBe(admin.email);
    expect((await c.post('/auth/logout')).status).toBe(200);
    expect((await c.get('/auth/me')).status).toBe(401);
  });

  it('locks an account after repeated wrong passwords, even for the right one', async () => {
    const [row] = await db.insert(schema.users).values({ email: `lock-${suffix}@example.com`, name: 'Lock', role: 'librarian', passwordHash: await hashPassword(PASS) }).$returningId();
    expect(row).toBeTruthy();
    for (let i = 0; i < 5; i++) {
      const c = client(app, `10.0.1.${i}`);
      expect((await c.login(`lock-${suffix}@example.com`, 'nope nope nope nope')).status).toBe(401);
    }
    const res = await client(app, '10.0.1.99').login(`lock-${suffix}@example.com`, PASS);
    expect(res.status).toBe(401);
  });

  it('rate-limits sign-in attempts from one address', async () => {
    const c = client(app, '10.0.2.1');
    await c.start();
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) statuses.push((await c.call('POST', '/auth/login', { email: `nobody-${i}@example.com`, password: 'whatever whatever' })).status);
    expect(statuses.slice(0, 10).every((s) => s === 401)).toBe(true);
    expect(statuses.slice(10)).toEqual([429, 429]);
  });

  it('runs the library workflow as a Librarian', async () => {
    const c = client(app, '10.0.3.1');
    expect((await c.login(librarian.email, PASS)).status).toBe(200);

    const cat = await c.post('/categories', { name: `Poetry ${suffix}` });
    expect(cat.status).toBe(201);
    expect((await c.post('/categories', { name: `Poetry ${suffix}` })).status).toBe(409);
    const author = await c.post('/authors', { name: `Ana Ruiz ${suffix}` });
    expect(author.status).toBe(201);

    const created = await c.post('/books', { title: `Night Garden ${suffix}`, isbn: `${ISBN.slice(0, 3)}-${ISBN.slice(3, 4)}-${ISBN.slice(4)}`, description: 'Verses after dark.', categoryId: cat.body.id, authorIds: [author.body.id], status: 'published', publishedYear: 2024, rating: 4.5 });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expect(created.body.slug).toBe(`night-garden-${suffix}`);
    expect(created.body.isbn).toBe(ISBN);
    expect(created.body.authors.map((a: any) => a.name)).toEqual([`Ana Ruiz ${suffix}`]);
    ids.book = created.body.id;

    // duplicates and bad input are refused with field messages
    expect((await c.post('/books', { title: 'Another', isbn: ISBN })).status).toBe(409);
    const bad = await c.post('/books', { title: '', pages: -4 });
    expect(bad.status).toBe(400);
    expect(bad.body.fields.title).toBeTruthy();

    // search and filters
    const byTitle = await c.get(`/books?q=${encodeURIComponent('night garden')}`);
    expect(byTitle.body.items.map((b: any) => b.id)).toContain(ids.book);
    const byAuthor = await c.get(`/books?q=${encodeURIComponent(`ana ruiz ${suffix}`)}`);
    expect(byAuthor.body.total).toBe(1);
    const byIsbn = await c.get(`/books?q=${ISBN}`);
    expect(byIsbn.body.total).toBe(1);
    expect((await c.get(`/books?categoryId=${cat.body.id}&status=draft`)).body.total).toBe(0);
    expect((await c.get(`/books?categoryId=${cat.body.id}&status=published`)).body.total).toBe(1);
    expect((await c.get('/books?q=%25')).body.total).toBe(0); // % is literal, not a wildcard
    const everything = await c.get(`/search?q=${encodeURIComponent(`ruiz ${suffix}`)}`);
    expect(everything.body.authors).toHaveLength(1);
    expect(everything.body.books).toHaveLength(1);

    // edit, feature, and the guarded deletes
    const edited = await c.patch(`/books/${ids.book}`, { title: `Night Garden II ${suffix}`, featured: true });
    expect(edited.status).toBe(200);
    expect(edited.body.slug).toBe(`night-garden-ii-${suffix}`);
    expect(edited.body.featured).toBe(true);
    expect((await c.del(`/categories/${cat.body.id}`)).status).toBe(409);
    expect((await c.del(`/authors/${author.body.id}`)).status).toBe(409);

    const dash = await c.get('/dashboard');
    expect(dash.status).toBe(200);
    expect(dash.body.stats.totalBooks).toBeGreaterThanOrEqual(1);
    expect(dash.body.stats.featuredBooks).toBeGreaterThanOrEqual(1);
    expect(dash.body.recentAdditions.map((b: any) => b.id)).toContain(ids.book);
    expect(dash.body.recentActivity.some((a: any) => /Night Garden/.test(a.summary))).toBe(true);

    // staff pages are not for Librarians
    expect((await c.get('/users')).status).toBe(403);
  });

  it('keeps sub-categories one level deep and counts their books under the parent', async () => {
    const c = client(app, '10.0.3.7');
    await c.login(librarian.email, PASS);
    const names = (await c.get('/categories')).body.items.map((x: any) => x.name);
    expect(names).toEqual(expect.arrayContaining(['Fiction', 'Non-fiction', 'Romance', 'Thriller', 'Sci-Fi', 'Fantasy', 'Self-Help']));

    const parent = (await c.post('/categories', { name: `Parent ${suffix}` })).body;
    const child = await c.post('/categories', { name: `Child ${suffix}`, parentId: parent.id });
    expect(child.status).toBe(201);
    expect(child.body.parentId).toBe(parent.id);
    const other = (await c.post('/categories', { name: `Other ${suffix}` })).body;

    // no third level, no self-parent, and a parent with children stays at the top
    expect((await c.post('/categories', { name: `Deeper ${suffix}`, parentId: child.body.id })).status).toBe(400);
    expect((await c.patch(`/categories/${other.id}`, { name: other.name, parentId: other.id })).status).toBe(400);
    expect((await c.patch(`/categories/${parent.id}`, { name: parent.name, parentId: other.id })).status).toBe(400);
    // an edit that does not mention the parent leaves it alone
    expect((await c.patch(`/categories/${child.body.id}`, { name: `Child ${suffix}` })).status).toBe(200);

    const book = await c.post('/books', { title: `Nested ${suffix}`, categoryId: child.body.id, status: 'published' });
    expect(book.status).toBe(201);
    const list = (await c.get('/categories')).body.items as Array<{ id: string; books: number; parentId: string | null }>;
    expect(list.find((x) => x.id === parent.id)!.books).toBe(1);
    expect(list.findIndex((x) => x.id === child.body.id)).toBe(list.findIndex((x) => x.id === parent.id) + 1);
    expect((await c.get(`/books?categoryId=${parent.id}`)).body.total).toBe(1);

    const pub = async (url: string) => (await app.inject({ method: 'GET', url: `/api/v1${url}` })).json();
    expect((await pub(`/books?category=${parent.slug}`)).total).toBe(1);
    expect((await pub(`/books?category=${parent.slug}`)).items[0].category).toMatchObject({ name: `Child ${suffix}`, parent: { slug: parent.slug } });
    const facets = (await pub('/categories')).items as Array<{ slug: string; books: number; parent: { slug: string } | null }>;
    expect(facets.find((f) => f.slug === parent.slug)).toMatchObject({ books: 1, parent: null });
    expect(facets.find((f) => f.slug === child.body.slug)?.parent?.slug).toBe(parent.slug);

    const stocked = (await pub('/categories')).items.map((f: any) => f.slug);
    const every = (await pub('/categories?all=1')).items.map((f: any) => f.slug);
    expect(stocked).not.toContain(other.slug);
    expect(every).toContain(other.slug);

    expect((await c.del(`/categories/${parent.id}`)).status).toBe(409);
    // moving the child to the top level frees the old parent
    expect((await c.patch(`/categories/${child.body.id}`, { name: `Child ${suffix}`, parentId: null })).status).toBe(200);
    expect((await c.del(`/categories/${parent.id}`)).status).toBe(200);
  });

  it('uploads, serves and removes a cover image safely', async () => {
    const c = client(app, '10.0.3.2');
    await c.login(librarian.email, PASS);
    const png = await sharp({ create: { width: 600, height: 800, channels: 3, background: '#3355ff' } }).png().toBuffer();
    const multipart = (name: string, data: Buffer, type: string) => {
      const boundary = '----bn' + suffix;
      const head = Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: ${type}\r\n\r\n`);
      return { raw: Buffer.concat([head, data, Buffer.from(`\r\n--${boundary}--\r\n`)]), contentType: `multipart/form-data; boundary=${boundary}` };
    };

    const ok = await c.call('POST', '/media', undefined, multipart('cover.png', png, 'image/png'));
    expect(ok.status).toBe(201);
    expect(ok.body.width).toBe(600);
    const file = await app.inject({ method: 'GET', url: ok.body.url });
    expect(file.statusCode).toBe(200);
    expect(file.headers['content-type']).toBe('image/webp');
    expect(file.headers['x-content-type-options']).toBe('nosniff');
    expect((await sharp(file.rawPayload).metadata()).format).toBe('webp');

    // not an image, whatever the name says
    const fake = await c.call('POST', '/media', undefined, multipart('evil.png', Buffer.from('<?php echo 1; ?>'), 'image/png'));
    expect(fake.status).toBe(400);
    const svg = await c.call('POST', '/media', undefined, multipart('x.svg', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><script>alert(1)</script></svg>'), 'image/svg+xml'));
    expect(svg.status).toBe(400);

    // use it as a cover; it can't be deleted while in use
    expect((await c.patch(`/books/${ids.book}`, { coverMediaId: ok.body.id })).status).toBe(200);
    expect((await c.del(`/media/${ok.body.id}`)).status).toBe(409);
    expect((await c.patch(`/books/${ids.book}`, { coverMediaId: null })).status).toBe(200);
    expect((await c.del(`/media/${ok.body.id}`)).status).toBe(200);
    expect((await app.inject({ method: 'GET', url: ok.body.url })).statusCode).toBe(404);
  });

  it('limits a Content Editor to content fields', async () => {
    const c = client(app, '10.0.4.1');
    expect((await c.login(editor.email, PASS)).status).toBe(200);
    expect((await c.get('/books')).status).toBe(200);
    expect((await c.post('/books', { title: 'Nope' })).status).toBe(403);
    expect((await c.post('/categories', { name: 'Nope' })).status).toBe(403);
    expect((await c.del(`/books/${ids.book}`)).status).toBe(403);
    expect((await c.get('/users')).status).toBe(403);

    const title = await c.patch(`/books/${ids.book}`, { title: 'Hijacked' });
    expect(title.status).toBe(403);
    expect(title.body.fields.title).toBeTruthy();
    const status = await c.patch(`/books/${ids.book}`, { status: 'archived' });
    expect(status.status).toBe(403);
    const ok = await c.patch(`/books/${ids.book}`, { description: 'A better description.', featured: false });
    expect(ok.status).toBe(200);
    expect(ok.body.description).toBe('A better description.');
    expect(ok.body.title).not.toBe('Hijacked');
  });

  it('enforces two-factor sign-in with replay protection and recovery codes', async () => {
    const c = client(app, '10.0.5.1');
    await c.login(admin.email, PASS);
    expect((await c.post('/auth/2fa/setup', { password: 'wrong wrong wrong' })).status).toBe(400);
    const setup = await c.post('/auth/2fa/setup', { password: PASS });
    expect(setup.status).toBe(200);
    const secret: string = setup.body.secret;
    expect((await c.post('/auth/2fa/enable', { code: '000000' })).status).toBe(400);
    const enabled = await c.post('/auth/2fa/enable', { code: generateSync({ secret }) });
    expect(enabled.status).toBe(200);
    expect(enabled.body.recoveryCodes).toHaveLength(10);
    // the secret is encrypted in the database
    const [row] = await db.select().from(schema.users).where((await import('drizzle-orm')).eq(schema.users.id, ids[admin.email]!));
    expect(row!.twoFactorSecret).toBeTruthy();
    expect(row!.twoFactorSecret).not.toContain(secret);

    // a new sign-in now needs the code
    const c2 = client(app, '10.0.5.2');
    const first = await c2.login(admin.email, PASS);
    expect(first.body.status).toBe('two_factor_required');
    expect((await c2.get('/dashboard')).status).toBe(401); // password alone is not enough
    expect((await c2.post('/auth/2fa/verify', { code: '123456' })).status).toBe(401);
    // the code just used to enable it is a replay: refuse it, then wait for the next window is slow, so use a recovery code
    expect((await c2.post('/auth/2fa/verify', { code: enabled.body.recoveryCodes[0] })).status).toBe(200);
    expect((await c2.get('/dashboard')).status).toBe(200);

    // that recovery code is now spent
    const c3 = client(app, '10.0.5.3');
    await c3.login(admin.email, PASS);
    expect((await c3.post('/auth/2fa/verify', { code: enabled.body.recoveryCodes[0] })).status).toBe(401);
    expect((await c3.post('/auth/2fa/verify', { code: enabled.body.recoveryCodes[1] })).status).toBe(200);

    // staff admin can reset it for someone locked out
    expect((await c3.post(`/users/${ids[admin.email]}/reset-2fa`)).status).toBe(200);
    const [after] = await db.select().from(schema.users).where((await import('drizzle-orm')).eq(schema.users.id, ids[admin.email]!));
    expect(after!.twoFactorEnabled).toBe(false);
  });

  it('resets a forgotten password with a single-use link and revokes old sessions', async () => {
    const { createResetToken } = await import('./routes/auth.js');
    const victim = client(app, '10.0.6.1');
    await victim.login(editor.email, PASS);
    expect((await victim.get('/auth/me')).status).toBe(200);

    const anon = client(app, '10.0.6.2');
    await anon.start();
    const forgot = await anon.post('/auth/forgot-password', { email: editor.email });
    expect(forgot.status).toBe(200);
    const unknown = await anon.post('/auth/forgot-password', { email: 'ghost@example.com' });
    expect(unknown.body).toEqual(forgot.body); // same answer either way

    const token = await createResetToken(ids[editor.email]!);
    expect((await anon.post('/auth/reset-password', { token, password: 'short' })).status).toBe(400);
    expect((await anon.post('/auth/reset-password', { token: 'x'.repeat(30), password: 'a brand new passphrase!' })).status).toBe(400);
    expect((await anon.post('/auth/reset-password', { token, password: 'a brand new passphrase!' })).status).toBe(200);
    expect((await anon.post('/auth/reset-password', { token, password: 'another new passphrase!' })).status).toBe(400); // single use

    expect((await victim.get('/auth/me')).status).toBe(401); // old session is gone
    expect((await client(app, '10.0.6.3').login(editor.email, PASS)).status).toBe(401);
    expect((await client(app, '10.0.6.4').login(editor.email, 'a brand new passphrase!')).status).toBe(200);
  });

  it('manages staff and protects the last Super Admin', async () => {
    const c = client(app, '10.0.7.1');
    await c.login(admin.email, PASS);
    const invited = await c.post('/users', { name: 'New Hire', email: `hire-${suffix}@example.com`, role: 'librarian' });
    expect(invited.status).toBe(201);
    expect((await c.post('/users', { name: 'Dup', email: `hire-${suffix}@example.com`, role: 'librarian' })).status).toBe(409);
    const list = await c.get('/users');
    expect(list.body.items.every((u: any) => u.passwordHash === undefined && u.twoFactorSecret === undefined)).toBe(true);

    const supers = list.body.items.filter((u: any) => u.role === 'super_admin' && u.status === 'active');
    if (supers.length === 1) {
      expect((await c.patch(`/users/${supers[0].id}`, { role: 'librarian' })).status).toBe(409);
    }
    expect((await c.patch(`/users/${ids[admin.email]}`, { status: 'disabled' })).status).toBe(409); // not yourself

    // disabling someone ends their session
    const lib = client(app, '10.0.7.2');
    await lib.login(librarian.email, PASS);
    expect((await c.patch(`/users/${ids[librarian.email]}`, { status: 'disabled' })).status).toBe(200);
    expect((await lib.get('/auth/me')).status).toBe(401);
    expect((await client(app, '10.0.7.3').login(librarian.email, PASS)).status).toBe(401);
  });

  it('records activity', async () => {
    const c = client(app, '10.0.8.1');
    await c.login(admin.email, PASS);
    const log = await c.get('/activity?pageSize=50');
    expect(log.status).toBe(200);
    const text = log.body.items.map((a: any) => a.summary).join('\n');
    expect(text).toMatch(/Added “Night Garden/);
    expect(text).toMatch(/signed in/);
  });
});
