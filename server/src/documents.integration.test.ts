/**
 * PDF upload and auto-fill, end to end with real PDF files built on the fly: upload, the background
 * worker, extraction, cover handling, retry, delete, duplicates and permissions. Skipped unless
 * TEST_DATABASE_URL is set (see integration.test.ts).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fileURLToPath } from 'node:url';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import type { FastifyInstance } from 'fastify';
import { client } from './testkit.js';

const URL_ = process.env.TEST_DATABASE_URL;
if (URL_) process.env.DATABASE_URL = URL_;
process.env.UPLOAD_DIR = './uploads-test';
process.env.PDF_MAX_MB = '8'; // small, so the over-limit case is quick to build

const multipart = (name: string, data: Buffer, type = 'application/pdf') => {
  const boundary = '----bndoc' + Math.random().toString(36).slice(2);
  const head = Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: ${type}\r\n\r\n`);
  return { raw: Buffer.concat([head, data, Buffer.from(`\r\n--${boundary}--\r\n`)]), contentType: `multipart/form-data; boundary=${boundary}` };
};

const FANTASY = 'The wizard raised his sword and the dragon fled the kingdom while the witch cast a spell on the throne of the realm, and she said that the prophecy was true for all of them.';

/** a small novel: a title page, a copyright page, then pages of story text */
async function novel(opts: { title: string; author: string; isbn?: string; year?: number; body?: string; metaTitle?: boolean; coverArt?: boolean }) {
  const doc = await PDFDocument.create();
  if (opts.metaTitle !== false) {
    doc.setTitle(opts.title);
    doc.setAuthor(opts.author);
  }
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  let p = doc.addPage([400, 600]);
  if (opts.coverArt) {
    p.drawRectangle({ x: 0, y: 0, width: 400, height: 600, color: rgb(0.85, 0.2, 0.15) });
    p.drawRectangle({ x: 60, y: 60, width: 280, height: 260, color: rgb(0.1, 0.1, 0.12) });
    p.drawText(opts.title, { x: 40, y: 480, size: 22, font: bold, color: rgb(1, 1, 1) });
  } else {
    p.drawText(opts.title, { x: 40, y: 400, size: 22, font: bold });
    p.drawText(`by ${opts.author}`, { x: 40, y: 100, size: 18, font });
  }
  p = doc.addPage([400, 600]);
  const legal = `Copyright ${opts.year ?? ''} ${opts.author}. ${opts.isbn ? `ISBN ${opts.isbn}.` : ''} All rights reserved.`.replace(/\s+/g, ' ');
  p.drawText(legal, { x: 30, y: 500, size: 9, font, maxWidth: 340 });
  for (let i = 0; i < 18; i++) {
    p = doc.addPage([400, 600]);
    p.drawText(`Chapter ${i + 1}`, { x: 30, y: 540, size: 14, font: bold });
    p.drawText(Array.from({ length: 14 }, () => opts.body ?? FANTASY).join(' '), { x: 30, y: 510, size: 9, font, maxWidth: 340, lineHeight: 11 });
  }
  return Buffer.from(await doc.save());
}

/** a valid ISBN-13 that is different on every run, so repeated test runs never collide */
function makeIsbn() {
  const body = '978' + String(Math.floor(Math.random() * 1e9)).padStart(9, '0');
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(body[i]) * (i % 2 === 0 ? 1 : 3);
  return body + ((10 - (sum % 10)) % 10);
}

const imageOnlyPdf = async () => {
  const doc = await PDFDocument.create();
  for (let i = 0; i < 4; i++) doc.addPage([300, 400]).drawRectangle({ x: 20, y: 20, width: 260, height: 360, color: rgb(0.3, 0.3, 0.3) });
  return Buffer.from(await doc.save());
};

describe.skipIf(!URL_)('PDF upload and auto-fill', () => {
  let app: FastifyInstance;
  let dbm: typeof import('./db/client.js');
  let queue: typeof import('./lib/documentQueue.js');
  const sfx = Date.now().toString(36);
  const PASS = 'correct horse battery staple';
  const users = {
    librarian: { email: `dl-${sfx}@example.com`, name: 'Doc Librarian', role: 'librarian' as const },
    editor: { email: `de-${sfx}@example.com`, name: 'Doc Editor', role: 'content_editor' as const },
  };
  let ip = 0;
  const login = async (who: keyof typeof users) => {
    const c = client(app, `10.2.${Math.floor(++ip / 200)}.${ip % 200}`);
    expect((await c.login(users[who].email, PASS)).status).toBe(200);
    return c;
  };
  const log = { info: () => undefined, warn: () => undefined, error: () => undefined };
  const drain = async () => {
    for (let i = 0; i < 30 && (await queue.processQueueOnce(log)); i++);
  };
  const ids: Record<string, string> = {};
  let goodPdf: Buffer;
  const title = `The Lantern Season ${sfx}`;
  const author = 'Mira Okafor';
  const isbn = makeIsbn();

  beforeAll(async () => {
    dbm = await import('./db/client.js');
    queue = await import('./lib/documentQueue.js');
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

  it('keeps the feature to people who can create books', async () => {
    const ed = await login('editor');
    expect((await ed.get('/documents')).status).toBe(403);
    expect((await ed.call('POST', '/documents', undefined, multipart('a.pdf', await novel({ title: 'x', author: 'y z' })))).status).toBe(403);
    expect((await client(app, '10.1.1.1').get('/documents')).status).toBe(401);
  });

  it('reads a book PDF: title, author, ISBN, year, language, pages, category, description and a generated cover', async () => {
    const lib = await login('librarian');
    // a category and an existing author to match against
    const cats = (await lib.get('/categories')).body.items as Array<{ id: string; slug: string; name: string }>;
    const fantasy = cats.find((c) => c.slug === 'fantasy') ?? (await lib.post('/categories', { name: 'Fantasy' })).body;
    await lib.post('/categories', { name: 'Romance' });
    const authorsNow = (await lib.get('/authors')).body.items as Array<{ id: string; name: string }>;
    const existingAuthor = authorsNow.find((a) => a.name === author) ?? (await lib.post('/authors', { name: author })).body;

    goodPdf = await novel({ title, author, isbn, year: 2021 });
    const up = await lib.call('POST', '/documents', undefined, multipart('lantern.pdf', goodPdf));
    expect(up.status, JSON.stringify(up.body)).toBe(201);
    expect(up.body.document.status).toBe('queued');
    expect(up.body.duplicate).toBeNull();
    ids.good = up.body.document.id;

    await drain();
    const doc = (await lib.get(`/documents/${ids.good}`)).body;
    expect(doc.status, doc.error).toBe('ready');
    const r = doc.result;
    expect(r.title, JSON.stringify(r)).toMatchObject({ value: title, source: 'PDF metadata', confidence: 'high' });
    expect(r.authors.value).toEqual([{ name: author, authorId: existingAuthor.id }]); // matched to the existing record
    expect(r.isbn).toMatchObject({ value: isbn.replace(/-/g, ''), confidence: 'high' });
    expect(r.publishedYear).toMatchObject({ value: 2021, confidence: 'high' });
    expect(r.language.value).toBe('English');
    expect(r.pages).toMatchObject({ value: 20, confidence: 'high' });
    expect(doc.pageCount).toBe(20);
    expect(r.category.value).toEqual({ id: fantasy.id, name: 'Fantasy' });
    expect(r.rating).toBeUndefined(); // never invented
    expect(r.description.value).toContain(title);
    expect(r.description.method).toBe('rules');
    expect(r.cover.source).toBe('generated'); // page one is white with a title: not a cover
    expect(r.missing).not.toContain('cover');

    // the generated cover is a real, public-servable WebP
    expect(doc.coverUrl).toMatch(/\/media\//);
    const img = await app.inject({ method: 'GET', url: doc.coverUrl.replace('/thumb', '/full') });
    expect(img.statusCode).toBe(200);
    expect(img.headers['content-type']).toBe('image/webp');
    expect(img.rawPayload.length).toBeGreaterThan(5000);

    // the original is stored privately and only staff can fetch it
    const file = await lib.get(`/documents/${ids.good}/file`);
    expect(file.status).toBe(200);
    expect(file.headers['content-type']).toBe('application/pdf');
    expect(file.headers['content-disposition']).toMatch(/^attachment/);
    expect(file.headers['x-content-type-options']).toBe('nosniff');
    expect((await app.inject({ method: 'GET', url: `/api/v1/files/${ids.good}` })).statusCode).toBe(404); // not on any public route
    // the extracted text is kept in private storage, and is not in anything the API returns
    expect(JSON.stringify(doc)).not.toContain('wizard raised his sword');
  }, 120_000);

  it('uses page one as the cover when it is real artwork', async () => {
    const lib = await login('librarian');
    const up = await lib.call('POST', '/documents', undefined, multipart('art.pdf', await novel({ title: `Red Door ${sfx}`, author: 'Priya Nair', coverArt: true })));
    ids.art = up.body.document.id;
    await drain();
    const doc = (await lib.get(`/documents/${ids.art}`)).body;
    expect(doc.status, doc.error).toBe('ready');
    expect(doc.result.cover.source).toBe('pdf');
    expect(doc.result.authors.value).toEqual([{ name: 'Priya Nair', authorId: null }]); // a new author is suggested, not created
  }, 120_000);

  it('leaves out what it cannot find, and says so', async () => {
    const lib = await login('librarian');
    const body = 'We went to the shop and bought bread on Tuesday after lunch, and then we walked along the quiet road.';
    const up = await lib.call('POST', '/documents', undefined, multipart('plain.pdf', await novel({ title: `Quiet ${sfx}`, author: 'Sam Reed', body, metaTitle: false })));
    await drain();
    const doc = (await lib.get(`/documents/${up.body.document.id}`)).body;
    expect(doc.status, doc.error).toBe('ready');
    const r = doc.result;
    expect(r.isbn).toBeUndefined();
    expect(r.publishedYear).toBeUndefined();
    expect(r.category).toBeUndefined();
    expect(r.missing).toEqual(expect.arrayContaining(['isbn', 'publishedYear', 'category']));
    expect(r.description.confidence).toBe('low'); // a rule-based summary is never presented as high quality
    expect(r.lowConfidence).toContain('description');
  }, 120_000);

  it('rejects files that are not PDFs, are too big, or cannot be read, with clear messages', async () => {
    const lib = await login('librarian');
    const notPdf = await lib.call('POST', '/documents', undefined, multipart('notes.pdf', Buffer.from('this is just a text file'), 'text/plain'));
    expect(notPdf.status).toBe(400);
    expect(notPdf.body.message).toMatch(/not a PDF/);

    const pad = Buffer.concat([await novel({ title: 'Big', author: 'Sam Reed' }), Buffer.alloc(9 * 1024 * 1024, 0x25)]); // > PDF_MAX_MB
    const big = await lib.call('POST', '/documents', undefined, multipart('big.pdf', pad));
    expect(big.status).toBe(413);

    // a file that starts like a PDF but is damaged fails in the worker, with advice
    const bad = await lib.call('POST', '/documents', undefined, multipart('broken.pdf', Buffer.from('%PDF-1.4\n1 0 obj\n<< /Broken true >>\nthis is not a real pdf body at all')));
    expect(bad.status).toBe(201);
    ids.bad = bad.body.document.id;
    const scan = await lib.call('POST', '/documents', undefined, multipart('scan.pdf', await imageOnlyPdf()));
    ids.scan = scan.body.document.id;
    await drain();
    const badDoc = (await lib.get(`/documents/${ids.bad}`)).body;
    expect(badDoc.status).toBe('failed');
    expect(badDoc.error).toMatch(/damaged|not a valid PDF|could not be read/);
    const scanDoc = (await lib.get(`/documents/${ids.scan}`)).body;
    expect(scanDoc.status).toBe('failed');
    expect(scanDoc.error).toMatch(/no readable text|scanned/);
  }, 120_000);

  it('accepts a PDF larger than the usual upload limits (the PDF limit applies, not the image limit)', async () => {
    const lib = await login('librarian');
    const sixMb = Buffer.concat([await novel({ title: `Large ${sfx}`, author: 'Sam Reed' }), Buffer.alloc(6 * 1024 * 1024, 0x25)]); // over the 5 MB image limit, under PDF_MAX_MB
    const res = await lib.call('POST', '/documents', undefined, multipart('large.pdf', sixMb));
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    await lib.del(`/documents/${res.body.document.id}`);
  }, 120_000);

  it('warns about a file that was uploaded before', async () => {
    const lib = await login('librarian');
    const again = await lib.call('POST', '/documents', undefined, multipart('copy.pdf', goodPdf)); // the very same bytes
    expect(again.status).toBe(201);
    ids.dup = again.body.document.id;
    expect(again.body.duplicate).toMatchObject({ id: ids.good });
    // the list shows the warning, and a second book with the same ISBN is flagged after processing
    await drain();
    const dup = (await lib.get(`/documents/${ids.dup}`)).body;
    expect(dup.duplicateOf.id).toBe(ids.good);
    await lib.del(`/documents/${ids.dup}`);
  }, 120_000);

  it('creates a Draft book from the reviewed values, linked to its PDF, and never publishes by itself', async () => {
    const lib = await login('librarian');
    const doc = (await lib.get(`/documents/${ids.good}`)).body;
    const r = doc.result;
    const res = await lib.post('/books', {
      title: r.title.value,
      isbn: r.isbn.value,
      language: r.language.value,
      pages: r.pages.value,
      publishedYear: r.publishedYear.value,
      categoryId: r.category.value.id,
      authorIds: r.authors.value.map((a: { authorId: string }) => a.authorId),
      description: r.description.value,
      coverMediaId: doc.coverMediaId,
      documentId: ids.good,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body.status).toBe('draft'); // the default
    expect(res.body.rating).toBeNull();
    expect(res.body.sourceDocument).toMatchObject({ id: ids.good, hasSource: true });
    ids.book = res.body.id;
    expect((await app.inject({ method: 'GET', url: `/api/v1/books/${res.body.slug}` })).statusCode).toBe(404); // not public

    const after = (await lib.get(`/documents/${ids.good}`)).body;
    expect(after.bookId).toBe(ids.book);
    expect(after.reviewedAt).toBeTruthy();
    expect((await lib.post('/books', { title: 'Second try', documentId: ids.good })).status).toBe(409); // one book per document
    expect((await lib.post('/books', { title: 'Ghost', documentId: '00000000-0000-4000-8000-000000000000' })).status).toBe(400);

    const fromPdf = await lib.get('/books?fromPdf=true&pageSize=50');
    expect(fromPdf.body.items.map((b: { id: string }) => b.id)).toContain(ids.book);
    expect((await lib.get('/books?fromPdf=false&pageSize=100')).body.items.map((b: { id: string }) => b.id)).not.toContain(ids.book);
    const buckets = (await lib.get('/documents')).body.counts;
    expect(buckets.created).toBeGreaterThanOrEqual(1);
    expect(buckets.failed).toBeGreaterThanOrEqual(2);
  }, 120_000);

  it('retries a failed document, and deleting a source file keeps the book', async () => {
    const lib = await login('librarian');
    // a retry goes back to the queue and is read again
    expect((await lib.post(`/documents/${ids.scan}/retry`)).status).toBe(200);
    expect((await lib.get(`/documents/${ids.scan}`)).body.status).toBe('queued');
    expect((await lib.post(`/documents/${ids.scan}/retry`)).status).toBe(409); // already queued
    await drain();
    expect((await lib.get(`/documents/${ids.scan}`)).body.status).toBe('failed'); // same file, same honest result

    // delete only the stored file of a document that has a book
    expect((await lib.del(`/documents/${ids.good}?mode=file`)).status).toBe(200);
    const kept = (await lib.get(`/documents/${ids.good}`)).body;
    expect(kept.hasSource).toBe(false);
    expect(kept.bookId).toBe(ids.book);
    expect((await lib.get(`/documents/${ids.good}/file`)).status).toBe(404);
    expect((await lib.post(`/documents/${ids.good}/retry`)).status).toBe(409); // no file left to read
    expect((await lib.get(`/books/${ids.book}`)).body.sourceDocument.hasSource).toBe(false);

    // removing a whole entry never deletes a cover a book is using
    const book = (await lib.get(`/books/${ids.book}`)).body;
    expect((await lib.del(`/documents/${ids.good}`)).status).toBe(200);
    expect((await app.inject({ method: 'GET', url: book.coverUrl })).statusCode).toBe(200);
    expect((await lib.get(`/books/${ids.book}`)).body.sourceDocument).toBeNull();

    // an unused generated cover goes with its document
    const art = (await lib.get(`/documents/${ids.art}`)).body;
    expect((await lib.del(`/documents/${ids.art}`)).status).toBe(200);
    expect((await app.inject({ method: 'GET', url: art.coverUrl.replace('/thumb', '/full') })).statusCode).toBe(404);
    expect((await lib.del(`/documents/${ids.art}`)).status).toBe(404);
  }, 120_000);

  it('takes each queued document once, and puts stuck ones back', async () => {
    const lib = await login('librarian');
    const up = await lib.call('POST', '/documents', undefined, multipart('race.pdf', await novel({ title: `Race ${sfx}`, author: 'Sam Reed' })));
    const id = up.body.document.id as string;
    const [a, b] = await Promise.all([queue.claimNext(), queue.claimNext()]);
    expect([a, b].filter(Boolean)).toEqual([id]); // exactly one worker got it
    // simulate a crash: left mid-way, a long time ago
    const { eq } = await import('drizzle-orm');
    await dbm.db.update(dbm.schema.bookDocuments).set({ status: 'analyzing', startedAt: new Date(Date.now() - 30 * 60_000), attempts: 1 }).where(eq(dbm.schema.bookDocuments.id, id));
    await queue.recoverStuck();
    expect((await lib.get(`/documents/${id}`)).body.status).toBe('queued');
    await dbm.db.update(dbm.schema.bookDocuments).set({ status: 'extracting', startedAt: new Date(Date.now() - 30 * 60_000), attempts: 3 }).where(eq(dbm.schema.bookDocuments.id, id));
    await queue.recoverStuck();
    const gone = (await lib.get(`/documents/${id}`)).body;
    expect(gone.status).toBe('failed');
    expect(gone.error).toMatch(/too long/);
  }, 120_000);
});
