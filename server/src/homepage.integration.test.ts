/**
 * Homepage content: draft, preview, publish, schedule, revert, and the featured-books rules.
 * Skipped unless TEST_DATABASE_URL is set (see integration.test.ts).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import { client } from './testkit.js';

const URL_ = process.env.TEST_DATABASE_URL;
if (URL_) process.env.DATABASE_URL = URL_;
process.env.UPLOAD_DIR = './uploads-test';

describe.skipIf(!URL_)('homepage content', () => {
  let app: FastifyInstance;
  let pool: typeof import('./db/client.js').pool;
  let dbm: typeof import('./db/client.js');
  const sfx = Date.now().toString(36);
  const PASS = 'correct horse battery staple';
  const users = {
    admin: { email: `ha-${sfx}@example.com`, name: 'Home Admin', role: 'super_admin' as const },
    librarian: { email: `hl-${sfx}@example.com`, name: 'Home Librarian', role: 'librarian' as const },
    editor: { email: `he-${sfx}@example.com`, name: 'Home Editor', role: 'content_editor' as const },
  };
  const ids: Record<string, string> = {};
  let ip = 0;
  const login = async (who: keyof typeof users) => {
    const c = client(app, `10.6.${Math.floor(++ip / 200)}.${ip % 200}`);
    expect((await c.login(users[who].email, PASS)).status).toBe(200);
    return c;
  };
  const pub = async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/homepage', remoteAddress: `10.5.0.${++ip % 250}` });
    return { status: res.statusCode, body: res.json(), headers: res.headers };
  };

  beforeAll(async () => {
    dbm = await import('./db/client.js');
    pool = dbm.pool;
    const { migrate } = await import('drizzle-orm/mysql2/migrator');
    await migrate(dbm.db, { migrationsFolder: fileURLToPath(new URL('../migrations', import.meta.url)) });
    const { hashPassword } = await import('./lib/password.js');
    const hash = await hashPassword(PASS);
    for (const u of Object.values(users)) {
      const [row] = await dbm.db.insert(dbm.schema.users).values({ ...u, passwordHash: hash }).$returningId();
      ids[u.email] = row!.id;
    }
    // start from "nothing published", whatever earlier runs left behind
    await dbm.db.delete(dbm.schema.homepageVersions);
    app = await (await import('./app.js')).buildApp();
  });
  afterAll(async () => {
    await dbm?.db.delete(dbm.schema.homepageVersions);
    await app?.close();
    await pool?.end();
  });

  it('serves the shipped design until something is published', async () => {
    const res = await pub();
    expect(res.status).toBe(200);
    expect(res.body.content).toEqual({ schemaVersion: 1 });
    expect(res.body.version).toBe('default');
    expect(Array.isArray(res.body.featuredBooks)).toBe(true);
    expect(res.headers['cache-control']).toBe('no-cache');
  });

  it('protects the editor by role', async () => {
    const lib = await login('librarian');
    expect((await lib.get('/homepage')).status).toBe(403);
    expect((await lib.call('PUT', '/homepage/draft', { content: { schemaVersion: 1 } })).status).toBe(403);
    const anon = client(app, '10.4.0.1');
    expect((await anon.get('/homepage')).status).toBe(401);
    const forged = await app.inject({ method: 'GET', url: '/api/v1/admin/homepage', headers: { cookie: 'openshelves_sid=not-a-real-session-token-at-all' }, remoteAddress: '10.4.0.2' });
    expect(forged.statusCode).toBe(401);
    const ed = await login('editor');
    expect((await ed.get('/homepage')).status).toBe(200);
    // an editor runs the homepage end to end (edit, publish, revert); they just can't do anything about books or people
    expect((await ed.post('/homepage/revert/00000000-0000-4000-8000-000000000000')).status).toBe(404); // allowed, but no such version
    expect((await lib.post('/homepage/publish', {})).status).toBe(403);
    expect((await lib.post('/homepage/reset', { publish: true })).status).toBe(403);
    expect((await ed.get('/users')).status).toBe(403);
    expect((await ed.get('/settings')).status).toBe(200);
    expect((await ed.call('PUT', '/settings', { softDelete: false })).status).toBe(403);
  });

  it('validates what is saved', async () => {
    const admin = await login('admin');
    const put = async (content: unknown) => (await admin.call('PUT', '/homepage/draft', { content })).status;
    expect(await put({ schemaVersion: 1 })).toBe(200);
    const evil = ['javascript:alert(1)', 'data:text/html,<script>', '//evil.example/x', 'ftp://x.y', 'file:///etc/passwd'];
    for (const bad of evil) {
      expect(await put({ schemaVersion: 1, announcement: { enabled: true, text: 'Hi', linkLabel: 'Go', linkUrl: bad, tone: 'dark', dismissible: true } }), bad).toBe(400);
      expect(await put({ schemaVersion: 1, sections: { hero: { visible: true, fields: { ctaUrl: bad } } } }), bad).toBe(400);
      expect(await put({ schemaVersion: 1, banners: [{ id: 'b1', enabled: true, title: 'T', text: '', buttonLabel: 'Go', buttonUrl: bad, tone: 'light', imageSrc: null }] }), bad).toBe(400);
    }
    for (const good of ['/library', '#pricing', 'https://example.com/a?b=1', 'mailto:hi@example.com', '']) {
      expect(await put({ schemaVersion: 1, sections: { hero: { visible: true, fields: { ctaUrl: good } } } }), good).toBe(200);
    }
    expect(await put({ schemaVersion: 1, extra: true })).toBe(400);
    expect(await put({ schemaVersion: 2 })).toBe(400);
    expect(await put({ schemaVersion: 1, order: ['faq', 'faq'] })).toBe(400);
    expect(await put({ schemaVersion: 1, testimonials: [{ id: 'a', enabled: true, quote: 'x'.repeat(501), name: 'n', role: 'r', rating: 5, plan: '' }] })).toBe(400);
    expect(await put({ schemaVersion: 1, testimonials: [{ id: 'a', enabled: true, quote: 'q', name: 'n', role: 'r', rating: 9, plan: '' }] })).toBe(400);
    expect(await put({ schemaVersion: 1, faq: [{ id: 'a', enabled: true, question: 'q', answer: 'a' }, { id: 'a', enabled: true, question: 'q2', answer: 'a2' }] })).toBe(400);
    expect(await put({ schemaVersion: 1, featured: { mode: 'sideways', ids: [], categorySlug: null, limit: 3 } })).toBe(400);
    expect(await put({ schemaVersion: 1, featured: { mode: 'newest', ids: [], categorySlug: null, limit: 99 } })).toBe(400);
    expect(await put({ schemaVersion: 1, banners: [{ id: 'b', enabled: true, title: 'T', text: '', buttonLabel: '', buttonUrl: '', tone: 'light', imageSrc: 'https://evil.example/x.png' }] })).toBe(400);
    expect(await put({ schemaVersion: 1, sections: { 'BAD ID': { visible: true, fields: {} } } })).toBe(400);
  });

  it('keeps drafts private, previews them, and publishes on request', async () => {
    const admin = await login('admin');
    const ed = await login('editor');
    const content = {
      schemaVersion: 1,
      announcement: { enabled: true, text: `Winter sale ${sfx}`, linkLabel: 'See offers', linkUrl: '#offers', tone: 'accent', dismissible: true },
      sections: { hero: { visible: true, fields: { heading1: `Stories ${sfx}`, ctaLabel: 'Join now', ctaUrl: '/library' } }, faq: { visible: false, fields: {} } },
      order: ['library', 'shelf'],
      banners: [{ id: 'b1', enabled: true, title: 'New season', text: 'Fresh picks', buttonLabel: 'Look', buttonUrl: '/library', tone: 'dark', imageSrc: null }],
    };
    expect((await ed.call('PUT', '/homepage/draft', { content })).status).toBe(200);
    expect((await pub()).body.content).toEqual({ schemaVersion: 1 }); // not public

    const draft = await admin.get('/homepage/draft');
    expect(draft.body.content.sections.hero.fields.heading1).toBe(`Stories ${sfx}`);
    expect(Array.isArray(draft.body.featuredBooks)).toBe(true);
    const state = (await admin.get('/homepage')).body;
    expect(state.unpublishedChanges).toBe(true);
    expect(state.hasDraft).toBe(true);

    const published = await admin.post('/homepage/publish', { note: 'first' });
    expect(published.body).toMatchObject({ ok: true, scheduled: false });
    const live = (await pub()).body;
    expect(live.content.sections.hero.fields.heading1).toBe(`Stories ${sfx}`);
    expect(live.content.announcement.text).toBe(`Winter sale ${sfx}`);
    expect(live.content.sections.faq.visible).toBe(false);
    expect((await admin.get('/homepage')).body.unpublishedChanges).toBe(false);
    expect((await admin.post('/homepage/publish', { publishAt: 'not a date' })).status).toBe(400);
  });

  it('reverts to an earlier version, and discards drafts', async () => {
    const admin = await login('admin');
    const first = (await admin.get('/homepage')).body.history[0];
    expect(first).toBeTruthy();
    const second = { schemaVersion: 1, sections: { hero: { visible: true, fields: { heading1: `Second ${sfx}` } } } };
    await admin.call('PUT', '/homepage/draft', { content: second });
    await admin.post('/homepage/publish', { note: 'second' });
    expect((await pub()).body.content.sections.hero.fields.heading1).toBe(`Second ${sfx}`);

    // revert the live site to the first version
    const reverted = await admin.post(`/homepage/revert/${first.id}`);
    expect(reverted.status).toBe(200);
    expect((await pub()).body.content.sections.hero.fields.heading1).toBe(`Stories ${sfx}`);
    // the revert is itself a version, so it can be undone too
    const hist = (await admin.get('/homepage')).body.history;
    expect(hist.length).toBeGreaterThanOrEqual(3);
    expect(hist[0].note).toMatch(/Reverted/);
    // the draft now matches live
    expect((await admin.get('/homepage')).body.unpublishedChanges).toBe(false);

    // a draft can be thrown away: the editor falls back to what is live
    await admin.call('PUT', '/homepage/draft', { content: second });
    expect((await admin.get('/homepage')).body.unpublishedChanges).toBe(true);
    const discarded = await admin.post('/homepage/discard');
    expect(discarded.body.content.sections.hero.fields.heading1).toBe(`Stories ${sfx}`);
    expect((await admin.get('/homepage')).body.unpublishedChanges).toBe(false);

    // load an old version into the draft without publishing
    await admin.post(`/homepage/restore/${hist[hist.length - 1].id}`);
    expect((await pub()).body.content.sections.hero.fields.heading1).toBe(`Stories ${sfx}`);
    expect((await admin.post('/homepage/revert/00000000-0000-4000-8000-000000000000')).status).toBe(404);
  });

  it('schedules a change that goes live by itself, and can cancel it', async () => {
    const admin = await login('admin');
    const later = { schemaVersion: 1, sections: { hero: { visible: true, fields: { heading1: `Later ${sfx}` } } } };
    await admin.call('PUT', '/homepage/draft', { content: later });
    const before = (await pub()).body.content.sections.hero.fields.heading1;
    const sched = await admin.post('/homepage/publish', { publishAt: new Date(Date.now() + 3600_000).toISOString() });
    expect(sched.body.scheduled).toBe(true);
    expect((await pub()).body.content.sections.hero.fields.heading1).toBe(before);
    const listed = (await admin.get('/homepage')).body;
    expect(listed.scheduled).toHaveLength(1);
    expect((await admin.post('/homepage/publish', { publishAt: new Date(Date.now() + 400 * 86400_000).toISOString() })).status).toBe(400);
    expect((await admin.del(`/homepage/scheduled/${listed.scheduled[0].id}`)).status).toBe(200);
    expect((await admin.get('/homepage')).body.scheduled).toHaveLength(0);

    // a scheduled version whose time has passed is live, with no job running
    // (newer than any earlier publish in this file, so let a few milliseconds pass first)
    await new Promise((r) => setTimeout(r, 30));
    await dbm.db.insert(dbm.schema.homepageVersions).values({ state: 'scheduled', payload: later, publishAt: new Date(Date.now() - 5), createdBy: ids[users.admin.email]! });
    expect((await pub()).body.content.sections.hero.fields.heading1).toBe(`Later ${sfx}`);
  });

  it('resets to the shipped design', async () => {
    const admin = await login('admin');
    const res = await admin.post('/homepage/reset', { publish: true });
    expect(res.body).toMatchObject({ ok: true, published: true });
    expect((await pub()).body.content).toEqual({ schemaVersion: 1 });
  });

  it('chooses featured books by hand or by rule, showing only public ones', async () => {
    const admin = await login('admin');
    const lib = await login('librarian');
    const cat = (await lib.post('/categories', { name: `Home Cat ${sfx}` })).body;
    const mk = async (title: string, extra: object) => (await lib.post('/books', { title: `${title} ${sfx}`, categoryId: cat.id, ...extra })).body;
    const a = await mk('Alpha', { status: 'published', rating: 3.5 });
    const b = await mk('Bravo', { status: 'published', rating: 4.9 });
    const c = await mk('Charlie', { status: 'published' }); // no rating
    const d = await mk('Delta', { status: 'draft', rating: 5 });
    const e = await mk('Echo', { status: 'coming_soon', rating: 4.2, featured: true });
    expect([a, b, c, d, e].every((x) => x.id)).toBe(true);
    // views: bravo 2, alpha 1
    for (const [slug, ips] of [[b.slug, ['10.3.0.1', '10.3.0.2']], [a.slug, ['10.3.0.1']]] as const) for (const addr of ips) await app.inject({ method: 'GET', url: `/api/v1/books/${slug}`, remoteAddress: addr });

    const resolve = async (featured: object) => {
      const r = await admin.post('/homepage/resolve-featured', { featured });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      return r.body.items.map((x: any) => x.title.replace(` ${sfx}`, ''));
    };
    const base = { ids: [], categorySlug: `home-cat-${sfx}`, limit: 10 };

    expect(await resolve({ ...base, mode: 'category' })).toEqual(['Echo', 'Charlie', 'Bravo', 'Alpha']); // newest first, no draft
    expect(await resolve({ ...base, mode: 'top_rated' })).toEqual(expect.arrayContaining(['Bravo']));
    const rated = await admin.post('/homepage/resolve-featured', { featured: { ...base, categorySlug: null, mode: 'top_rated', limit: 12 } });
    const ratedTitles = rated.body.items.map((x: any) => x.title.replace(` ${sfx}`, ''));
    // 4.9 before 3.5 (other tests' books share the table and the list is cut at the limit, so Alpha may be cut off, which also means Bravo ranks higher)
    expect(ratedTitles).toContain('Bravo');
    if (ratedTitles.includes('Alpha')) expect(ratedTitles.indexOf('Bravo')).toBeLessThan(ratedTitles.indexOf('Alpha'));
    expect(ratedTitles).not.toContain('Delta'); // a draft, even at 5 stars
    const viewed = await admin.post('/homepage/resolve-featured', { featured: { ...base, mode: 'most_viewed' } });
    const viewedTitles = viewed.body.items.map((x: any) => x.title.replace(` ${sfx}`, ''));
    expect(viewedTitles.indexOf('Bravo')).toBeGreaterThanOrEqual(0);
    // 2 views before 1. Other tests' books share the table and the list is cut at the limit, so Alpha may be cut off, which also means Bravo ranks higher.
    if (viewedTitles.includes('Alpha')) expect(viewedTitles.indexOf('Bravo')).toBeLessThan(viewedTitles.indexOf('Alpha'));
    expect(await resolve({ ...base, mode: 'featured', categorySlug: null, limit: 12 })).toContain('Echo');
    expect(await resolve({ ...base, mode: 'category', limit: 2 })).toHaveLength(2);
    expect(await resolve({ ids: [], categorySlug: null, limit: 3, mode: 'category' })).toEqual([]); // a category rule needs a category
    expect(await resolve({ ids: [], categorySlug: 'no-such-category', limit: 3, mode: 'category' })).toEqual([]);

    // by hand: the order given, drafts and unknown ids dropped
    expect(await resolve({ mode: 'manual', ids: [c.id, d.id, a.id, '00000000-0000-4000-8000-000000000000', b.id], categorySlug: null, limit: 12 })).toEqual(['Charlie', 'Alpha', 'Bravo']);
    expect(await resolve({ mode: 'manual', ids: [c.id, a.id, b.id], categorySlug: null, limit: 2 })).toEqual(['Charlie', 'Alpha']);

    // published: the homepage gets the books resolved, and a deleted one is gone at once
    await admin.call('PUT', '/homepage/draft', { content: { schemaVersion: 1, featured: { mode: 'manual', ids: [c.id, a.id, b.id], categorySlug: null, limit: 6 } } });
    await admin.post('/homepage/publish', {});
    let live = (await pub()).body;
    expect(live.featuredBooks.map((x: any) => x.title.replace(` ${sfx}`, ''))).toEqual(['Charlie', 'Alpha', 'Bravo']);
    expect(live.featuredBooks[0].description).toBeNull();
    await lib.del(`/books/${a.id}`);
    live = (await pub()).body;
    expect(live.featuredBooks.map((x: any) => x.title.replace(` ${sfx}`, ''))).toEqual(['Charlie', 'Bravo']);
    await admin.post('/homepage/reset', { publish: true });
  });

  it('accepts a banner image upload and refuses unsafe ones', async () => {
    const admin = await login('admin');
    const boundary = '----hp' + sfx;
    const form = (name: string, data: Buffer, type: string) => ({
      raw: Buffer.concat([Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: ${type}\r\n\r\n`), data, Buffer.from(`\r\n--${boundary}--\r\n`)]),
      contentType: `multipart/form-data; boundary=${boundary}`,
    });
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="60"><rect width="120" height="60" fill="#ff6b5d"/></svg>');
    const ok = await admin.call('POST', '/homepage/assets', undefined, form('banner.svg', svg, 'image/svg+xml'));
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    expect(ok.body.src).toMatch(/^media:/);
    const bad = await admin.call('POST', '/homepage/assets', undefined, form('x.svg', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>'), 'image/svg+xml'));
    expect(bad.status).toBe(400);
    const lib = await login('librarian');
    expect((await lib.call('POST', '/homepage/assets', undefined, form('banner.svg', svg, 'image/svg+xml'))).status).toBe(403);
  });
});
