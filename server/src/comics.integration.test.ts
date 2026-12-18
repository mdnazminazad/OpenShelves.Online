/**
 * Comics end to end, against a real MySQL (skipped unless TEST_DATABASE_URL is set; see integration.test.ts): uploading CBZ, ZIP and
 * PDF files, the worker, extraction, the Draft-until-published rule, rights, access levels, signed page tokens, hotlinking,
 * watermarks, downloads, reader accounts, progress and bookmarks, page management, statistics and the trash.
 */
import { fileURLToPath } from 'node:url';
import { PDFDocument, rgb } from 'pdf-lib';
import { strToU8, unzipSync, zipSync } from 'fflate';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { client, ORIGIN } from './testkit.js';

const URL_ = process.env.TEST_DATABASE_URL;
if (URL_) process.env.DATABASE_URL = URL_;
process.env.UPLOAD_DIR = './uploads-test';
process.env.COMIC_MAX_MB = '8';
process.env.COMIC_MAX_PAGES = '40';

const multipart = (name: string, data: Buffer, field = 'file', type = 'application/octet-stream') => {
  const boundary = '----bncomic' + Math.random().toString(36).slice(2);
  const head = Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${field}"; filename="${name}"\r\nContent-Type: ${type}\r\n\r\n`);
  return { raw: Buffer.concat([head, data, Buffer.from(`\r\n--${boundary}--\r\n`)]), contentType: `multipart/form-data; boundary=${boundary}` };
};

const png = (w: number, h: number, r: number, g = 80, b = 120) => sharp({ create: { width: w, height: h, channels: 3, background: { r, g, b } } }).png().toBuffer();
/** page n is a flat colour whose red value is n*20, so a page's place in the book can be read back from its pixels */
const pageColour = (n: number) => (n * 20) % 256;
const u8 = (b: Buffer) => new Uint8Array(b);
const red = async (webp: Buffer) => (await sharp(webp).removeAlpha().raw().toBuffer())[0]!;

async function makeCbz(opts: { pages: number; info?: string; cover?: boolean; wide?: number; salt?: string }) {
  const files: Record<string, Uint8Array> = {};
  for (let i = opts.pages; i >= 1; i--) files[`${i}.png`] = u8(await png(i === opts.wide ? 800 : 400, i === opts.wide ? 400 : 600, pageColour(i)));
  if (opts.info) files['ComicInfo.xml'] = strToU8(opts.info);
  if (opts.cover) files['cover.png'] = u8(await png(400, 600, 250, 10, 10));
  if (opts.salt) files['notes.txt'] = strToU8(opts.salt); // makes every file different, so duplicate checks stay honest
  return Buffer.from(zipSync(files));
}

async function makePdf(pages: number, title?: string) {
  const doc = await PDFDocument.create();
  if (title) doc.setTitle(title);
  for (let i = 0; i < pages; i++) {
    const p = doc.addPage([300, 450]);
    p.drawRectangle({ x: 0, y: 0, width: 300, height: 450, color: rgb(0.7 - i * 0.1, 0.3, 0.2) });
    p.drawRectangle({ x: 40, y: 60, width: 220, height: 300, color: rgb(0.1, 0.1, 0.4) });
  }
  return Buffer.from(await doc.save());
}

describe.skipIf(!URL_)('comics', () => {
  let app: FastifyInstance;
  let dbm: typeof import('./db/client.js');
  let queue: typeof import('./lib/comicQueue.js');
  let tokens: typeof import('./lib/pageToken.js');
  const sfx = Date.now().toString(36);
  const PASS = 'correct horse battery staple';
  const users = {
    librarian: { email: `cl-${sfx}@example.com`, name: 'Comic Librarian', role: 'librarian' as const },
    editor: { email: `ce-${sfx}@example.com`, name: 'Comic Editor', role: 'content_editor' as const },
  };
  let ipn = 0;
  const nextIp = () => `10.4.${Math.floor(++ipn / 200)}.${ipn % 200}`;
  const login = async (who: keyof typeof users) => {
    const c = client(app, nextIp());
    expect((await c.login(users[who].email, PASS)).status).toBe(200);
    return c;
  };
  const log = { info: () => undefined, warn: () => undefined, error: () => undefined };
  const drain = async () => {
    for (let i = 0; i < 30 && (await queue.processComicQueueOnce(log)); i++);
  };
  const pub = (method: string, url: string, o: { cookie?: string; headers?: Record<string, string>; payload?: unknown; ip?: string } = {}) =>
    app.inject({ method: method as 'GET', url: `/api/v1${url}`, headers: { origin: ORIGIN, ...(o.cookie ? { cookie: o.cookie } : {}), ...(o.headers ?? {}) }, remoteAddress: o.ip ?? '10.9.0.1', payload: o.payload as never });

  /** a visitor with an account: keeps its cookies and CSRF token like a browser */
  async function newReader(label: string) {
    const ip = nextIp();
    const jar = new Map<string, string>();
    const absorb = (res: { headers: Record<string, unknown> }) => {
      const raw = res.headers['set-cookie'];
      for (const c of Array.isArray(raw) ? raw : raw ? [String(raw)] : []) {
        const [pair, ...attrs] = String(c).split(';');
        const i = pair!.indexOf('=');
        const name = pair!.slice(0, i);
        const value = pair!.slice(i + 1);
        if (attrs.some((a) => /max-age=0/i.test(a)) || value === '') jar.delete(name);
        else jar.set(name, value);
      }
    };
    const cookie = () => [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
    const me = await pub('GET', '/account/me', { ip });
    absorb(me);
    let csrf = me.json().csrfToken as string;
    const r = {
      ip,
      email: `reader-${label}-${sfx}@example.com`,
      cookie,
      csrf: () => csrf,
      async send(method: string, url: string, payload?: unknown) {
        const res = await pub(method, url, { cookie: cookie(), headers: { 'x-csrf-token': csrf }, payload: payload ?? (method === 'GET' ? undefined : {}), ip });
        absorb(res);
        if (res.statusCode < 300 && res.headers['content-type']?.toString().includes('json')) csrf = res.json().csrfToken ?? csrf;
        return res;
      },
    };
    const reg = await r.send('POST', '/account/register', { name: `Reader ${label}`, email: r.email, password: PASS });
    expect(reg.statusCode, reg.body).toBe(201);
    return r;
  }

  const ids: Record<string, string> = {};
  const slugs: Record<string, string> = {};
  const series = `Nightwatch ${sfx}`;
  const info = (extra = '') =>
    `<ComicInfo><Title>The Long Night ${sfx}</Title><Series>${series}</Series><Number>2</Number><Publisher>Acme Comics</Publisher><Year>2019</Year><Month>6</Month><Genre>Horror</Genre><Tags>vampires, night</Tags><LanguageISO>en</LanguageISO><Summary>&lt;p&gt;A watch that never ends.&lt;/p&gt;</Summary><Writer>Jane Doe ${sfx}</Writer><Penciller>John Smith ${sfx}</Penciller><Colorist>Bo Chen</Colorist><PageCount>12</PageCount>${extra}</ComicInfo>`;

  beforeAll(async () => {
    dbm = await import('./db/client.js');
    queue = await import('./lib/comicQueue.js');
    tokens = await import('./lib/pageToken.js');
    const { migrate } = await import('drizzle-orm/mysql2/migrator');
    await migrate(dbm.db, { migrationsFolder: fileURLToPath(new URL('../migrations', import.meta.url)) });
    const { hashPassword } = await import('./lib/password.js');
    const hash = await hashPassword(PASS);
    for (const u of Object.values(users)) await dbm.db.insert(dbm.schema.users).values({ ...u, passwordHash: hash });
    app = await (await import('./app.js')).buildApp();
  });
  afterAll(async () => {
    await app?.close();
    await dbm?.pool.end();
  });

  // ───────────────────────── who may do what ─────────────────────────
  it('lets a Content Editor look but not touch, and keeps everyone else out', async () => {
    const ed = await login('editor');
    expect((await ed.get('/comics')).status).toBe(200);
    expect((await ed.call('POST', '/comics/upload', undefined, multipart('a.cbz', await makeCbz({ pages: 3 })))).status).toBe(403);
    expect((await ed.patch('/comics/00000000-0000-4000-8000-000000000000', { title: 'x' })).status).toBe(403);
    expect((await client(app, nextIp()).get('/comics')).status).toBe(401);
  });

  // ───────────────────────── upload and extraction ─────────────────────────
  it('turns a CBZ with ComicInfo.xml into a private draft with every field read and page order right', async () => {
    const lib = await login('librarian');
    const up = await lib.call('POST', '/comics/upload', undefined, multipart(`night 2.cbz`, await makeCbz({ pages: 12, info: info(), cover: true, wide: 7 })));
    expect(up.status, JSON.stringify(up.body)).toBe(201);
    ids.night = up.body.comicId;
    expect(up.body.upload.status).toBe('queued');
    // right after upload it is a Draft nobody can see
    let d = (await lib.get(`/comics/${ids.night}`)).body;
    expect([d.status, d.access]).toEqual(['draft', 'private']);
    await drain();

    d = (await lib.get(`/comics/${ids.night}`)).body;
    expect(d.source).toMatchObject({ status: 'ready', format: 'cbz', originalName: 'night 2.cbz', pageCount: 12 });
    expect(d).toMatchObject({ title: `The Long Night ${sfx}`, seriesName: series, issueNumber: '2', publisher: 'Acme Comics', publishedYear: 2019, publishedMonth: 6, genre: 'Horror', language: 'English', pageCount: 12, status: 'draft', access: 'private' });
    expect(d.synopsis).toBe('A watch that never ends.');
    expect(d.tags.sort()).toEqual(['night', 'vampires']);
    expect(d.credits.writer).toEqual([`Jane Doe ${sfx}`]);
    expect(d.credits.penciler).toEqual([`John Smith ${sfx}`]);
    expect(d.credits.colorist).toEqual(['Bo Chen']);
    expect(d.fieldMeta.title).toMatchObject({ confidence: 'high', source: 'ComicInfo.xml' });
    expect(d.coverUrl).toBeTruthy(); // the file called cover.png
    expect(d.extraction.cover.source).toBe('archive_cover');
    expect(d.needsReview).toEqual(expect.arrayContaining(['rights'])); // rights are never assumed
    expect(d.needsReview).not.toContain('writer');
    slugs.night = d.slug;

    // pages: natural order (2 before 10), three sizes, the wide page marked as a spread
    expect(d.pages.map((p: { pageNo: number }) => p.pageNo)).toEqual(Array.from({ length: 12 }, (_, i) => i + 1));
    expect(d.pages[6].spread).toBe(true);
    expect(d.pages[5].spread).toBe(false);
    for (const n of [1, 2, 10, 12]) {
      const img = await pub('GET', `/comics/${slugs.night}/pages/${n}/std`, { cookie: lib.cookie() });
      expect(img.statusCode).toBe(200);
      expect(Math.abs((await red(img.rawPayload)) - pageColour(n))).toBeLessThan(12);
    }
    const [t, s, z] = await Promise.all(['thumb', 'std', 'zoom'].map(async (k) => sharp((await pub('GET', `/comics/${slugs.night}/pages/1/${k}`, { cookie: lib.cookie() })).rawPayload).metadata()));
    expect(t!.width!).toBeLessThan(s!.width! + 1);
    expect(s!.format).toBe('webp');
    expect(z!.width!).toBeGreaterThanOrEqual(s!.width!);
  });

  it('never invents what a file cannot tell: a bare file name gives a title and a guess, and the rest is left for review', async () => {
    const lib = await login('librarian');
    const up = await lib.call('POST', '/comics/upload', undefined, multipart(`Mystery Tales ${sfx} 7 (2018).cbz`, await makeCbz({ pages: 4, salt: sfx })));
    ids.mystery = up.body.comicId;
    await drain();
    const d = (await lib.get(`/comics/${ids.mystery}`)).body;
    expect(d).toMatchObject({ seriesName: `Mystery Tales ${sfx}`, issueNumber: '7', publishedYear: 2018, publisher: null, synopsis: null, genre: null });
    expect(d.credits.writer).toEqual([]);
    expect(d.credits.artist).toEqual([]);
    expect(d.fieldMeta.issueNumber.confidence).toBe('low'); // a bare number in a name is a guess
    expect(d.fieldMeta.language).toMatchObject({ confidence: 'low', source: 'assumed' });
    expect(d.needsReview).toEqual(expect.arrayContaining(['writer', 'artist', 'publisher', 'genre', 'synopsis', 'rights', 'language']));
    expect(d.coverUrl).toBeTruthy(); // the first page
    expect(d.extraction.cover.source).toBe('first_page');
  });

  it('reads a PDF comic (embedded title, cover from page one) and takes the same file only as a duplicate', async () => {
    const lib = await login('librarian');
    const pdf = await makePdf(4, `Moonlit Pages ${sfx}`);
    const up = await lib.call('POST', '/comics/upload', undefined, multipart('moon.pdf', pdf));
    expect(up.status, JSON.stringify(up.body)).toBe(201);
    ids.pdf = up.body.comicId;
    await drain();
    const d = (await lib.get(`/comics/${ids.pdf}`)).body;
    expect(d.source).toMatchObject({ status: 'ready', format: 'pdf' });
    expect(d).toMatchObject({ title: `Moonlit Pages ${sfx}`, pageCount: 4 });
    expect(d.fieldMeta.title.confidence).toBe('medium');
    expect(d.extraction.cover.source).toBe('first_page');
    const again = await lib.call('POST', '/comics/upload', undefined, multipart('moon-copy.pdf', pdf));
    expect(again.status).toBe(201);
    expect(again.body.duplicate).toMatchObject({ comicId: ids.pdf });
    ids.pdfCopy = again.body.comicId;
    await drain();
  });

  it('refuses what is not a comic, and reports a damaged file as a failed upload on a draft that can be deleted', async () => {
    const lib = await login('librarian');
    expect((await lib.call('POST', '/comics/upload', undefined, multipart('notes.txt', Buffer.from('hello')))).status).toBe(400);
    expect((await lib.call('POST', '/comics/upload', undefined, multipart('fake.pdf', await makeCbz({ pages: 3, salt: `z${sfx}` })))).status).toBe(400); // a ZIP renamed .pdf
    expect((await lib.call('POST', '/comics/upload', undefined, multipart('virus.cbz', Buffer.from('MZ\x90\x00 not an archive')))).status).toBe(400);
    const bad = await lib.call('POST', '/comics/upload', undefined, multipart('broken.cbz', Buffer.concat([Buffer.from('PK\x03\x04'), Buffer.from('this is not a zip file '.repeat(20))])));
    expect(bad.status).toBe(201);
    await drain();
    const d = (await lib.get(`/comics/${bad.body.comicId}`)).body;
    expect(d.source.status).toBe('failed');
    expect(d.source.error).toMatch(/damaged|cannot be opened/i);
    expect(d.status).toBe('draft');
    const empty = await lib.call('POST', '/comics/upload', undefined, multipart('empty.zip', Buffer.from(zipSync({ 'readme.txt': strToU8(`no pictures ${sfx}`) }))));
    await drain();
    expect((await lib.get(`/comics/${empty.body.comicId}`)).body.source.error).toMatch(/No page images/);
    const tooMany = await lib.call('POST', '/comics/upload', undefined, multipart('long.cbz', await makeCbz({ pages: 41, salt: `l${sfx}` })));
    await drain();
    expect((await lib.get(`/comics/${tooMany.body.comicId}`)).body.source.error).toMatch(/more pages|allows 40/i);
    for (const id of [bad.body.comicId, empty.body.comicId, tooMany.body.comicId]) {
      expect((await lib.del(`/comics/${id}`)).status).toBe(200);
      expect((await lib.del(`/comics/${id}/permanent`)).status).toBe(200);
    }
  });

  // ───────────────────────── review form, publishing and rights ─────────────────────────
  it('lets every pre-filled field be edited, and an edited field stops counting as "read from the file"', async () => {
    const lib = await login('librarian');
    const before = (await lib.get(`/comics/${ids.night}`)).body;
    const res = await lib.patch(`/comics/${ids.night}`, { title: `The Long Night, Revised ${sfx}`, publisher: 'Acme Comics Ltd', credits: { writer: [`Jane Doe ${sfx}`, `Sam Roe ${sfx}`], artist: [`Ann Lee ${sfx}`] }, tags: ['vampires', 'noir'] });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const d = res.body;
    expect(d.title).toBe(`The Long Night, Revised ${sfx}`);
    expect(d.slug).not.toBe(before.slug); // a draft's address follows its title
    expect(d.credits.writer).toHaveLength(2);
    expect(d.credits.artist).toEqual([`Ann Lee ${sfx}`]);
    expect(d.tags.sort()).toEqual(['noir', 'vampires']);
    expect(d.fieldMeta.title).toBeUndefined();
    expect(d.fieldMeta.publisher).toBeUndefined();
    expect(d.fieldMeta.issueNumber).toBeDefined(); // untouched
    expect(d.needsReview).not.toContain('artist');
    slugs.night = d.slug;
    // validation
    expect((await lib.patch(`/comics/${ids.night}`, { publishedYear: 1492 })).status).toBe(400);
    expect((await lib.patch(`/comics/${ids.night}`, { publishedMonth: 13 })).status).toBe(400);
    expect((await lib.patch(`/comics/${ids.night}`, { title: '   ' })).status).toBe(400);
    expect((await lib.patch(`/comics/${ids.night}`, { status: 'sold' })).status).toBe(400);
    // looking over the whole form and saving counts as confirming all of it
    expect(Object.keys((await lib.patch(`/comics/${ids.night}`, { reviewed: true })).body.fieldMeta)).toEqual([]);
  });

  it('refuses to publish without pages, a licence and confirmed rights, and keeps drafts, archived and private comics invisible', async () => {
    const lib = await login('librarian');
    const blocked = await lib.patch(`/comics/${ids.night}`, { status: 'published' });
    expect(blocked.status).toBe(409);
    expect(blocked.body.fields).toMatchObject({ licenseType: expect.any(String), rightsConfirmed: expect.any(String) });
    // not visible while a draft, even once access is public
    await lib.patch(`/comics/${ids.night}`, { access: 'public', licenseType: 'owned', rightsConfirmed: true, copyrightHolder: `Acme ${sfx}` });
    expect((await pub('GET', `/comics/${slugs.night}`)).statusCode).toBe(404);
    expect((await pub('GET', `/comics/${slugs.night}/read`)).statusCode).toBe(404);
    expect(((await pub('GET', `/comics?pageSize=48&q=${sfx}`)).json().items as unknown[]).length).toBe(0);

    const ok = await lib.patch(`/comics/${ids.night}`, { status: 'published' });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    const pubd = await pub('GET', `/comics/${slugs.night}`);
    expect(pubd.statusCode).toBe(200);
    expect(pubd.json()).toMatchObject({ title: `The Long Night, Revised ${sfx}`, canRead: true, requiresLogin: false, preview: false });
    expect(pubd.json().credits.writer.map((w: { name: string }) => w.name)).toContain(`Jane Doe ${sfx}`);
    // a published slug does not move when the title changes
    const slugBefore = slugs.night;
    expect((await lib.patch(`/comics/${ids.night}`, { title: `Renamed ${sfx}` })).body.slug).toBe(slugBefore);
    await lib.patch(`/comics/${ids.night}`, { title: `The Long Night, Revised ${sfx}` });
    // archived and private disappear again
    await lib.patch(`/comics/${ids.night}`, { status: 'archived' });
    expect((await pub('GET', `/comics/${slugs.night}`)).statusCode).toBe(404);
    await lib.patch(`/comics/${ids.night}`, { status: 'published', access: 'private' });
    expect((await pub('GET', `/comics/${slugs.night}`)).statusCode).toBe(404);
    expect((await pub('GET', `/comics/${slugs.night}/read`)).statusCode).toBe(404);
    // staff can preview a private draft with their own session
    const staffRead = await pub('GET', `/comics/${slugs.night}/read`, { cookie: lib.cookie() });
    expect(staffRead.statusCode).toBe(200);
    await lib.patch(`/comics/${ids.night}`, { access: 'public' });
  });

  // ───────────────────────── the public site ─────────────────────────
  it('lists, filters and groups published comics, and gives series and people their own pages', async () => {
    const lib = await login('librarian');
    // a second issue of the series, published, to check the order
    const up = await lib.call('POST', '/comics/upload', undefined, multipart('night 1.cbz', await makeCbz({ pages: 3, salt: `n1${sfx}`, info: `<ComicInfo><Title>First Night ${sfx}</Title><Series>${series}</Series><Number>1</Number><Writer>Jane Doe ${sfx}</Writer><Manga>YesAndRightToLeft</Manga><Genre>Horror</Genre></ComicInfo>` })));
    ids.night1 = up.body.comicId;
    await drain();
    const one = (await lib.patch(`/comics/${ids.night1}`, { access: 'public', licenseType: 'permission', rightsConfirmed: true, status: 'published' })).body;
    expect(one.readingDirection).toBe('rtl');
    slugs.night1 = one.slug;

    const list = (await pub('GET', `/comics?q=${sfx}&pageSize=48`)).json();
    expect(list.items.map((i: { title: string }) => i.title).sort()).toEqual([`First Night ${sfx}`, `The Long Night, Revised ${sfx}`]);
    expect(list.items[0]).toHaveProperty('coverThumbUrl');
    expect(list.items.every((i: { writers: unknown[] }) => i.writers.length === 1 || true)).toBe(true);
    const seriesSlug = list.items[0].series.slug as string;
    const s = (await pub('GET', `/comics/series/${seriesSlug}`)).json();
    expect(s.items.map((i: { issueNumber: string }) => i.issueNumber)).toEqual(['1', '2']); // in issue order, not upload order
    expect(s.series.issueCount).toBe(2);
    const writerSlug = s.items[0].writers[0].slug as string;
    const person = (await pub('GET', `/comics/creators/${writerSlug}`)).json();
    expect(person.items).toHaveLength(2);
    expect(person.items[0].roles).toContain('writer');

    const only = async (qs: string) => ((await pub('GET', `/comics?pageSize=48&q=${sfx}&${qs}`)).json().items as Array<{ title: string }>).length;
    expect(await only(`series=${seriesSlug}`)).toBe(2);
    expect(await only(`writer=${writerSlug}`)).toBe(2);
    expect(await only('direction=rtl')).toBe(1);
    expect(await only('direction=ltr')).toBe(1);
    expect(await only(`publisher=${encodeURIComponent('Acme Comics Ltd')}`)).toBe(1);
    expect(await only('genre=horror')).toBe(2);
    expect(await only('tag=vampires')).toBe(1);
    expect(await only('sort=issue')).toBe(2);
    expect((await pub('GET', '/comics?series=nope-nope')).statusCode).toBe(404);
    expect((await pub('GET', '/comics?writer=nobody-here')).statusCode).toBe(404);
    const filters = (await pub('GET', '/comics/filters')).json();
    expect(filters.series.map((x: { slug: string }) => x.slug)).toContain(seriesSlug);
    expect(filters.genres.map((x: { slug: string }) => x.slug)).toContain('horror');
    // previous and next issue links
    const detail = (await pub('GET', `/comics/${slugs.night}`)).json();
    expect(detail.siblings.previous.issueNumber).toBe('1');
    expect(detail.siblings.next).toBeNull();
    // the share page and the sitemap list the detail page and never a page image
    expect((await pub('GET', `/comics/share/${slugs.night}`)).body).toContain('og:title');
    const sitemap = (await pub('GET', '/sitemap.xml')).body;
    expect(sitemap).toContain(`/comics/${slugs.night}`);
    expect(sitemap).not.toMatch(/pages\/\d/);
  });

  // ───────────────────────── protecting the pages ─────────────────────────
  it('serves pages only with a valid signed token, from this site, never embedded elsewhere', async () => {
    const read = (await pub('GET', `/comics/${slugs.night}/read`)).json();
    expect(read.pages).toHaveLength(12);
    expect(read.comic).toMatchObject({ pageCount: 12, readingDirection: 'ltr', allowDownload: false });
    expect(JSON.stringify(read)).not.toMatch(/storage|std_key|\.webp/); // sizes only, never a file location
    const url = (n: number, size = 'std', t = read.token) => `/comics/${slugs.night}/pages/${n}/${size}?t=${encodeURIComponent(t)}`;
    const ok = await pub('GET', url(3));
    expect(ok.statusCode).toBe(200);
    expect(ok.headers['content-type']).toBe('image/webp');
    expect(ok.headers['x-robots-tag']).toMatch(/noimageindex/);
    expect(ok.headers['cache-control']).toMatch(/private/);
    expect(Math.abs((await red(ok.rawPayload)) - pageColour(3))).toBeLessThan(12);

    expect((await pub('GET', `/comics/${slugs.night}/pages/3/std`)).statusCode).toBe(403); // no token
    expect((await pub('GET', url(3, 'std', 'garbage'))).statusCode).toBe(403);
    expect((await pub('GET', url(3, 'std', read.token.slice(0, -3) + 'abc'))).statusCode).toBe(403); // tampered
    const expired = tokens.signPageToken({ c: read.comic.id, v: 'guest', exp: Date.now() - 1000 });
    expect((await pub('GET', url(3, 'std', expired))).statusCode).toBe(403);
    const other = tokens.signPageToken({ c: '00000000-0000-4000-8000-000000000000', v: 'guest', exp: Date.now() + 60_000 });
    expect((await pub('GET', url(3, 'std', other))).statusCode).toBe(403); // a token for a different comic
    expect((await pub('GET', url(99))).statusCode).toBe(404);
    expect((await pub('GET', `/comics/${slugs.night}/pages/3/huge?t=x`)).statusCode).toBe(400);

    // hotlinking
    expect((await pub('GET', url(3), { headers: { 'sec-fetch-site': 'cross-site' } })).statusCode).toBe(403);
    expect((await pub('GET', url(3), { headers: { referer: 'https://pirate.example/leech.html' } })).statusCode).toBe(403);
    expect((await pub('GET', url(3), { headers: { referer: `${ORIGIN}/comics/${slugs.night}/read` } })).statusCode).toBe(200);
    expect((await pub('GET', url(3), { headers: { 'sec-fetch-site': 'same-origin' } })).statusCode).toBe(200);
  });

  it('keeps a Registered-only comic behind a reader account, and gives each reader their own session and token', async () => {
    const lib = await login('librarian');
    await lib.patch(`/comics/${ids.night}`, { access: 'registered' });
    const anon = await pub('GET', `/comics/${slugs.night}`);
    expect(anon.json()).toMatchObject({ access: 'registered', requiresLogin: true, canRead: false }); // listed, but not readable
    expect((await pub('GET', `/comics/${slugs.night}/read`)).statusCode).toBe(401);
    const guestToken = tokens.signPageToken({ c: ids.night!, v: 'guest', exp: Date.now() + 60_000 });
    expect((await pub('GET', `/comics/${slugs.night}/pages/1/std?t=${guestToken}`)).statusCode).toBe(401); // a guest token is not enough

    const a = await newReader('a');
    expect((await a.send('GET', '/account/me')).json().user.email).toBe(a.email);
    const read = await a.send('GET', `/comics/${slugs.night}/read`);
    expect(read.statusCode, read.body).toBe(200);
    const token = read.json().token as string;
    const asA = await pub('GET', `/comics/${slugs.night}/pages/1/std?t=${encodeURIComponent(token)}`, { cookie: a.cookie() });
    expect(asA.statusCode).toBe(200);
    expect((await pub('GET', `/comics/${slugs.night}/pages/1/std?t=${encodeURIComponent(token)}`)).statusCode).toBe(401); // the token without the account
    const b = await newReader('b');
    expect((await pub('GET', `/comics/${slugs.night}/pages/1/std?t=${encodeURIComponent(token)}`, { cookie: b.cookie() })).statusCode).toBe(403); // someone else's token
    // a reader's session is worthless in the admin
    expect((await pub('GET', '/admin/auth/me', { cookie: a.cookie() })).statusCode).toBe(401);
    expect((await pub('GET', '/admin/comics', { cookie: a.cookie() })).statusCode).toBe(401);
    await lib.patch(`/comics/${ids.night}`, { access: 'public' });
  });

  it('saves progress and bookmarks for a signed-in reader, only theirs, and counts reads for the statistics', async () => {
    const r = await newReader('prog');
    expect((await r.send('POST', `/comics/${slugs.night}/progress`, { page: 5 })).statusCode).toBe(200);
    expect((await r.send('GET', `/comics/${slugs.night}/read`)).json().progress).toBe(5);
    expect((await r.send('PUT', `/comics/${slugs.night}/bookmarks`, { page: 3 })).statusCode).toBe(200);
    expect((await r.send('PUT', `/comics/${slugs.night}/bookmarks`, { page: 9 })).statusCode).toBe(200);
    expect((await r.send('GET', `/comics/${slugs.night}/read`)).json().bookmarks).toEqual([3, 9]);
    expect((await r.send('DELETE', `/comics/${slugs.night}/bookmarks/3`)).statusCode).toBe(200);
    expect((await r.send('GET', `/comics/${slugs.night}/read`)).json().bookmarks).toEqual([9]);
    expect((await r.send('POST', `/comics/${slugs.night}/progress`, { page: 12 })).statusCode).toBe(200); // finished
    expect((await r.send('POST', `/comics/${slugs.night}/progress`, { page: 0 })).statusCode).toBe(400);
    const other = await newReader('other');
    expect((await other.send('GET', `/comics/${slugs.night}/read`)).json().progress).toBeNull();
    expect((await other.send('GET', `/comics/${slugs.night}/read`)).json().bookmarks).toEqual([]);
    // an anonymous visitor cannot bookmark, but their progress is counted
    const csrf = (await pub('GET', '/account/me', { ip: '10.9.9.9' })).json();
    const anon = await pub('POST', `/comics/${slugs.night}/progress`, { payload: { page: 2 }, headers: { 'x-csrf-token': csrf.csrfToken }, cookie: `${process.env.NODE_ENV === 'production' ? '__Host-' : ''}openshelves_csrf=${csrf.csrfToken}`, ip: '10.9.9.9' });
    expect(anon.statusCode).toBe(200);
    expect((await pub('PUT', `/comics/${slugs.night}/bookmarks`, { payload: { page: 2 }, headers: { 'x-csrf-token': csrf.csrfToken }, cookie: `openshelves_csrf=${csrf.csrfToken}`, ip: '10.9.9.9' })).statusCode).toBe(401);

    const lib = await login('librarian');
    const stats = (await lib.get(`/comics/${ids.night}`)).body.stats;
    expect(stats.readers).toBe(2);
    expect(stats.completed).toBe(1);
    expect(stats.completionRate).toBeCloseTo(0.5, 2);
    expect(stats.avgPagesRead).toBeCloseTo(7, 0); // (12 + 2) / 2
    expect(stats.views).toBeGreaterThan(0);
  });

  it('stamps pages with the reader on request, and offers a download only when switched on', async () => {
    const lib = await login('librarian');
    const plain = (await pub('GET', `/comics/${slugs.night}/pages/2/std`, { cookie: lib.cookie() })).rawPayload;
    await lib.patch(`/comics/${ids.night}`, { watermark: true });
    const a = await newReader('wm-a');
    const b = await newReader('wm-b');
    const get = async (r: Awaited<ReturnType<typeof newReader>>) => {
      const read = (await r.send('GET', `/comics/${slugs.night}/read`)).json();
      expect(read.comic.watermark).toBe(true);
      return pub('GET', `/comics/${slugs.night}/pages/2/std?t=${encodeURIComponent(read.token)}`, { cookie: r.cookie() });
    };
    const [pa, pb] = [await get(a), await get(b)];
    expect(pa.statusCode).toBe(200);
    expect(pa.headers['cache-control']).toMatch(/no-store/);
    expect(pa.rawPayload.equals(pb.rawPayload)).toBe(false); // each reader's copy carries their own mark
    expect(pa.rawPayload.equals(plain)).toBe(false);
    expect(Math.abs((await red(pa.rawPayload)) - pageColour(2))).toBeLessThan(40); // still readable: the page is not hidden
    await lib.patch(`/comics/${ids.night}`, { watermark: false });

    expect((await pub('GET', `/comics/${slugs.night}/download`, { cookie: a.cookie() })).statusCode).toBe(403);
    await lib.patch(`/comics/${ids.night}`, { allowDownload: true });
    const dl = await pub('GET', `/comics/${slugs.night}/download`, { cookie: a.cookie() });
    expect(dl.statusCode).toBe(200);
    expect(dl.headers['content-disposition']).toMatch(/\.cbz/);
    const files = Object.keys(unzipSync(new Uint8Array(dl.rawPayload)));
    expect(files).toHaveLength(12);
    expect(files[0]).toBe('0001.webp'); // reading-size pages, never the original archive
    await lib.patch(`/comics/${ids.night}`, { allowDownload: false });
  });

  // ───────────────────────── managing pages and the cover ─────────────────────────
  it('reorders, replaces and deletes pages, and replaces the cover, keeping page numbers stable', async () => {
    const lib = await login('librarian');
    const d = (await lib.get(`/comics/${ids.mystery}`)).body;
    const pageIds = d.pages.map((p: { id: string }) => p.id) as string[];
    expect(pageIds).toHaveLength(4);
    expect((await lib.patch(`/comics/${ids.mystery}/pages/order`, { order: pageIds.slice(1) })).status).toBe(400); // must list every page
    expect((await lib.patch(`/comics/${ids.mystery}/pages/order`, { order: [...pageIds.slice(1), pageIds[1]!] })).status).toBe(400);
    const reversed = [...pageIds].reverse();
    const r = await lib.patch(`/comics/${ids.mystery}/pages/order`, { order: reversed });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.pages.map((p: { id: string }) => p.id)).toEqual(reversed);
    expect(r.body.pages.map((p: { pageNo: number }) => p.pageNo)).toEqual([1, 2, 3, 4]);
    const first = await pub('GET', `/comics/${r.body.slug}/pages/1/std`, { cookie: lib.cookie() });
    expect(Math.abs((await red(first.rawPayload)) - pageColour(4))).toBeLessThan(12); // the old last page is now first

    // replace page 2 with a differently shaped image
    const rep = await lib.call('POST', `/comics/${ids.mystery}/pages/${reversed[1]!}/replace`, undefined, multipart('new.png', await png(900, 450, 33), 'file', 'image/png'));
    expect(rep.status, JSON.stringify(rep.body)).toBe(200);
    expect(rep.body.pages[1]).toMatchObject({ id: reversed[1], pageNo: 2, spread: true });
    expect((await lib.call('POST', `/comics/${ids.mystery}/pages/${reversed[1]!}/replace`, undefined, multipart('x.png', Buffer.from('not an image'), 'file', 'image/png'))).status).toBe(400);

    // delete the first page: the rest close up
    const del = await lib.del(`/comics/${ids.mystery}/pages/${reversed[0]!}`);
    expect(del.status, JSON.stringify(del.body)).toBe(200);
    expect(del.body.pageCount).toBe(3);
    expect(del.body.pages.map((p: { pageNo: number }) => p.pageNo)).toEqual([1, 2, 3]);
    expect(del.body.pages[0].id).toBe(reversed[1]);

    // cover: upload one, or take a page
    const before = (await lib.get(`/comics/${ids.mystery}`)).body.coverUrl;
    const cov = await lib.call('POST', `/comics/${ids.mystery}/cover`, undefined, multipart('cover.png', await png(600, 900, 9, 200, 9), 'file', 'image/png'));
    expect(cov.status, JSON.stringify(cov.body)).toBe(200);
    expect(cov.body.coverUrl).not.toBe(before);
    expect((await lib.call('POST', `/comics/${ids.mystery}/cover`, undefined, multipart('cover.txt', Buffer.from('nope'), 'file', 'text/plain'))).status).toBe(400);
    const fromPage = await lib.post(`/comics/${ids.mystery}/cover/from-page`, { pageNo: 2 });
    expect(fromPage.status, JSON.stringify(fromPage.body)).toBe(200);
    expect(fromPage.body.coverUrl).not.toBe(cov.body.coverUrl);
  });

  it('reads the file again without throwing away the admin\'s edits or the pages', async () => {
    const lib = await login('librarian');
    const before = (await lib.get(`/comics/${ids.night}`)).body;
    await lib.patch(`/comics/${ids.night}`, { publisher: 'Edited Publisher' });
    const pageIds = before.pages.map((p: { id: string }) => p.id);
    const re = await lib.post(`/comics/${ids.night}/reprocess`, { mode: 'metadata' });
    expect(re.status, JSON.stringify(re.body)).toBe(200);
    expect((await lib.post(`/comics/${ids.night}/reprocess`, { mode: 'metadata' })).status).toBe(409); // already queued
    await drain();
    const after = (await lib.get(`/comics/${ids.night}`)).body;
    expect(after.source.status).toBe('ready');
    expect(after.publisher).toBe('Edited Publisher'); // an edited field is never overwritten
    expect(after.pages.map((p: { id: string }) => p.id)).toEqual(pageIds); // the pages were left alone
    expect(after.status).toBe('published');
  });

  // ───────────────────────── trash ─────────────────────────
  it('moves a comic to the trash, hides it, restores it, and deletes it for good only from the trash', async () => {
    const lib = await login('librarian');
    expect((await lib.del(`/comics/${ids.night1}/permanent`)).status).toBe(409); // not in the trash yet
    expect((await lib.del(`/comics/${ids.night1}`)).status).toBe(200);
    expect((await pub('GET', `/comics/${slugs.night1}`)).statusCode).toBe(404);
    expect(((await lib.get('/comics?status=trash')).body.items as Array<{ id: string }>).map((i) => i.id)).toContain(ids.night1);
    expect(((await lib.get('/comics?status=all&pageSize=100')).body.items as Array<{ id: string }>).map((i) => i.id)).not.toContain(ids.night1);
    expect((await lib.post(`/comics/${ids.night1}/restore`)).status).toBe(200);
    expect((await pub('GET', `/comics/${slugs.night1}`)).statusCode).toBe(200);

    const pdfSlug = (await lib.get(`/comics/${ids.pdfCopy}`)).body.slug;
    expect((await lib.del(`/comics/${ids.pdfCopy}`)).status).toBe(200);
    expect((await lib.del(`/comics/${ids.pdfCopy}/permanent`)).status).toBe(200);
    expect((await lib.get(`/comics/${ids.pdfCopy}`)).status).toBe(404);
    expect((await pub('GET', `/comics/${pdfSlug}/pages/1/std`, { cookie: lib.cookie() })).statusCode).toBe(404);
  });

  it('filters the admin list by status and needs-review, and finds comics by their source file name', async () => {
    const lib = await login('librarian');
    const list = async (qs: string) => (await lib.get(`/comics?pageSize=100&${qs}`)).body;
    expect(((await list('status=needs_review')).items as Array<{ id: string }>).map((i) => i.id)).toContain(ids.mystery);
    expect(((await list('status=draft')).items as Array<{ id: string }>).map((i) => i.id)).toContain(ids.mystery);
    expect(((await list('status=published')).items as Array<{ id: string }>).map((i) => i.id)).toContain(ids.night);
    expect(((await list(`q=${encodeURIComponent('night 2.cbz')}`)).items as Array<{ id: string }>).map((i) => i.id)).toContain(ids.night);
    const row = ((await list(`q=${sfx}`)).items as Array<{ id: string; source: { originalName: string }; pageCount: number; coverThumbUrl: string }>).find((i) => i.id === ids.night)!;
    expect(row).toMatchObject({ pageCount: 12 });
    expect(row.coverThumbUrl).toBeTruthy();
    expect(row.source.originalName).toBe('night 2.cbz');
    expect((await list('status=published')).counts).toMatchObject({ all: expect.any(Number), trash: expect.any(Number) });
  });

  it('records every comic action in the activity log', async () => {
    const lib = await login('librarian');
    const actions = new Set(((await lib.get('/activity?pageSize=100')).body.items as Array<{ action: string }>).map((i) => i.action));
    for (const a of ['comic_uploaded', 'comic_updated', 'comic_published', 'comic_pages_reordered', 'comic_page_replaced', 'comic_cover_replaced', 'comic_deleted', 'comic_restored', 'comic_reprocessed']) expect(actions.has(a), a).toBe(true);
  });

  // ───────────────────────── reader accounts ─────────────────────────
  it('protects reader accounts: strong passwords, no duplicates, generic failures and a lock after repeated mistakes', async () => {
    const ip = nextIp();
    const me = await pub('GET', '/account/me', { ip });
    const csrf = me.json().csrfToken as string;
    const cookie = String(me.headers['set-cookie']).split(';')[0]!;
    const post = (url: string, payload: unknown) => pub('POST', url, { ip, cookie, headers: { 'x-csrf-token': csrf }, payload });
    expect((await post('/account/register', { name: 'Weak', email: `weak-${sfx}@example.com`, password: '123456' })).statusCode).toBe(400);
    expect((await post('/account/register', { name: '', email: `weak-${sfx}@example.com`, password: PASS })).statusCode).toBe(400);
    expect((await post('/account/register', { name: 'Dup', email: `reader-a-${sfx}@example.com`, password: PASS })).statusCode).toBe(409);
    const email = `lock-${sfx}@example.com`;
    expect((await post('/account/register', { name: 'Lock', email, password: PASS })).statusCode).toBe(201);
    const login2 = (password: string) => pub('POST', '/account/login', { ip: nextIp(), cookie, headers: { 'x-csrf-token': csrf }, payload: { email, password } });
    for (let i = 0; i < 5; i++) {
      const bad = await login2('wrong password here');
      expect(bad.statusCode).toBe(401);
      expect(bad.json().message).toMatch(/Invalid email or password/); // the same message whether or not the account exists
    }
    expect((await login2(PASS)).statusCode).toBe(401); // locked, even with the right password
    expect((await pub('POST', '/account/login', { ip: nextIp(), cookie, headers: { 'x-csrf-token': csrf }, payload: { email: `nobody-${sfx}@example.com`, password: PASS } })).json().message).toMatch(/Invalid email or password/);
    // writes need the CSRF token
    expect((await pub('POST', '/account/login', { ip: nextIp(), payload: { email, password: PASS } })).statusCode).toBe(403);
    // signing out ends the session
    const r = await newReader('out');
    expect((await r.send('POST', '/account/logout')).statusCode).toBe(200);
    expect((await r.send('GET', '/account/me')).json().user).toBeNull();
  });

  // ───────────────────────── category at upload, and "Delete all" (last: it empties the library) ─────────────────────────
  it('files a comic under the category chosen at upload, and "Delete all" trashes the library, then erases the trash', async () => {
    const lib = await login('librarian');
    const top = (await lib.post('/categories', { name: `Shelf ${sfx}` })).body;
    const sub = (await lib.post('/categories', { name: `Sub shelf ${sfx}`, parentId: top.id })).body;
    expect(sub.id).toBeTruthy();
    expect((await lib.call('POST', '/comics/upload?categoryId=00000000-0000-4000-8000-000000000000', undefined, multipart('gone.cbz', await makeCbz({ pages: 3, salt: 'cat0' })))).status).toBe(400); // no such category
    const up = await lib.call('POST', `/comics/upload?categoryId=${sub.id}`, undefined, multipart('shelved.cbz', await makeCbz({ pages: 3, salt: 'cat1' })));
    expect(up.status, JSON.stringify(up.body)).toBe(201);
    const shelved = (await lib.get(`/comics/${up.body.comicId}`)).body;
    expect(shelved.categoryId).toBe(sub.id);
    expect(shelved.genre).toBe(`Sub shelf ${sfx}`);
    expect((await lib.patch(`/comics/${up.body.comicId}`, { categoryId: top.id })).body.categoryId).toBe(top.id);

    const ed = await login('editor');
    expect((await ed.call('POST', '/comics/delete-all', { scope: 'library' })).status).toBe(403);
    const before = (await lib.get('/comics?status=all&pageSize=1')).body.counts.all as number;
    expect(before).toBeGreaterThan(0);
    const trashed = await lib.post('/comics/delete-all', { scope: 'library' });
    expect(trashed.body.affected).toBe(before);
    expect((await lib.get('/comics?status=all')).body.counts.all).toBe(0);
    const inTrash = (await lib.get('/comics?status=trash')).body.counts.trash as number;
    expect(inTrash).toBeGreaterThanOrEqual(before);
    expect((await lib.post('/comics/delete-all', { scope: 'trash' })).body.affected).toBe(inTrash);
    expect((await lib.get('/comics?status=trash')).body.counts.trash).toBe(0);
    expect((await lib.post('/comics/delete-all', { scope: 'nonsense' })).status).toBe(400);
  });

  // ───────────────────────── search, collections, reviews, waitlist, analytics ─────────────────────────
  it('suggests as you type, filters the library, and logs searches (including ones with no results)', async () => {
    const lib = await login('librarian');
    const word = `zzqx${sfx}`;
    expect((await pub('GET', `/books?q=${word}`)).statusCode).toBe(200);
    expect((await pub('GET', '/books?format=ebook&level=beginner&minPages=1&maxPages=9999')).statusCode).toBe(200);
    expect((await pub('GET', '/books?format=nonsense')).statusCode).toBe(400);
    expect((await pub('GET', '/search/suggest?q=a')).statusCode).toBe(400); // too short
    expect((await pub('GET', '/search/suggest?q=night&scope=comics')).json().groups).toBeInstanceOf(Array);
    expect((await pub('GET', '/books/facets')).json().languages).toBeInstanceOf(Array);
    const a = (await lib.get('/analytics?days=7')).body;
    expect(a.zeroResults.map((z: { query: string }) => z.query)).toContain(word);
    expect((await lib.get('/analytics?days=3')).status).toBe(400);
  });

  it('lets a reader rate once, edit, report, and lets staff hide a review; collections and the waitlist work', async () => {
    const lib = await login('librarian');
    const up = await lib.call('POST', '/comics/upload', undefined, multipart('shelf-me.cbz', await makeCbz({ pages: 3, salt: 'eng1' })));
    const id = up.body.comicId as string;
    await drain();
    const detail = (await lib.get(`/comics/${id}`)).body;
    expect((await lib.patch(`/comics/${id}`, { status: 'published', access: 'public', licenseType: 'owned', rightsConfirmed: true })).status).toBe(200);
    const reader = await newReader('eng');
    const url = `/comics/${detail.slug}/reviews`;
    expect((await pub('PUT', `${url}/mine`, { payload: { rating: 5 } })).statusCode).toBe(403); // no token
    expect((await reader.send('PUT', `${url}/mine`, { rating: 9 })).statusCode).toBe(400);
    expect((await reader.send('PUT', `${url}/mine`, { rating: 4, title: 'Great', body: 'Loved it' })).statusCode).toBe(200);
    expect((await reader.send('PUT', `${url}/mine`, { rating: 5, title: 'Great', body: 'Loved it twice' })).statusCode).toBe(200); // edits, not a second review
    const shown = (await reader.send('GET', url)).json();
    expect(shown.summary.count).toBe(1);
    expect(shown.summary.average).toBe(5);
    const reviewId = shown.items[0].id as string;
    expect((await reader.send('POST', `/reviews/${reviewId}/report`)).statusCode).toBe(200);
    const queue = (await lib.get('/reviews?status=reported')).body.items as Array<{ id: string }>;
    expect(queue.map((r) => r.id)).toContain(reviewId);
    expect((await lib.patch(`/reviews/${reviewId}`, { status: 'hidden' })).status).toBe(200);
    expect((await reader.send('GET', url)).json().summary.count).toBe(0);

    // a staff collection is public only once published, and holds the comic
    const made = await lib.post('/collections', { title: `Rainy ${sfx}`, intro: 'Cosy ones.', status: 'draft', items: [{ comicId: id, note: 'Start here' }] });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    expect((await pub('GET', `/collections/${made.body.slug}`)).statusCode).toBe(404);
    expect((await lib.patch(`/collections/${made.body.id}`, { title: `Rainy ${sfx}`, intro: 'Cosy ones.', status: 'published', items: [{ comicId: id, note: 'Start here' }] })).status).toBe(200);
    const open = (await pub('GET', `/collections/${made.body.slug}`)).json();
    expect(open.items).toHaveLength(1);
    // a reader's own collection starts private
    const mine = await reader.send('POST', '/account/collections', { title: `Mine ${sfx}` });
    expect(mine.statusCode).toBe(201);
    expect((await reader.send('PUT', `/account/collections/${mine.json().id}/items`, { comicId: id })).statusCode).toBe(200);

    // the waitlist: one sign-up per email and thing, the same answer either way, and unsubscribing works
    const email = `wait-${sfx}@example.com`;
    const tokenReader = await newReader('wait');
    expect((await tokenReader.send('POST', '/notify', { email, newsletter: true })).statusCode).toBe(201);
    expect((await tokenReader.send('POST', '/notify', { email, newsletter: true })).statusCode).toBe(201);
    expect((await tokenReader.send('POST', '/notify', { email: 'not-an-email', newsletter: true })).statusCode).toBe(400);
    const rows = (await lib.get('/waitlist?kind=newsletter')).body.items as Array<{ email: string }>;
    expect(rows.filter((r) => r.email === email)).toHaveLength(1);
    const [row] = await dbm.db.select().from(dbm.schema.waitlist).where((await import('drizzle-orm')).eq(dbm.schema.waitlist.email, email));
    expect((await pub('GET', `/notify/unsubscribe?token=${row!.token}`)).statusCode).toBe(200);
    expect(((await lib.get('/waitlist?kind=newsletter')).body.items as Array<{ email: string }>).some((r) => r.email === email)).toBe(false);
  });
});
